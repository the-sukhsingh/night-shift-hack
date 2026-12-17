import {
  SessionCipher,
  bytesToUtf8,
  computeAuthProof,
  computeInitialJoinProof,
  deriveSessionKeys,
  fromBase64Url,
  generateX25519KeyPair,
  toBase64Url,
  utf8ToBytes,
  verifyAuthProof,
  type KeyPair,
} from "@nightshift/crypto";
import {
  ChunkReassembler,
  EncryptedSignalPayloadSchema,
  RelayMessageSchema,
  encodeChunks,
  type EncryptedSignalPayload,
  type IceServer,
  type RelayMessage,
  type TransportChannel,
} from "@nightshift/protocol";
import { RpcClient } from "./rpc-client.js";
import type {
  ClientTransportOptions,
  RtcDataChannelLike,
  RtcPeerConnectionLike,
  TransportConnectionState,
  TransportMode,
  WebSocketLike,
} from "./types.js";

/**
 * Headless E2EE transport client for Browcode.
 * Establishes mutual X25519+HMAC authentication via the Signaling Relay,
 * prefers direct WebRTC DataChannels, and falls back seamlessly to encrypted WS relay.
 */
export class BrowcodeClientTransport {
  readonly rpc: RpcClient;

  private readonly reassembler = new ChunkReassembler();
  private readonly stateListeners = new Set<(state: TransportConnectionState) => void>();
  private readonly streamListeners = new Set<(data: Uint8Array) => void>();
  private readonly webrtcTimeoutMs: number;

  private state: TransportConnectionState = { status: "idle" };
  private ws: WebSocketLike | null = null;
  private pc: RtcPeerConnectionLike | null = null;
  private rpcChannel: RtcDataChannelLike | null = null;
  private streamChannel: RtcDataChannelLike | null = null;

  private keyPair: KeyPair | null = null;
  private cipher: SessionCipher | null = null;
  private peerId: string | null = null;
  private activeMode: TransportMode | null = null;
  private webrtcFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private transferSeq = 0;

  private connectResolve: ((mode: TransportMode) => void) | null = null;
  private connectReject: ((err: Error) => void) | null = null;

  constructor(private readonly options: ClientTransportOptions) {
    this.webrtcTimeoutMs = options.webrtcTimeoutMs ?? 5_000;
    this.rpc = new RpcClient(
      (bytes) => this.sendPayload("rpc", bytes),
      options.rpcTimeoutMs ?? 30_000,
    );
  }

  /** Current connection state snapshot. */
  getState(): TransportConnectionState {
    return this.state;
  }

