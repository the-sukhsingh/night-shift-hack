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
} from "@nightshift/crypto";
import {
  ChunkReassembler,
  EncryptedSignalPayloadSchema,
  RelayMessageSchema,
  encodeChunks,
  type RelayMessage,
} from "@nightshift/protocol";
import { startRelayServer, type RunningRelayServer } from "@nightshift/relay";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import {
  BrowcodeClientTransport,
  RemoteRpcError,
  type RtcDataChannelLike,
  type RtcPeerConnectionLike,
  type WebSocketLike,
} from "./index.js";

function wsAdapter(url: string): WebSocketLike {
  const ws = new WebSocket(url);
  return {
    get readyState() {
      return ws.readyState;
    },
    send(data) {
      ws.send(data);
    },
    close(code, reason) {
      ws.close(code, reason);
    },
    addEventListener(type, listener) {
      if (type === "open") ws.on("open", listener as () => void);
      if (type === "close") ws.on("close", (code, reason) => (listener as (ev: { code?: number; reason?: string }) => void)({ code, reason: reason.toString("utf8") }));
      if (type === "error") ws.on("error", listener as (ev: unknown) => void);
      if (type === "message") ws.on("message", (data) => (listener as (ev: { data: unknown }) => void)({ data }));
    },
  };
}

function createFakeRtcPair() {
  const daemonChannels = new Map<string, RtcDataChannelLike>();
  const clientChannels = new Map<string, RtcDataChannelLike>();

  const makeChannelPair = (label: string) => {
    const clientCh: RtcDataChannelLike & { readyState: string } = {
      label,
      readyState: "connecting",
      binaryType: "arraybuffer",
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      send(data) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        queueMicrotask(() => daemonCh.onmessage?.({ data: bytes }));
      },
      close() {
        clientCh.readyState = "closed";
        daemonCh.readyState = "closed";
        clientCh.onclose?.();
        daemonCh.onclose?.();
      },
    };
    const daemonCh: RtcDataChannelLike & { readyState: string } = {
      label,
      readyState: "connecting",
      binaryType: "arraybuffer",
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      send(data) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        queueMicrotask(() => clientCh.onmessage?.({ data: bytes }));
      },
      close() {
        clientCh.readyState = "closed";
        daemonCh.readyState = "closed";
        daemonCh.onclose?.();
        clientCh.onclose?.();
      },
    };
    clientChannels.set(label, clientCh);
    daemonChannels.set(label, daemonCh);
    return { clientCh, daemonCh };
  };

  const clientPc: RtcPeerConnectionLike = {
    onicecandidate: null,
    onconnectionstatechange: null,
    connectionState: "new",
    createDataChannel(label) {
      return makeChannelPair(label).clientCh;
    },
    async createOffer() {
      return { type: "offer", sdp: "fake-sdp-offer" };
    },
    async setLocalDescription() {
      queueMicrotask(() => {
        clientPc.onicecandidate?.({ candidate: { candidate: "cand:1", sdpMid: "0", sdpMLineIndex: 0 } });
      });
    },
    async setRemoteDescription() {
      for (const ch of clientChannels.values()) {
        (ch as { readyState: string }).readyState = "open";
        ch.onopen?.();
      }
      for (const ch of daemonChannels.values()) {
        (ch as { readyState: string }).readyState = "open";
        ch.onopen?.();
      }
    },
    async addIceCandidate() {},
    close() {
      for (const ch of clientChannels.values()) ch.close();
    },
  };

  return { clientPc, daemonChannels };
}

