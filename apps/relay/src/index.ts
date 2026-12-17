#!/usr/bin/env node
import { startRelayServer } from "./server.js";

export * from "./config.js";
export * from "./rooms.js";
export * from "./server.js";

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop() ?? "");

if (isMain) {
  const server = await startRelayServer();
  console.log(`[browcode-relay] listening on port ${server.port} (/ws, /healthz)`);

  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
