import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startRelayServer, type RunningRelayServer } from "@nightshift/relay";
import {
  BrowcodeClientTransport,
  RemoteRpcError,
  type WebSocketLike,
} from "@nightshift/transport-client";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startDaemon, type RunningDaemon } from "./index.js";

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
      if (type === "close") {
        ws.on("close", (code, reason) =>
          (listener as (ev: { code?: number; reason?: string }) => void)({
            code,
            reason: reason.toString("utf8"),
          }),
        );
      }
      if (type === "error") ws.on("error", listener as (ev: unknown) => void);
      if (type === "message") {
        ws.on("message", (data) => (listener as (ev: { data: unknown }) => void)({ data }));
      }
    },
  };
}

describe("Daemon <-> Relay <-> TransportClient E2EE Integration", () => {
  const relays: RunningRelayServer[] = [];
  const daemons: RunningDaemon[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (daemons.length > 0) {
      const d = daemons.pop();
      if (d) await d.close();
    }
    while (relays.length > 0) {
      const r = relays.pop();
      if (r) await r.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("pairs over E2EE, executes FS/session RPCs, blocks traversal, and reconnects via reconnectToken", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "browcode-e2e-"));
    tempDirs.push(dir);

    const relay = await startRelayServer({ host: "127.0.0.1", port: 0 });
    relays.push(relay);
    const relayUrl = `ws://127.0.0.1:${relay.port}/ws`;

    const daemon = await startDaemon({
      workspaceDir: dir,
      relayUrl,
      webUrl: "http://127.0.0.1:3000",
      enableWebRtc: false,
    });
    daemons.push(daemon);

    const client1 = new BrowcodeClientTransport({
      relayUrl,
      roomId: daemon.roomId,
      secret: daemon.pairingSecret,
      mode: "pair",
      webSocketFactory: wsAdapter,
    });

    const mode = await client1.connect();
    expect(mode).toBe("relay");

    const info = await client1.rpc.call("session.info", {});
    expect(info.workspace.rootPath).toBe(daemon.workspaceRoot);
    expect(info.reconnectToken.length).toBeGreaterThan(16);

    await client1.rpc.call("fs.writeFile", {
      path: "src/app.ts",
      content: "export const greeting = 'browcode';\n",
    });

    const read = await client1.rpc.call("fs.readFile", { path: "src/app.ts" });
    expect(read.content).toContain("browcode");

    const grep = await client1.rpc.call("fs.grep", { query: "greeting" });
    expect(grep.matches[0]?.path).toBe("src/app.ts");

    await expect(
      client1.rpc.call("fs.readFile", { path: "../outside.txt" }),
    ).rejects.toBeInstanceOf(RemoteRpcError);

    client1.close();

    // Reconnect using short-lived reconnectToken instead of pairingSecret
    const client2 = new BrowcodeClientTransport({
      relayUrl,
      roomId: daemon.roomId,
      secret: info.reconnectToken,
      mode: "reconnect",
      webSocketFactory: wsAdapter,
    });
    await client2.connect();
    const readAgain = await client2.rpc.call("fs.readFile", { path: "src/app.ts" });
    expect(readAgain.content).toContain("browcode");
    client2.close();
  });
});
