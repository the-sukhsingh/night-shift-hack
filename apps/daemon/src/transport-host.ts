import {
  SessionCipher,
  bytesToUtf8,
  computeAuthProof,
  deriveSessionKeys,
  fromBase64Url,
  generatePairingSecret,
  generateRoomId,
  generateX25519KeyPair,
  toBase64Url,
  utf8ToBytes,
  verifyInitialJoinProof,
  type KeyPair,
} from "@nightshift/crypto";
import {
  ChunkReassembler,
  EncryptedSignalPayloadSchema,
  RelayMessageSchema,
  encodeChunks,
  type EncryptedSignalPayload,
  type EventPayload,
  type EventTopic,
  type IceServer,
  type RelayMessage,
  type TransportChannel,
} from "@nightshift/protocol";
import { RTCPeerConnection, type RTCDataChannel } from "werift";
import WebSocket from "ws";
import { DaemonServiceError } from "./fs-service.js";
import type { ReconnectTokenProvider, RpcRouter } from "./rpc-router.js";

interface PeerConnection {
  peerId: string;
  cipher: SessionCipher;
  reassembler: ChunkReassembler;
  pc: RTCPeerConnection | null;
  rpcChannel: RTCDataChannel | null;
  streamChannel: RTCDataChannel | null;
  transferSeq: number;
}

export interface DaemonTransportOptions {
  relayUrl: string;
  sessionTtlMs?: number;
  enableWebRtc?: boolean;
}

/**
 * Daemon-side E2EE transport host: registers an ephemeral room on the Relay,
 * authenticates peers via pairing secret or reconnect token, negotiates werift
 * WebRTC DataChannels, and falls back seamlessly to encrypted WS relay frames.
 */
export class DaemonTransportHost implements ReconnectTokenProvider {
  readonly roomId: string;
  readonly pairingSecret: string;

  private readonly keyPair: KeyPair;
  private readonly sessionTtlMs: number;
  private readonly enableWebRtc: boolean;
  private readonly peers = new Map<string, PeerConnection>();

