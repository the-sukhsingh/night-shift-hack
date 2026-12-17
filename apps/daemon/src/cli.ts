#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";
import qrcode from "qrcode-terminal";
import { startDaemon } from "./index.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    relay: { type: "string", short: "r" },
    web: { type: "string", short: "w" },
    "allow-workspace-switch": { type: "boolean", default: false },
    roots: { type: "string" },
    "session-ttl": { type: "string" },
    "opencode-url": { type: "string" },
    "no-qr": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log(`
browcode [dir] [options]

Options:
  -r, --relay <url>              Relay WebSocket URL (default: wss://relay.browcode.sukhjitsingh.tech/ws)
  -w, --web <url>                Web IDE origin URL (default: https://app.browcode.sukhjitsingh.tech)
      --allow-workspace-switch   Allow switching folders from the browser UI
      --roots <paths>            Comma-separated allowed workspace root folders
      --session-ttl <hours>      Reconnect token TTL in hours (default: 12)
      --opencode-url <url>       Connect to an existing opencode serve URL
      --no-qr                    Suppress terminal QR code output
  -h, --help                     Show this help message
`);
  process.exit(0);
}

const workspaceDir = path.resolve(positionals[0] ?? process.cwd());
const relayUrl = values.relay || process.env.BROWCODE_RELAY_URL || "wss://relay.browcode.sukhjitsingh.tech/ws";
const webUrl = values.web || process.env.BROWCODE_WEB_URL || "https://app.browcode.sukhjitsingh.tech";
const ttlHours = Number(values["session-ttl"] || "12");
const sessionTtlMs = Number.isFinite(ttlHours) && ttlHours > 0 ? ttlHours * 3600_000 : undefined;
const allowedRoots = values.roots
  ? values.roots
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : undefined;

const daemon = await startDaemon({
  workspaceDir,
  relayUrl,
  webUrl,
  allowWorkspaceSwitch: values["allow-workspace-switch"],
  allowedRoots,
  sessionTtlMs,
  openCodeBaseUrl: values["opencode-url"],
});

function copyToClipboard(text: string): boolean {
  const candidates: Array<[string, string[]]> =
    process.platform === "win32"
      ? [["clip", []]]
      : process.platform === "darwin"
        ? [["pbcopy", []]]
        : [
            ["wl-copy", []],
            ["xclip", ["-selection", "clipboard"]],
          ];

  for (const [cmd, args] of candidates) {
    const res = spawnSync(cmd, args, { input: text, stdio: ["pipe", "ignore", "ignore"] });
    if (res.status === 0) return true;
  }
  return false;
}

const copied = copyToClipboard(daemon.pairingToken);

console.log("\n==================================================");
console.log("  NightShift Daemon Ready (E2EE)");
console.log("==================================================");
console.log(`  Workspace : ${daemon.workspaceRoot}`);
console.log(`  Relay     : ${relayUrl}`);
console.log(`  Open URL  : ${daemon.pairingUrl}`);
console.log(`  Pair Code : ${daemon.pairingToken}${copied ? "  (copied to clipboard)" : ""}`);
console.log("==================================================\n");

if (!values["no-qr"]) {
  qrcode.generate(daemon.pairingUrl, { small: true });
}

const shutdown = async () => {
  console.log("\n[browcode] Shutting down...");
  await daemon.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