async function startSimulatedDaemon(params: {
  relayUrl: string;
  roomId: string;
  secret: string;
  daemonChannels?: Map<string, RtcDataChannelLike>;
}) {
  const daemonKeys = generateX25519KeyPair();
  const ws = new WebSocket(params.relayUrl);
  const reassembler = new ChunkReassembler();
  let cipher: SessionCipher | null = null;
  let activePeerId = "";

  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => {
      ws.send(
        JSON.stringify({
          type: "REGISTER",
          roomId: params.roomId,
          daemonPublicKey: toBase64Url(daemonKeys.publicKey),
        }),
      );
      resolve();
    });
    ws.once("error", reject);
  });

  const sendEncryptedToClient = (channel: "rpc" | "stream", payload: Uint8Array, viaWebRtc: boolean) => {
    if (!cipher) return;
    const chunks = encodeChunks(channel, `d_${Date.now()}`, payload);
    for (const chunk of chunks) {
      const enc = cipher.encrypt(chunk);
      const dc = params.daemonChannels?.get(channel);
      if (viaWebRtc && dc && dc.readyState === "open") {
        dc.send(enc);
      } else {
        ws.send(
          JSON.stringify({
            type: "RELAY_ENC",
            roomId: params.roomId,
            peerId: activePeerId,
            channel,
            ciphertext: toBase64Url(enc),
          }),
        );
      }
    }
  };

  const handlePacket = (packet: Uint8Array, viaWebRtc: boolean) => {
    if (!cipher) return;
    const plain = cipher.decrypt(packet);
    const done = reassembler.push(plain);
    if (!done || done.channel !== "rpc") return;
    const req = JSON.parse(bytesToUtf8(done.payload)) as {
      kind: string;
      id: string;
      method: string;
      params: { path?: string };
    };
    if (req.kind !== "req") return;

    if (req.method === "fs.readFile") {
      if (req.params?.path === "missing.txt") {
        sendEncryptedToClient(
          "rpc",
          utf8ToBytes(
            JSON.stringify({
              kind: "res",
              id: req.id,
              ok: false,
              error: { code: "ENOENT", message: "File not found" },
            }),
          ),
          viaWebRtc,
        );
        return;
      }
      sendEncryptedToClient(
        "rpc",
        utf8ToBytes(
          JSON.stringify({
            kind: "res",
            id: req.id,
            ok: true,
            result: {
              path: req.params?.path ?? "README.md",
              content: "# Browcode",
              encoding: "utf8",
              size: 10,
              mtimeMs: 1234,
              isBinary: false,
              truncated: false,
            },
          }),
        ),
        viaWebRtc,
      );
    }
  };

  if (params.daemonChannels) {
    // Bind channels once created by fake RTC pair
    queueMicrotask(() => {
      for (const ch of params.daemonChannels?.values() ?? []) {
        ch.onmessage = (ev) => handlePacket(ev.data as Uint8Array, true);
      }
    });
  }

  ws.on("message", (raw) => {
    const msg = RelayMessageSchema.parse(JSON.parse(raw.toString("utf8"))) as RelayMessage;
    if (msg.type === "PEER_JOIN") {
      const clientPk = fromBase64Url(msg.clientPublicKey);
      const validJoin = verifyInitialJoinProof({
        sharedSecretToken: params.secret,
        roomId: params.roomId,
        clientPublicKey: clientPk,
        proof: msg.clientProof,
      });
      if (!validJoin) {
        ws.send(
          JSON.stringify({
            type: "PEER_REJECT",
            roomId: params.roomId,
            peerId: msg.peerId,
            reason: "Bad join proof",
          }),
        );
        return;
      }

      const keys = deriveSessionKeys({
        mySecretKey: daemonKeys.secretKey,
        theirPublicKey: clientPk,
        sharedSecretToken: params.secret,
        roomId: params.roomId,
        role: "daemon",
      });
      cipher = new SessionCipher(keys);
      activePeerId = msg.peerId;
      const hostProof = computeAuthProof({
        authKey: keys.authKey,
        label: "host",
        roomId: params.roomId,
        clientPublicKey: clientPk,
        daemonPublicKey: daemonKeys.publicKey,
      });
      ws.send(
        JSON.stringify({
          type: "PEER_ACCEPT",
          roomId: params.roomId,
          peerId: msg.peerId,
          daemonPublicKey: toBase64Url(daemonKeys.publicKey),
          hostProof,
          iceServers: [],
        }),
      );
    } else if (msg.type === "SIGNAL_ENC" && cipher) {
      const sig = EncryptedSignalPayloadSchema.parse(
        JSON.parse(bytesToUtf8(cipher.decrypt(fromBase64Url(msg.ciphertext)))),
      );
      if (sig.kind === "sdp" && sig.sdpType === "offer") {
        // Bind fake daemon RTC channels before sending answer
        for (const ch of params.daemonChannels?.values() ?? []) {
          ch.onmessage = (ev) => handlePacket(ev.data as Uint8Array, true);
        }
        const answer = cipher.encrypt(
          utf8ToBytes(JSON.stringify({ kind: "sdp", sdpType: "answer", sdp: "fake-sdp-answer" })),
        );
        ws.send(
          JSON.stringify({
            type: "SIGNAL_ENC",
            roomId: params.roomId,
            peerId: msg.peerId,
            ciphertext: toBase64Url(answer),
          }),
        );
      }
    } else if (msg.type === "RELAY_ENC") {
      handlePacket(fromBase64Url(msg.ciphertext), false);
    }
  });

  return {
    close: () => ws.close(),
    emitWatchEvent: (path: string) =>
      sendEncryptedToClient(
        "rpc",
        utf8ToBytes(
          JSON.stringify({
            kind: "evt",
            topic: "fs.watchEvents",
            payload: { events: [{ kind: "change", path }] },
          }),
        ),
        false,
      ),
  };
}