  private ws: WebSocket | null = null;
  private iceServers: IceServer[] = [];
  private reconnectToken: string;
  private reconnectExpiresAt: number;
  private closed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly options: DaemonTransportOptions,
    private readonly router: RpcRouter,
  ) {
    this.roomId = generateRoomId();
    this.pairingSecret = generatePairingSecret();
    this.keyPair = generateX25519KeyPair();
    this.sessionTtlMs = options.sessionTtlMs ?? 12 * 60 * 60 * 1000;
    this.enableWebRtc = options.enableWebRtc ?? true;
    this.reconnectToken = generatePairingSecret();
    this.reconnectExpiresAt = Date.now() + this.sessionTtlMs;
  }

  getOrIssue(): { token: string; expiresAt: number } {
    if (Date.now() > this.reconnectExpiresAt) {
      return this.rotate();
    }
    return { token: this.reconnectToken, expiresAt: this.reconnectExpiresAt };
  }

  rotate(): { token: string; expiresAt: number } {
    this.reconnectToken = generatePairingSecret();
    this.reconnectExpiresAt = Date.now() + this.sessionTtlMs;
    return { token: this.reconnectToken, expiresAt: this.reconnectExpiresAt };
  }

  async connect(): Promise<void> {
    this.closed = false;
    await this.openRelaySocket();
  }

  emitEvent<T extends EventTopic>(topic: T, payload: EventPayload<T>): void {
    if (this.peers.size === 0) return;
    const bytes = utf8ToBytes(JSON.stringify({ kind: "evt", topic, payload }));
    for (const peer of this.peers.values()) {
      this.sendToPeer(peer, "rpc", bytes);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const peer of this.peers.values()) {
      await this.disposePeer(peer);
    }
    this.peers.clear();

    if (this.ws) {
      this.ws.close(1000, "Daemon shutting down");
      this.ws = null;
    }
  }

  private openRelaySocket(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(this.options.relayUrl);
      this.ws = ws;
      let settled = false;

      ws.once("open", () => {
        this.sendRelay({
          type: "REGISTER",
          roomId: this.roomId,
          daemonPublicKey: toBase64Url(this.keyPair.publicKey),
        });
      });

      ws.on("message", (raw) => {
        const msg = this.parseRelayMessage(raw);
        if (!msg) return;
        if (msg.type === "REGISTERED") {
          this.iceServers = msg.iceServers;
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        void this.handleRelayMessage(msg);
      });

      ws.once("error", (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      ws.on("close", () => {
        if (!this.closed && settled) {
          this.reconnectTimer = setTimeout(() => {
            void this.openRelaySocket().catch(() => {});
          }, 2000);
        }
      });
    });
  }

  private parseRelayMessage(raw: WebSocket.RawData): RelayMessage | null {
    try {
      const text = typeof raw === "string" ? raw : raw.toString("utf8");
      return RelayMessageSchema.parse(JSON.parse(text));
    } catch {
      return null;
    }
  }

  private async handleRelayMessage(msg: RelayMessage): Promise<void> {
    switch (msg.type) {
      case "PEER_JOIN":
        this.onPeerJoin(msg);
        break;
      case "SIGNAL_ENC":
        await this.onSignalEncrypted(msg.peerId, msg.ciphertext);
        break;
      case "RELAY_ENC":
        await this.onEncryptedPacket(msg.peerId, fromBase64Url(msg.ciphertext));
        break;
      case "PEER_DISCONNECTED": {
        const peer = this.peers.get(msg.peerId);
        if (peer) {
          this.peers.delete(msg.peerId);
          await this.disposePeer(peer);
        }
        break;
      }
      default:
        break;
    }
  }

  private onPeerJoin(msg: Extract<RelayMessage, { type: "PEER_JOIN" }>): void {
    const clientPk = fromBase64Url(msg.clientPublicKey);
    const secretToCheck =
      msg.mode === "reconnect" && Date.now() <= this.reconnectExpiresAt
        ? this.reconnectToken
        : this.pairingSecret;

    const valid = verifyInitialJoinProof({
      sharedSecretToken: secretToCheck,
      roomId: this.roomId,
      clientPublicKey: clientPk,
      proof: msg.clientProof,
    });

    if (!valid) {
      this.sendRelay({
        type: "PEER_REJECT",
        roomId: this.roomId,
        peerId: msg.peerId,
        reason:
          msg.mode === "reconnect"
            ? "Reconnect session expired or invalid; please re-pair."
            : "Invalid pairing secret.",
      });
      return;
    }

    const keys = deriveSessionKeys({
      mySecretKey: this.keyPair.secretKey,
      theirPublicKey: clientPk,
      sharedSecretToken: secretToCheck,
      roomId: this.roomId,
      role: "daemon",
    });

    const peer: PeerConnection = {
      peerId: msg.peerId,
      cipher: new SessionCipher(keys),
      reassembler: new ChunkReassembler(),
      pc: null,
      rpcChannel: null,
      streamChannel: null,
      transferSeq: 0,
    };
    this.peers.set(msg.peerId, peer);

    const hostProof = computeAuthProof({
      authKey: keys.authKey,
      label: "host",
      roomId: this.roomId,
      clientPublicKey: clientPk,
      daemonPublicKey: this.keyPair.publicKey,
    });

    this.sendRelay({
      type: "PEER_ACCEPT",
      roomId: this.roomId,
      peerId: msg.peerId,
      daemonPublicKey: toBase64Url(this.keyPair.publicKey),
      hostProof,
      iceServers: this.iceServers,
    });
  }

  private async onSignalEncrypted(peerId: string, ciphertextB64: string): Promise<void> {
    const peer = this.peers.get(peerId);
    if (!peer) return;

    let signal: EncryptedSignalPayload;
    try {
      const plain = peer.cipher.decrypt(fromBase64Url(ciphertextB64));
      signal = EncryptedSignalPayloadSchema.parse(JSON.parse(bytesToUtf8(plain)));
    } catch {
      return;
    }

    if (!this.enableWebRtc) return;

    if (signal.kind === "sdp" && signal.sdpType === "offer") {
      const pc = this.ensurePeerConnection(peer);
      await pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.sendEncryptedSignal(peer, {
        kind: "sdp",
        sdpType: "answer",
        sdp: answer.sdp,
      });
    } else if (signal.kind === "ice" && peer.pc) {
      await peer.pc.addIceCandidate({
        candidate: signal.candidate,
        sdpMid: signal.sdpMid ?? undefined,
        sdpMLineIndex: signal.sdpMLineIndex ?? undefined,
      });
    }
  }

  private ensurePeerConnection(peer: PeerConnection): RTCPeerConnection {
    if (peer.pc) return peer.pc;

    const pc = new RTCPeerConnection({
      iceServers: this.iceServers.map((s) => ({
        urls: Array.isArray(s.urls) ? s.urls[0] ?? "" : s.urls,
        username: s.username,
        credential: s.credential,
      })),
    });
    peer.pc = pc;

    pc.onIceCandidate.subscribe((candidate) => {
      if (candidate) {
        this.sendEncryptedSignal(peer, {
          kind: "ice",
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid ?? null,
          sdpMLineIndex: candidate.sdpMLineIndex ?? null,
        });
      }
    });

    pc.onDataChannel.subscribe((channel) => {
      if (channel.label === "rpc") peer.rpcChannel = channel;
      if (channel.label === "stream") peer.streamChannel = channel;

      channel.onMessage.subscribe((data) => {
        const bytes = typeof data === "string" ? utf8ToBytes(data) : new Uint8Array(data);
        void this.onEncryptedPacket(peer.peerId, bytes);
      });
    });

    return pc;
  }

  private sendEncryptedSignal(peer: PeerConnection, payload: EncryptedSignalPayload): void {
    const encrypted = peer.cipher.encrypt(utf8ToBytes(JSON.stringify(payload)));
    this.sendRelay({
      type: "SIGNAL_ENC",
      roomId: this.roomId,
      peerId: peer.peerId,
      ciphertext: toBase64Url(encrypted),
    });
  }

  private async onEncryptedPacket(peerId: string, packet: Uint8Array): Promise<void> {
    const peer = this.peers.get(peerId);
    if (!peer) return;

    let completed: ReturnType<ChunkReassembler["push"]>;
    try {
      const decrypted = peer.cipher.decrypt(packet);
      completed = peer.reassembler.push(decrypted);
    } catch {
      return;
    }
    if (!completed || completed.channel !== "rpc") return;

    let req: { kind?: string; id?: string; method?: string; params?: unknown };
    try {
      req = JSON.parse(bytesToUtf8(completed.payload)) as typeof req;
    } catch {
      return;
    }
    if (req.kind !== "req" || !req.id || !req.method) return;

    try {
      const result = await this.router.dispatch(req.method, req.params);
      this.sendToPeer(
        peer,
        "rpc",
        utf8ToBytes(JSON.stringify({ kind: "res", id: req.id, ok: true, result })),
      );
    } catch (err) {
      const code = err instanceof DaemonServiceError ? err.code : "INTERNAL_ERROR";
      const message = err instanceof Error ? err.message : String(err);
      this.sendToPeer(
        peer,
        "rpc",
        utf8ToBytes(
          JSON.stringify({
            kind: "res",
            id: req.id,
            ok: false,
            error: { code, message },
          }),
        ),
      );
    }
  }

  private sendToPeer(peer: PeerConnection, channel: TransportChannel, payload: Uint8Array): void {
    const transferId = `d_${++peer.transferSeq}`;
    const chunks = encodeChunks(channel, transferId, payload);
    const dc = channel === "rpc" ? peer.rpcChannel : peer.streamChannel;

    for (const chunk of chunks) {
      const encrypted = peer.cipher.encrypt(chunk);
      if (dc && dc.readyState === "open") {
        dc.send(Buffer.from(encrypted));
      } else {
        this.sendRelay({
          type: "RELAY_ENC",
          roomId: this.roomId,
          peerId: peer.peerId,
          channel,
          ciphertext: toBase64Url(encrypted),
        });
      }
    }
  }

  private async disposePeer(peer: PeerConnection): Promise<void> {
    try {
      peer.rpcChannel?.close();
      peer.streamChannel?.close();
      if (peer.pc) await peer.pc.close();
    } catch {
      // Ignore cleanup errors
    }
  }

  private sendRelay(msg: RelayMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
