import type { RelayMessage } from "@nightshift/protocol";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startRelayServer, type RunningRelayServer } from "./server.js";

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function nextMessage(ws: WebSocket): Promise<RelayMessage> {
  return new Promise((resolve, reject) => {
    const onMessage = (data: WebSocket.RawData) => {
      cleanup();
      resolve(JSON.parse(data.toString("utf8")) as RelayMessage);
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      ws.off("message", onMessage);
      ws.off("error", onError);
    };
    ws.on("message", onMessage);
    ws.on("error", onError);
  });
}

describe("@nightshift/relay", () => {
  const servers: RunningRelayServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) await s.close();
    }
  });

  it("serves /healthz and relays handshake, signaling, and opaque frames", async () => {
    const server = await startRelayServer({ host: "127.0.0.1", port: 0 });
    servers.push(server);

    const healthRes = await fetch(`http://127.0.0.1:${server.port}/healthz`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; rooms: number };
    expect(health.ok).toBe(true);
    expect(health.rooms).toBe(0);

    const wsUrl = `ws://127.0.0.1:${server.port}/ws`;
    const daemon = await connectWs(wsUrl);
    const browser = await connectWs(wsUrl);

    const registeredP = nextMessage(daemon);
    daemon.send(
      JSON.stringify({
        type: "REGISTER",
        roomId: "room_test_12345",
        daemonPublicKey: "daemon_pk_1234567890",
      }),
    );
    const registered = await registeredP;
    expect(registered.type).toBe("REGISTERED");

    const peerJoinP = nextMessage(daemon);
    browser.send(
      JSON.stringify({
        type: "JOIN",
        roomId: "room_test_12345",
        clientPublicKey: "client_pk_1234567890",
        clientProof: "client_proof_1234567890",
        mode: "pair",
      }),
    );
    const peerJoin = await peerJoinP;
    expect(peerJoin.type).toBe("PEER_JOIN");
    if (peerJoin.type !== "PEER_JOIN") throw new Error("unexpected");

    // Signaling before PEER_ACCEPT should be blocked
    const rejectSigP = nextMessage(browser);
    browser.send(
      JSON.stringify({
        type: "SIGNAL_ENC",
        roomId: "room_test_12345",
        peerId: peerJoin.peerId,
        ciphertext: "blocked",
      }),
    );
    const blocked = await rejectSigP;
    expect(blocked.type).toBe("ERROR");

    // Accept peer
    const acceptedP = nextMessage(browser);
    daemon.send(
      JSON.stringify({
        type: "PEER_ACCEPT",
        roomId: "room_test_12345",
        peerId: peerJoin.peerId,
        daemonPublicKey: "daemon_pk_1234567890",
        hostProof: "host_proof_1234567890",
        iceServers: [],
      }),
    );
    const accepted = await acceptedP;
    expect(accepted.type).toBe("PEER_ACCEPT");

    // Forward opaque RELAY_ENC from browser -> daemon
    const relayedToDaemonP = nextMessage(daemon);
    browser.send(
      JSON.stringify({
        type: "RELAY_ENC",
        roomId: "room_test_12345",
        peerId: peerJoin.peerId,
        channel: "rpc",
        ciphertext: "opaque-ciphertext-123",
      }),
    );
    const relayed = await relayedToDaemonP;
    expect(relayed).toEqual({
      type: "RELAY_ENC",
      roomId: "room_test_12345",
      peerId: peerJoin.peerId,
      channel: "rpc",
      ciphertext: "opaque-ciphertext-123",
    });

    // Browser disconnect notifies daemon
    const disconnectP = nextMessage(daemon);
    browser.close();
    const disconnected = await disconnectP;
    expect(disconnected.type).toBe("PEER_DISCONNECTED");

    daemon.close();
  });

  it("returns ROOM_NOT_FOUND for unknown rooms", async () => {
    const server = await startRelayServer({ host: "127.0.0.1", port: 0 });
    servers.push(server);

    const ws = await connectWs(`ws://127.0.0.1:${server.port}/ws`);
    const errP = nextMessage(ws);
    ws.send(
      JSON.stringify({
        type: "JOIN",
        roomId: "missing_room_1234",
        clientPublicKey: "client_pk_1234567890",
        clientProof: "client_proof_1234567890",
      }),
    );
    const msg = await errP;
    expect(msg).toMatchObject({ type: "ERROR", code: "ROOM_NOT_FOUND" });
    ws.close();
  });
});
