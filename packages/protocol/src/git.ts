import { z } from "zod";

export const GitFileChangeStatusSchema = z.enum([
  "modified",
  "added",
  "deleted",
  "renamed",
  "copied",
  "untracked",
  "conflicted",
]);
export type GitFileChangeStatus = z.infer<typeof GitFileChangeStatusSchema>;

export const GitFileEntrySchema = z.object({
  path: z.string(),
  origPath: z.string().optional(),
  staged: GitFileChangeStatusSchema.optional(),
  unstaged: GitFileChangeStatusSchema.optional(),
});
export type GitFileEntry = z.infer<typeof GitFileEntrySchema>;

export const GitStatusResultSchema = z.object({
  isRepo: z.boolean(),
  branch: z.string().nullable(),
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  files: z.array(GitFileEntrySchema),
});
export type GitStatusResult = z.infer<typeof GitStatusResultSchema>;

export const GitDiffParamsSchema = z.object({
  path: z.string(),
  staged: z.boolean().default(false),
});
export const GitDiffResultSchema = z.object({
  path: z.string(),
  originalContent: z.string(),
  modifiedContent: z.string(),
  patch: z.string(),
});

export const GitPathsParamsSchema = z.object({
  paths: z.array(z.string()).min(1),
});

export const GitCommitParamsSchema = z.object({
  message: z.string().min(1),
});
export const GitCommitResultSchema = z.object({
  commitHash: z.string(),
  summary: z.string(),
});

export const GitBranchesResultSchema = z.object({
  current: z.string().nullable(),
  branches: z.array(z.string()),
});
