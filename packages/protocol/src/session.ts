import { z } from "zod";

export const WorkspaceInfoSchema = z.object({
  rootPath: z.string(),
  name: z.string(),
  os: z.string(),
  hostname: z.string(),
  allowWorkspaceSwitch: z.boolean(),
});
export type WorkspaceInfo = z.infer<typeof WorkspaceInfoSchema>;

export const SessionInfoResultSchema = z.object({
  daemonVersion: z.string(),
  workspace: WorkspaceInfoSchema,
  availableTools: z.object({
    git: z.boolean(),
    ripgrep: z.boolean(),
    opencode: z.boolean(),
  }),
  reconnectToken: z.string(),
  reconnectExpiresAt: z.number(),
});
export type SessionInfoResult = z.infer<typeof SessionInfoResultSchema>;

export const WorkspaceListParamsSchema = z.object({
  basePath: z.string().optional(),
});

export const WorkspaceDirectoryEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  isGitRepo: z.boolean(),
});

export const WorkspaceListResultSchema = z.object({
  currentRoot: z.string(),
  allowedRoots: z.array(z.string()),
  entries: z.array(WorkspaceDirectoryEntrySchema),
});

export const WorkspaceSwitchParamsSchema = z.object({
  path: z.string().min(1),
});

export const ReconnectTokenRotateResultSchema = z.object({
  reconnectToken: z.string(),
  reconnectExpiresAt: z.number(),
});
