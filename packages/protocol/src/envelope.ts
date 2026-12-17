import { z } from "zod";

export const RpcErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type RpcError = z.infer<typeof RpcErrorSchema>;

export const WireJsonEnvelopeSchema = z.union([
  z.object({
    kind: z.literal("req"),
    id: z.string(),
    method: z.string(),
    params: z.unknown(),
  }),
  z.object({
    kind: z.literal("res"),
    id: z.string(),
    ok: z.literal(true),
    result: z.unknown(),
  }),
  z.object({
    kind: z.literal("res"),
    id: z.string(),
    ok: z.literal(false),
    error: RpcErrorSchema,
  }),
  z.object({
    kind: z.literal("evt"),
    topic: z.string(),
    payload: z.unknown(),
  }),
]);
export type WireJsonEnvelope = z.infer<typeof WireJsonEnvelopeSchema>;

export const ChunkHeaderSchema = z.object({
  transferId: z.string(),
  seq: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  channel: z.enum(["rpc", "stream"]),
});
export type ChunkHeader = z.infer<typeof ChunkHeaderSchema>;

export const DEFAULT_CHUNK_SIZE_BYTES = 16 * 1024;