  /** Subscribe to transport state transitions; immediately emits current state. */
  onStateChange(listener: (state: TransportConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => this.stateListeners.delete(listener);
  }

  /** Subscribe to binary stream frames arriving on the `stream` channel. */
  onStreamData(listener: (data: Uint8Array) => void): () => void {
    this.streamListeners.add(listener);
    return () => this.streamListeners.delete(listener);
  }

  /** Send binary data on the `stream` channel. */
  sendStreamData(data: Uint8Array): void {
    this.sendPayload("stream", data);
  }

  /** Connect to the relay, authenticate the daemon, and bring up WebRTC or WS relay transport. */
  async connect(): Promise<TransportMode> {
    if (this.state.status === "connected") {
      return this.state.mode;
    }

    this.setState({ status: "connecting" });
    this.keyPair = generateX25519KeyPair();

    const wsFactory =
      this.options.webSocketFactory ??
      ((url: string) => new globalThis.WebSocket(url) as unknown as WebSocketLike);

    const ws = wsFactory(this.options.relayUrl);
    this.ws = ws;

    return new Promise<TransportMode>((resolve, reject) => {
      this.connectResolve = resolve;
      this.connectReject = reject;

      ws.addEventListener("open", () => {
        if (!this.keyPair) return;
        this.setState({ status: "handshaking" });
        const clientProof = computeInitialJoinProof({
          sharedSecretToken: this.options.secret,
          roomId: this.options.roomId,
          clientPublicKey: this.keyPair.publicKey,
        });
        this.sendRelay({
          type: "JOIN",
          roomId: this.options.roomId,
          clientPublicKey: toBase64Url(this.keyPair.publicKey),
          clientProof,
          mode: this.options.mode ?? "pair",
        });
      });

      ws.addEventListener("message", (ev) => {
        void this.handleRelayRawMessage(ev.data);
      });

      ws.addEventListener("error", () => {
        this.failConnect("WebSocket connection to relay failed.");
      });

      ws.addEventListener("close", (ev) => {
        const reason = ev.reason || `Relay closed (${String(ev.code ?? 1000)})`;
        if (this.state.status !== "connected") {
          this.failConnect(reason);
        } else if (this.activeMode === "relay") {
          this.close(reason);
        }
      });
    });
  }

  /** Close WebRTC, WebSocket relay, and pending RPC calls. */
  close(reason = "Client closed transport"): void {
    if (this.webrtcFallbackTimer) {
      clearTimeout(this.webrtcFallbackTimer);
      this.webrtcFallbackTimer = null;
    }
    this.rpcChannel?.close();
    this.streamChannel?.close();
    this.pc?.close();
    this.ws?.close(1000, reason);

    this.rpcChannel = null;
    this.streamChannel = null;
    this.pc = null;
    this.ws = null;
    this.activeMode = null;

    this.rpc.rejectAll(reason);
    this.setState({ status: "closed", reason });
  }

  private async handleRelayRawMessage(raw: unknown): Promise<void> {
    let parsed: RelayMessage;
    try {
      const text = typeof raw === "string" ? raw : bytesToUtf8(await toBytes(raw));
      parsed = RelayMessageSchema.parse(JSON.parse(text));
    } catch {
      return;
    }

    switch (parsed.type) {
      case "PEER_ACCEPT":
        await this.onPeerAccept(parsed);
        break;
      case "PEER_REJECT":
        this.failConnect(`Pairing rejected: ${parsed.reason}`);
        break;
      case "SIGNAL_ENC":
        await this.onSignalEncrypted(parsed.ciphertext);
        break;
      case "RELAY_ENC":
        this.onEncryptedPacket(fromBase64Url(parsed.ciphertext));
        break;
      case "PEER_DISCONNECTED":
        this.close("Remote machine daemon disconnected");
        break;
      case "ERROR":
        this.failConnect(`${parsed.code}: ${parsed.message}`);
        break;
      default:
        break;
    }
  }

  private async onPeerAccept(
    msg: Extract<RelayMessage, { type: "PEER_ACCEPT" }>,
  ): Promise<void> {
    if (!this.keyPair) return;

    const daemonPublicKey = fromBase64Url(msg.daemonPublicKey);
    const keys = deriveSessionKeys({
      mySecretKey: this.keyPair.secretKey,
      theirPublicKey: daemonPublicKey,
      sharedSecretToken: this.options.secret,
      roomId: this.options.roomId,
      role: "browser",
    });

    const hostValid = verifyAuthProof({
      authKey: keys.authKey,
      label: "host",
      roomId: this.options.roomId,
      clientPublicKey: this.keyPair.publicKey,
      daemonPublicKey,
      proof: msg.hostProof,
    });

    if (!hostValid) {
      this.failConnect("Host authentication proof failed (invalid pairing secret or MITM).");
      return;
    }

    this.peerId = msg.peerId;
    this.cipher = new SessionCipher(keys);

    // Send browser's authenticated proof immediately as an encrypted signal check
    const clientProof = computeAuthProof({
      authKey: keys.authKey,
      label: "client",
      roomId: this.options.roomId,
      clientPublicKey: this.keyPair.publicKey,
      daemonPublicKey,
    });
    this.sendEncryptedSignal({ kind: "fallback-ready", reason: clientProof });

    const rtcFactory = this.getRtcFactory();
    if (!rtcFactory) {
      this.activateTransport("relay");
      return;
    }

    this.webrtcFallbackTimer = setTimeout(() => {
      if (this.activeMode === null) {
        this.activateTransport("relay");
      }
    }, this.webrtcTimeoutMs);

    try {
      await this.startWebRtcNegotiation(rtcFactory, msg.iceServers);
    } catch {
      this.activateTransport("relay");
    }
  }

  private getRtcFactory(): ((iceServers: IceServer[]) => RtcPeerConnectionLike) | null {
    if (this.options.rtcPeerConnectionFactory) {
      return this.options.rtcPeerConnectionFactory;
    }
    if (typeof globalThis.RTCPeerConnection === "function") {
      return (iceServers) =>
        new globalThis.RTCPeerConnection({ iceServers }) as unknown as RtcPeerConnectionLike;
    }
    return null;
  }

  private async startWebRtcNegotiation(
    rtcFactory: (iceServers: IceServer[]) => RtcPeerConnectionLike,
    iceServers: IceServer[],
  ): Promise<void> {
    const pc = rtcFactory(iceServers);
    this.pc = pc;

    const rpcChannel = pc.createDataChannel("rpc", { ordered: true });
    rpcChannel.binaryType = "arraybuffer";
    this.rpcChannel = rpcChannel;

    const streamChannel = pc.createDataChannel("stream", { ordered: true });
    streamChannel.binaryType = "arraybuffer";
    this.streamChannel = streamChannel;

    const onChannelOpen = () => {
      if (rpcChannel.readyState === "open" && streamChannel.readyState === "open") {
        this.activateTransport("webrtc");
      }
    };

    const bindChannel = (ch: RtcDataChannelLike) => {
      ch.onopen = onChannelOpen;
      ch.onmessage = (ev) => {
        void toBytes(ev.data).then((bytes) => this.onEncryptedPacket(bytes));
      };
      ch.onclose = () => {
        if (this.activeMode === "webrtc" && this.ws?.readyState === 1) {
          this.activateTransport("relay");
        }
      };
    };

    bindChannel(rpcChannel);
    bindChannel(streamChannel);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendEncryptedSignal({
          kind: "ice",
          candidate: ev.candidate.candidate,
          sdpMid: ev.candidate.sdpMid,
          sdpMLineIndex: ev.candidate.sdpMLineIndex,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        if (this.activeMode === "webrtc" && this.ws?.readyState === 1) {
          this.activateTransport("relay");
        }
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    if (offer.sdp) {
      this.sendEncryptedSignal({ kind: "sdp", sdpType: "offer", sdp: offer.sdp });
    }
  }

  private async onSignalEncrypted(ciphertextB64: string): Promise<void> {
    if (!this.cipher || !this.pc) return;
    try {
      const plaintext = this.cipher.decrypt(fromBase64Url(ciphertextB64));
      const signal = EncryptedSignalPayloadSchema.parse(JSON.parse(bytesToUtf8(plaintext)));
      if (signal.kind === "sdp" && signal.sdpType === "answer") {
        await this.pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
      } else if (signal.kind === "ice") {
        await this.pc.addIceCandidate({
          candidate: signal.candidate,
          sdpMid: signal.sdpMid ?? undefined,
          sdpMLineIndex: signal.sdpMLineIndex ?? undefined,
        });
      }
    } catch {
      // Ignore invalid or late signaling packets
    }
  }

  private sendEncryptedSignal(payload: EncryptedSignalPayload): void {
    if (!this.cipher || !this.peerId) return;
    const encrypted = this.cipher.encrypt(utf8ToBytes(JSON.stringify(payload)));
    this.sendRelay({
      type: "SIGNAL_ENC",
      roomId: this.options.roomId,
      peerId: this.peerId,
      ciphertext: toBase64Url(encrypted),
    });
  }

  private activateTransport(mode: TransportMode): void {
    if (this.webrtcFallbackTimer) {
      clearTimeout(this.webrtcFallbackTimer);
      this.webrtcFallbackTimer = null;
    }

    if (this.activeMode === mode) return;
    this.activeMode = mode;
    this.setState({ status: "connected", mode });

    if (this.connectResolve) {
      const resolve = this.connectResolve;
      this.connectResolve = null;
      this.connectReject = null;
      resolve(mode);
    }
  }

  private sendPayload(channel: TransportChannel, payload: Uint8Array): void {
    if (!this.cipher || !this.activeMode) {
      throw new Error("Transport is not connected");
    }

    const transferId = `c_${++this.transferSeq}`;
    const chunks = encodeChunks(channel, transferId, payload);

    for (const chunk of chunks) {
      const encrypted = this.cipher.encrypt(chunk);
      if (this.activeMode === "webrtc") {
        const dc = channel === "rpc" ? this.rpcChannel : this.streamChannel;
        if (dc && dc.readyState === "open") {
          dc.send(encrypted);
          continue;
        }
        this.activateTransport("relay");
      }

      if (!this.peerId) {
        throw new Error("Missing peerId for relay fallback");
      }
      this.sendRelay({
        type: "RELAY_ENC",
        roomId: this.options.roomId,
        peerId: this.peerId,
        channel,
        ciphertext: toBase64Url(encrypted),
      });
    }
  }

  private onEncryptedPacket(packet: Uint8Array): void {
    if (!this.cipher) return;
    const chunkBytes = this.cipher.decrypt(packet);
    const completed = this.reassembler.push(chunkBytes);
    if (!completed) return;

    if (completed.channel === "rpc") {
      this.rpc.handleIncomingBytes(completed.payload);
    } else {
      for (const listener of this.streamListeners) {
        listener(completed.payload);
      }
    }
  }

  private sendRelay(msg: RelayMessage): void {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private failConnect(error: string): void {
    this.setState({ status: "error", error });
    if (this.connectReject) {
      const reject = this.connectReject;
      this.connectResolve = null;
      this.connectReject = null;
      reject(new Error(error));
    }
  }

  private setState(next: TransportConnectionState): void {
    this.state = next;
    for (const listener of this.stateListeners) {
      listener(next);
    }
  }
}

async function toBytes(data: unknown): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }
  return utf8ToBytes(String(data));
}
