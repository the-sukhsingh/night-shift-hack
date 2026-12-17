import { z } from "zod";

export const FileEntryTypeSchema = z.enum(["file", "dir", "symlink"]);
export type FileEntryType = z.infer<typeof FileEntryTypeSchema>;

export const FileEntrySchema = z.object({
  name: z.string(),
  path: z.string(), // workspace-relative POSIX path
  type: FileEntryTypeSchema,
  size: z.number().nonnegative(),
  mtimeMs: z.number(),
});
export type FileEntry = z.infer<typeof FileEntrySchema>;

export const FsListDirParamsSchema = z.object({
  path: z.string().default(""),
  includeHidden: z.boolean().default(true),
});
export const FsListDirResultSchema = z.object({
  path: z.string(),
  entries: z.array(FileEntrySchema),
});

export const FsStatParamsSchema = z.object({
  path: z.string(),
});
export const FsStatResultSchema = FileEntrySchema.extend({
  isBinary: z.boolean().optional(),
});

export const FsReadFileParamsSchema = z.object({
  path: z.string(),
  encoding: z.enum(["utf8", "base64"]).default("utf8"),
  maxBytes: z.number().int().positive().optional(),
});
export const FsReadFileResultSchema = z.object({
  path: z.string(),
  content: z.string(),
  encoding: z.enum(["utf8", "base64"]),
  size: z.number(),
  mtimeMs: z.number(),
  isBinary: z.boolean(),
  truncated: z.boolean().default(false),
});

export const FsWriteFileParamsSchema = z.object({
  path: z.string(),
  content: z.string(),
  encoding: z.enum(["utf8", "base64"]).default("utf8"),
  expectedMtimeMs: z.number().optional(),
});
export const FsWriteFileResultSchema = z.object({
  path: z.string(),
  size: z.number(),
  mtimeMs: z.number(),
});

export const FsCreateParamsSchema = z.object({
  path: z.string(),
  type: z.enum(["file", "dir"]),
  content: z.string().optional(),
});

export const FsRenameParamsSchema = z.object({
  fromPath: z.string(),
  toPath: z.string(),
});

export const FsDeleteParamsSchema = z.object({
  path: z.string(),
  recursive: z.boolean().default(false),
});

export const FsSearchFilesParamsSchema = z.object({
  query: z.string().default(""),
  limit: z.number().int().positive().max(1000).default(200),
});
export const FsSearchFilesResultSchema = z.object({
  files: z.array(z.string()),
  truncated: z.boolean(),
});

export const FsGrepParamsSchema = z.object({
  query: z.string().min(1),
  caseSensitive: z.boolean().default(false),
  regex: z.boolean().default(false),
  includeGlob: z.string().optional(),
  maxResults: z.number().int().positive().max(1000).default(200),
});

export const FsGrepMatchSchema = z.object({
  path: z.string(),
  line: z.number().int().positive(),
  column: z.number().int().positive(),
  lineText: z.string(),
});
export type FsGrepMatch = z.infer<typeof FsGrepMatchSchema>;

export const FsGrepResultSchema = z.object({
  matches: z.array(FsGrepMatchSchema),
  truncated: z.boolean(),
});

export const FsWatchEventSchema = z.object({
  kind: z.enum(["add", "change", "unlink", "addDir", "unlinkDir"]),
  path: z.string(),
});
export type FsWatchEvent = z.infer<typeof FsWatchEventSchema>;

export const FsWatchEventsPayloadSchema = z.object({
  events: z.array(FsWatchEventSchema),
});
