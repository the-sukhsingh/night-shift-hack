import http from "node:http";
import { RelayMessageSchema } from "@nightshift/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import { loadRelayConfig, type RelayConfig } from "./config.js";
import { RoomRegistry } from "./rooms.js";

export interface RunningRelayServer {
  httpServer: http.Server;
  wss: WebSocketServer;
  registry: RoomRegistry;
  port: number;
  close(): Promise<void>;
}

/**
 * Create and start the Browcode Signaling & Encrypted WebSocket Relay server.
 * Serves `/healthz` over HTTP and `/ws` for WebSocket signaling/relay.
 */
export async function startRelayServer(
  overrides: Partial<RelayConfig> = {},
): Promise<RunningRelayServer> {
  const config: RelayConfig = { ...loadRelayConfig(), ...overrides };
  const startedAt = Date.now();
  const registry = new RoomRegistry(config.iceServers, config.roomTtlMs);

  const httpServer = http.createServer((req, res) => {
    if (req.url === "/healthz" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: registry.roomCount,
          uptimeMs: Date.now() - startedAt,
        }),
      );
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  const wss = new WebSocketServer({
    server: httpServer,
    path: "/ws",
    maxPayload: config.maxMessageBytes,
  });

  wss.on("connection", (socket) => {
    socket.on("message", (raw) => handleMessage(registry, socket, raw));
    socket.on("close", () => registry.handleDisconnect(socket));
    socket.on("error", () => registry.handleDisconnect(socket));
  });

  const cleanupTimer = setInterval(() => {
    registry.cleanupExpired();
  }, 60_000);
  cleanupTimer.unref();

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(config.port, config.host, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  const address = httpServer.address();
  const actualPort = typeof address === "object" && address ? address.port : config.port;

  return {
    httpServer,
    wss,
    registry,
    port: actualPort,
    async close() {
      clearInterval(cleanupTimer);
      for (const client of wss.clients) {
        client.close(1001, "Server shutting down");
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

function handleMessage(registry: RoomRegistry, socket: WebSocket, raw: unknown): void {
  let json: unknown;
  try {
    const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw);
    json = JSON.parse(text);
  } catch {
    registry.sendError(socket, "INVALID_JSON", "Message must be valid JSON.");
    return;
  }

  const parsed = RelayMessageSchema.safeParse(json);
  if (!parsed.success) {
    registry.sendError(socket, "INVALID_MESSAGE", "Message failed schema validation.");
    return;
  }

  const msg = parsed.data;
  switch (msg.type) {
    case "REGISTER":
      registry.registerDaemon(msg.roomId, msg.daemonPublicKey, socket);
      break;
    case "JOIN":
      registry.joinPeer(msg.roomId, msg.clientPublicKey, msg.clientProof, msg.mode, socket);
      break;
    case "PEER_ACCEPT":
      registry.acceptPeer(socket, msg);
      break;
    case "PEER_REJECT":
      registry.rejectPeer(socket, msg);
      break;
    case "SIGNAL_ENC":
    case "RELAY_ENC":
      registry.forwardOpaque(socket, msg);
      break;
    case "PING":
      if (socket.readyState === socket.OPEN) {
        socket.send(JSON.stringify({ type: "PONG", ts: msg.ts }));
      }
      break;
    default:
      break;
  }
}