describe("@nightshift/transport-client", () => {
  const servers: RunningRelayServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) await s.close();
    }
  });

  it("connects via encrypted WS relay fallback and runs typed RPC + events", async () => {
    const relay = await startRelayServer({ host: "127.0.0.1", port: 0 });
    servers.push(relay);

    const roomId = generateRoomId();
    const secret = generatePairingSecret();
    const relayUrl = `ws://127.0.0.1:${relay.port}/ws`;
    const daemon = await startSimulatedDaemon({ relayUrl, roomId, secret });

    const client = new BrowcodeClientTransport({
      relayUrl,
      roomId,
      secret,
      webSocketFactory: wsAdapter,
    });

    const mode = await client.connect();
    expect(mode).toBe("relay");

    const file = await client.rpc.call("fs.readFile", { path: "README.md" });
    expect(file.content).toBe("# Browcode");

    await expect(client.rpc.call("fs.readFile", { path: "missing.txt" })).rejects.toBeInstanceOf(
      RemoteRpcError,
    );

    const receivedEvents: string[] = [];
    client.rpc.onEvent("fs.watchEvents", (ev) => {
      receivedEvents.push(...ev.events.map((e) => e.path));
    });
    daemon.emitWatchEvent("src/index.ts");

    await new Promise((r) => setTimeout(r, 50));
    expect(receivedEvents).toEqual(["src/index.ts"]);

    client.close();
    daemon.close();
  });

  it("prefers WebRTC DataChannels when available and falls back to relay on close", async () => {
    const relay = await startRelayServer({ host: "127.0.0.1", port: 0 });
    servers.push(relay);

    const roomId = generateRoomId();
    const secret = generatePairingSecret();
    const relayUrl = `ws://127.0.0.1:${relay.port}/ws`;
    const { clientPc, daemonChannels } = createFakeRtcPair();

    const daemon = await startSimulatedDaemon({
      relayUrl,
      roomId,
      secret,
      daemonChannels,
    });

    const client = new BrowcodeClientTransport({
      relayUrl,
      roomId,
      secret,
      webSocketFactory: wsAdapter,
      rtcPeerConnectionFactory: () => clientPc,
    });

    const mode = await client.connect();
    expect(mode).toBe("webrtc");

    const file = await client.rpc.call("fs.readFile", { path: "src/main.ts" });
    expect(file.path).toBe("src/main.ts");

    // Simulate DataChannel drop -> automatic seamless fallback to relay
    clientPc.close();
    expect(client.getState()).toEqual({ status: "connected", mode: "relay" });

    const fileAfterFallback = await client.rpc.call("fs.readFile", { path: "fallback.ts" });
    expect(fileAfterFallback.path).toBe("fallback.ts");

    client.close();
    daemon.close();
  });

  it("rejects connection when pairing secret is wrong", async () => {
    const relay = await startRelayServer({ host: "127.0.0.1", port: 0 });
    servers.push(relay);

    const roomId = generateRoomId();
    const secret = generatePairingSecret();
    const relayUrl = `ws://127.0.0.1:${relay.port}/ws`;
    const daemon = await startSimulatedDaemon({ relayUrl, roomId, secret });

    const client = new BrowcodeClientTransport({
      relayUrl,
      roomId,
      secret: generatePairingSecret(),
      webSocketFactory: wsAdapter,
    });

    await expect(client.connect()).rejects.toThrow(/Pairing rejected/);
    daemon.close();
  });
});
