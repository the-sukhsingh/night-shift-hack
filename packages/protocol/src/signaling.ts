import { z } from "zod";

export const IceServerSchema = z.object({
  urls: z.union([z.string(), z.array(z.string())]),
  username: z.string().optional(),
  credential: z.string().optional(),
});
export type IceServer = z.infer<typeof IceServerSchema>;

/** Unencrypted control messages exchanged with the Signaling / Relay server. */
export const RelayMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("REGISTER"),
    roomId: z.string().min(8),
    daemonPublicKey: z.string().min(16),
  }),
  z.object({
    type: z.literal("REGISTERED"),
    roomId: z.string(),
    iceServers: z.array(IceServerSchema),
  }),
  z.object({
    type: z.literal("JOIN"),
    roomId: z.string().min(8),
    clientPublicKey: z.string().min(16),
    clientProof: z.string().min(16),
    mode: z.enum(["pair", "reconnect"]).default("pair"),
  }),
  z.object({
    type: z.literal("PEER_JOIN"),
    peerId: z.string(),
    clientPublicKey: z.string(),
    clientProof: z.string(),
    mode: z.enum(["pair", "reconnect"]),
  }),
  z.object({
    type: z.literal("PEER_ACCEPT"),
    roomId: z.string(),
    peerId: z.string(),
    daemonPublicKey: z.string(),
    hostProof: z.string(),
    iceServers: z.array(IceServerSchema),
  }),
  z.object({
    type: z.literal("PEER_REJECT"),
    roomId: z.string(),
    peerId: z.string(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal("SIGNAL_ENC"),
    roomId: z.string(),
    peerId: z.string(),
    ciphertext: z.string(),
  }),
  z.object({
    type: z.literal("RELAY_ENC"),
    roomId: z.string(),
    peerId: z.string(),
    channel: z.enum(["rpc", "stream"]),
    ciphertext: z.string(),
  }),
  z.object({
    type: z.literal("PEER_DISCONNECTED"),
    roomId: z.string(),
    peerId: z.string(),
  }),
  z.object({
    type: z.literal("PING"),
    ts: z.number(),
  }),
  z.object({
    type: z.literal("PONG"),
    ts: z.number(),
  }),
  z.object({
    type: z.literal("ERROR"),
    code: z.string(),
    message: z.string(),
  }),
]);

export type RelayMessage = z.infer<typeof RelayMessageSchema>;

/** Encrypted inner signaling payload exchanged over SIGNAL_ENC. */
export const EncryptedSignalPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("sdp"),
    sdpType: z.enum(["offer", "answer"]),
    sdp: z.string(),
  }),
  z.object({
    kind: z.literal("ice"),
    candidate: z.string(),
    sdpMid: z.string().nullable().optional(),
    sdpMLineIndex: z.number().nullable().optional(),
  }),
  z.object({
    kind: z.literal("fallback-ready"),
    reason: z.string().optional(),
  }),
]);

export type EncryptedSignalPayload = z.infer<typeof EncryptedSignalPayloadSchema>;
