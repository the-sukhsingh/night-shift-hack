import { z } from "zod";

/** A browser's Web Push subscription, as returned by `PushSubscription.toJSON()`. */
export const PushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
});
export type PushSubscriptionJson = z.infer<typeof PushSubscriptionSchema>;

export const PushVapidSchema = z.object({
  /** Raw uncompressed P-256 public key, base64url. The browser subscribed with this key. */
  publicKey: z.string().min(80).max(100),
  /** P-256 private scalar, base64url. Only ever sent over the encrypted channel. */
  privateKey: z.string().min(40).max(50),
});
export type PushVapid = z.infer<typeof PushVapidSchema>;

/**
 * The browser owns one VAPID key pair and hands it to every daemon it pairs with, so one
 * subscription works with all of them.
 */
export const PushSubscribeParamsSchema = z.object({
  subscription: PushSubscriptionSchema,
  vapid: PushVapidSchema,
});

export const PushEndpointParamsSchema = z.object({ endpoint: z.string().url().max(2048) });

/** Sent by the browser while its tab is in view, so the daemon skips pushes the user would see anyway. */
export const PushPresenceParamsSchema = z.object({
  endpoint: z.string().url().max(2048),
  focused: z.boolean(),
});

/** The JSON a push carries to the service worker. It never holds code or message text. */
export const PushPayloadSchema = z.object({
  kind: z.enum(["input", "done", "error", "test"]),
  title: z.string(),
  body: z.string(),
  adapterId: z.string().optional(),
  sessionId: z.string().optional(),
});
export type PushPayload = z.infer<typeof PushPayloadSchema>;
