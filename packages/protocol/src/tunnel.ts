import { z } from "zod";

export const TunnelProtocolSchema = z.enum(["http", "https"]);
export type TunnelProtocol = z.infer<typeof TunnelProtocolSchema>;

export const TunnelStatusSchema = z.enum(["starting", "active", "stopped", "error"]);
export type TunnelStatus = z.infer<typeof TunnelStatusSchema>;

export const TunnelInfoSchema = z.object({
  port: z.number().int().min(1).max(65535),
  protocol: TunnelProtocolSchema.default("http"),
  url: z.string().nullable(),
  status: TunnelStatusSchema,
  error: z.string().optional(),
  createdAt: z.number(),
});
export type TunnelInfo = z.infer<typeof TunnelInfoSchema>;

export const TunnelStartParamsSchema = z.object({
  port: z.number().int().min(1).max(65535),
  protocol: TunnelProtocolSchema.default("http"),
});

export const TunnelStopParamsSchema = z.object({
  port: z.number().int().min(1).max(65535),
});

export const TunnelListResultSchema = z.object({
  available: z.boolean(),
  tunnels: z.array(TunnelInfoSchema),
});
export type TunnelListResult = z.infer<typeof TunnelListResultSchema>;
