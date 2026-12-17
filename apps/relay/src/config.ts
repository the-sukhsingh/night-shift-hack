import type { IceServer } from "@nightshift/protocol";

export interface RelayConfig {
  host: string;
  port: number;
  roomTtlMs: number;
  maxMessageBytes: number;
  iceServers: IceServer[];
}

const DEFAULT_ICE_SERVERS: IceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
];

/** Load relay server configuration from environment variables with safe defaults. */
export function loadRelayConfig(env: NodeJS.ProcessEnv = process.env): RelayConfig {
  const port = parsePositiveInt(env.PORT, 8787);
  const host = env.HOST?.trim() || "0.0.0.0";
  const roomTtlMs = parsePositiveInt(env.ROOM_TTL_MS, 24 * 60 * 60 * 1000);
  const maxMessageBytes = parsePositiveInt(env.MAX_MESSAGE_BYTES, 1024 * 1024);

  let iceServers = DEFAULT_ICE_SERVERS;
  if (env.ICE_SERVERS?.trim()) {
    const parsed = JSON.parse(env.ICE_SERVERS) as unknown;
    if (Array.isArray(parsed)) {
      iceServers = parsed as IceServer[];
    }
  }

  return { host, port, roomTtlMs, maxMessageBytes, iceServers };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
