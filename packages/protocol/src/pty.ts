import { z } from "zod";

export const PtySpawnParamsSchema = z.object({
  cols: z.number().int().positive().default(80),
  rows: z.number().int().positive().default(24),
  cwd: z.string().optional(),
  shell: z.string().optional(),
  title: z.string().optional(),
});

export const PtyInfoSchema = z.object({
  ptyId: z.string(),
  title: z.string(),
  shell: z.string(),
  cwd: z.string(),
  cols: z.number().int().positive(),
  rows: z.number().int().positive(),
  createdAt: z.number(),
});
export type PtyInfo = z.infer<typeof PtyInfoSchema>;

export const PtyResizeParamsSchema = z.object({
  ptyId: z.string(),
  cols: z.number().int().positive(),
  rows: z.number().int().positive(),
});

export const PtyWriteParamsSchema = z.object({
  ptyId: z.string(),
  data: z.string(), // UTF-8 terminal input
});

export const PtyKillParamsSchema = z.object({
  ptyId: z.string(),
});

export const PtyDataEventSchema = z.object({
  ptyId: z.string(),
  data: z.string(),
});

export const PtyExitEventSchema = z.object({
  ptyId: z.string(),
  exitCode: z.number().int(),
  signal: z.number().int().optional(),
});
