import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  RpcMethodSchemas,
  type EventPayload,
  type EventTopic,
  type PushSubscriptionJson,
  type PushVapid,
  type RpcMethod,
  type WorkspaceInfo,
} from "@nightshift/protocol";
import type { AgentHost } from "./agent/host.js";
import { startAgentLogin } from "./agent/login-flow.js";
import { DaemonServiceError, type FsService } from "./fs-service.js";
import type { GitService } from "./git-service.js";
import type { PtyManager } from "./pty-manager.js";
import type { PushService } from "./push-service.js";
import type { TunnelManager } from "./tunnel-manager.js";
import type { NightShiftOrchestrator } from "./nightshift/omega-orchestrator.js";
import type { ReportChannel, TriggerType, WorkflowDAG } from "@nightshift/workflow-engine";

export interface ReconnectTokenProvider {
  getOrIssue(): { token: string; expiresAt: number };
  rotate(): { token: string; expiresAt: number };
}

export interface RpcRouterOptions {
  daemonVersion: string;
  fsService: FsService;
  gitService: GitService;
  ptyManager: PtyManager;
  agentHost: AgentHost;
  pushService: PushService;
  tunnelManager: TunnelManager;
  nightshift: NightShiftOrchestrator;
  reconnectTokens: ReconnectTokenProvider;
  allowWorkspaceSwitch: boolean;
  allowedRoots: string[];
  emitEvent: <T extends EventTopic>(topic: T, payload: EventPayload<T>) => void;
}

/**
 * Validates and dispatches incoming RPC requests across FS, Git, PTY, Agent, and Session services.
 */
export class RpcRouter {
  private readonly allowedRootsReal: string[];

  constructor(private readonly opts: RpcRouterOptions) {
    this.allowedRootsReal = opts.allowedRoots.map((r) => path.resolve(r));
  }

  getWorkspaceInfo(): WorkspaceInfo {
    return {
      rootPath: this.opts.fsService.jail.root,
      name: path.basename(this.opts.fsService.jail.root) || this.opts.fsService.jail.root,
      os: os.platform(),
      hostname: os.hostname(),
      allowWorkspaceSwitch: this.opts.allowWorkspaceSwitch,
    };
  }

  async dispatch(method: string, rawParams: unknown): Promise<unknown> {
    if (!(method in RpcMethodSchemas)) {
      throw new DaemonServiceError("METHOD_NOT_FOUND", `Unknown RPC method: ${method}`);
    }

    const typedMethod = method as RpcMethod;
    const schema = RpcMethodSchemas[typedMethod];
    const params = schema.params.parse(rawParams) as Record<string, unknown>;

    switch (typedMethod) {
      case "session.info": {
        const [hasGit, hasRg, adaptersInfo] = await Promise.all([
          this.opts.gitService.isAvailable(),
          this.opts.fsService.hasRipgrep(),
          this.opts.agentHost.listAdapters(),
        ]);
        const openCodeAvailable = adaptersInfo.adapters.some(
          (a) => a.id === "opencode" && a.available,
        );
        const tok = this.opts.reconnectTokens.getOrIssue();
        return {
          daemonVersion: this.opts.daemonVersion,
          workspace: this.getWorkspaceInfo(),
          availableTools: {
            git: hasGit,
            ripgrep: hasRg,
            opencode: openCodeAvailable,
          },
          reconnectToken: tok.token,
          reconnectExpiresAt: tok.expiresAt,
        };
      }

      case "session.reconnectToken.rotate": {
        const tok = this.opts.reconnectTokens.rotate();
        return {
          reconnectToken: tok.token,
          reconnectExpiresAt: tok.expiresAt,
        };
      }

      case "session.workspaces.list": {
        if (!this.opts.allowWorkspaceSwitch) {
          return {
            currentRoot: this.opts.fsService.jail.root,
            allowedRoots: [this.opts.fsService.jail.root],
            entries: [],
          };
        }
        const basePath =
          typeof params?.basePath === "string" && params.basePath
            ? path.resolve(params.basePath)
            : path.dirname(this.opts.fsService.jail.root);
        this.assertAllowedWorkspacePath(basePath);

        const dirents = await fs.readdir(basePath, { withFileTypes: true }).catch(() => []);
        const entries = [];
        for (const d of dirents) {
          if (!d.isDirectory() || d.name.startsWith(".")) continue;
          const full = path.join(basePath, d.name);
          const isGitRepo = await fs
            .stat(path.join(full, ".git"))
            .then(() => true)
            .catch(() => false);
          entries.push({ name: d.name, path: full, isGitRepo });
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        return {
          currentRoot: this.opts.fsService.jail.root,
          allowedRoots: this.allowedRootsReal,
          entries,
        };
      }

      case "session.workspaces.switch": {
        if (!this.opts.allowWorkspaceSwitch) {
          throw new DaemonServiceError(
            "FORBIDDEN",
            "Workspace switching is disabled; restart daemon with --allow-workspace-switch",
          );
        }
        const nextRoot = await fs.realpath(path.resolve(String(params.path)));
        this.assertAllowedWorkspacePath(nextRoot);
        const st = await fs.stat(nextRoot);
        if (!st.isDirectory()) {
          throw new DaemonServiceError("ENOTDIR", "Target workspace must be a directory");
        }

        this.opts.ptyManager.killAll();
        this.opts.fsService.jail.setRoot(nextRoot);
        this.opts.fsService.startWatcher((events) => {
          this.opts.emitEvent("fs.watchEvents", { events });
        });
        await this.opts.agentHost.switchWorkspace(nextRoot);

        const info = this.getWorkspaceInfo();
        this.opts.emitEvent("session.stateChanged", info);
        return info;
      }

      case "fs.listDir":
        return this.opts.fsService.listDir(params as { path?: string; includeHidden?: boolean });
      case "fs.stat":
        return this.opts.fsService.stat(String(params.path));
      case "fs.readFile":
        return this.opts.fsService.readFile(
          params as { path: string; encoding?: "utf8" | "base64"; maxBytes?: number },
        );
      case "fs.writeFile":
        return this.opts.fsService.writeFile(
          params as {
            path: string;
            content: string;
            encoding?: "utf8" | "base64";
            expectedMtimeMs?: number;
          },
        );
      case "fs.create":
        await this.opts.fsService.create(
          params as { path: string; type: "file" | "dir"; content?: string },
        );
        return { ok: true as const };
      case "fs.rename":
        await this.opts.fsService.rename(params as { fromPath: string; toPath: string });
        return { ok: true as const };
      case "fs.delete":
        await this.opts.fsService.delete(params as { path: string; recursive?: boolean });
        return { ok: true as const };
      case "fs.searchFiles":
        return this.opts.fsService.searchFiles(params as { query?: string; limit?: number });
      case "fs.grep":
        return this.opts.fsService.grep(
          params as {
            query: string;
            caseSensitive?: boolean;
            regex?: boolean;
            includeGlob?: string;
            maxResults?: number;
          },
        );

      case "git.status":
        return this.opts.gitService.status();
      case "git.diff":
        return this.opts.gitService.diff(params as { path: string; staged?: boolean });
      case "git.stage":
        await this.opts.gitService.stage(params.paths as string[]);
        return { ok: true as const };
      case "git.unstage":
        await this.opts.gitService.unstage(params.paths as string[]);
        return { ok: true as const };
      case "git.discard":
        await this.opts.gitService.discard(params.paths as string[]);
        return { ok: true as const };
      case "git.commit":
        return this.opts.gitService.commit(String(params.message));
      case "git.branches":
        return this.opts.gitService.branches();

      case "pty.spawn":
        return this.opts.ptyManager.spawn(
          params as {
            cols?: number;
            rows?: number;
            cwd?: string;
            shell?: string;
            title?: string;
          },
        );
      case "pty.resize":
        this.opts.ptyManager.resize(String(params.ptyId), Number(params.cols), Number(params.rows));
        return { ok: true as const };
      case "pty.write":
        this.opts.ptyManager.write(String(params.ptyId), String(params.data));
        return { ok: true as const };
      case "pty.kill":
        this.opts.ptyManager.kill(String(params.ptyId));
        return { ok: true as const };
      case "pty.list":
        return { ptys: this.opts.ptyManager.list() };

      case "agent.adapters.list":
        return this.opts.agentHost.listAdapters();
      case "agent.auth.status":
        return { agents: await this.opts.agentHost.authStatus() };
      case "agent.auth.setApiKey":
        return this.opts.agentHost.changeApiKey(String(params.adapterId), String(params.apiKey));
      case "agent.auth.clearApiKey":
        return this.opts.agentHost.changeApiKey(String(params.adapterId), null);
      case "agent.auth.loginStart": {
        const adapter = this.opts.agentHost.getAdapterSync(String(params.adapterId));
        return startAgentLogin(adapter, String(params.methodId), this.opts.ptyManager, (ev) =>
          this.opts.emitEvent("agent.login.finished", ev),
        );
      }
      case "agent.auth.logout": {
        const adapter = this.opts.agentHost.getAdapterSync(String(params.adapterId));
        if (!adapter.logout) throw new DaemonServiceError("AGENT_UNSUPPORTED", `${adapter.displayName} has no sign-out.`);
        return adapter.logout();
      }
      case "agent.providers.list": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params?.adapterId === "string" ? params.adapterId : "opencode",
        );
        if (!adapter.listProviders) throw new DaemonServiceError("AGENT_UNSUPPORTED", `${adapter.displayName} has no providers to manage.`);
        return { providers: await adapter.listProviders() };
      }
      case "agent.providers.connectKey": {
        const adapter = await this.opts.agentHost.getReadyAdapter(String(params.adapterId));
        if (!adapter.connectProviderKey) throw new DaemonServiceError("AGENT_UNSUPPORTED", `${adapter.displayName} has no providers to manage.`);
        return adapter.connectProviderKey(String(params.providerId), String(params.apiKey));
      }
      case "agent.providers.oauthStart": {
        const adapter = await this.opts.agentHost.getReadyAdapter(String(params.adapterId));
        if (!adapter.startProviderOAuth) throw new DaemonServiceError("AGENT_UNSUPPORTED", `${adapter.displayName} has no providers to manage.`);
        return adapter.startProviderOAuth(String(params.providerId), Number(params.method));
      }
      case "agent.providers.oauthSubmit": {
        const adapter = await this.opts.agentHost.getReadyAdapter(String(params.adapterId));
        if (!adapter.submitProviderOAuth) throw new DaemonServiceError("AGENT_UNSUPPORTED", `${adapter.displayName} has no providers to manage.`);
        await adapter.submitProviderOAuth(String(params.providerId), Number(params.method), String(params.code));
        return { ok: true as const };
      }
      case "agent.models.list": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params?.adapterId === "string" ? params.adapterId : "opencode",
        );
        return { models: await adapter.listModels() };
      }
      case "agent.sessions.list": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params?.adapterId === "string" ? params.adapterId : "opencode",
        );
        return { sessions: await adapter.listSessions() };
      }
      case "agent.sessions.create": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params?.adapterId === "string" ? params.adapterId : "opencode",
        );
        return adapter.createSession({
          title: typeof params?.title === "string" ? params.title : undefined,
        });
      }
      case "agent.sessions.get": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        return adapter.getSessionHistory(String(params.sessionId));
      }
      case "agent.sessions.delete": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        await adapter.deleteSession(String(params.sessionId));
        return { ok: true as const };
      }
      case "agent.sessions.rename": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        return adapter.renameSession(String(params.sessionId), String(params.title));
      }
      case "agent.sessions.revert": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        return adapter.revertSession(String(params.sessionId), String(params.messageId));
      }
      case "agent.sessions.unrevert": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        return adapter.unrevertSession(String(params.sessionId));
      }
      case "agent.prompt.send": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        await adapter.sendPrompt(params as never);
        return { ok: true as const };
      }
      case "agent.prompt.abort": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        await adapter.abort(String(params.sessionId));
        return { ok: true as const };
      }
      case "agent.permission.respond": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        await adapter.respondPermission(
          params as {
            sessionId: string;
            permissionId: string;
            decision: "once" | "always" | "reject";
          },
        );
        return { ok: true as const };
      }
      case "agent.question.respond": {
        const adapter = await this.opts.agentHost.getReadyAdapter(
          typeof params.adapterId === "string" ? params.adapterId : "opencode",
        );
        await adapter.respondQuestion?.(
          params as { sessionId: string; questionId: string; answers?: Record<string, string[]> },
        );
        return { ok: true as const };
      }
      case "agent.config.setMode": {
        const mode = params.mode as "ask" | "yolo";
        this.opts.agentHost.setModeAll(mode);
        return { mode };
      }
      case "push.subscribe": {
        const { subscription, vapid } = params as {
          subscription: PushSubscriptionJson;
          vapid: PushVapid;
        };
        await this.opts.pushService.subscribe(subscription, vapid);
        return { ok: true as const };
      }
      case "push.unsubscribe":
        await this.opts.pushService.unsubscribe(String(params.endpoint));
        return { ok: true as const };
      case "push.presence":
        this.opts.pushService.setPresence(String(params.endpoint), Boolean(params.focused));
        return { ok: true as const };
      case "push.test":
        await this.opts.pushService.sendTest(String(params.endpoint));
        return { ok: true as const };

      case "tunnel.list":
        return await this.opts.tunnelManager.list();

      case "tunnel.start":
        return await this.opts.tunnelManager.start(
          Number(params.port),
          params.protocol === "https" ? "https" : "http",
        );

      case "tunnel.stop":
        this.opts.tunnelManager.stop(Number(params.port));
        return { ok: true as const };

      case "workflow.clarify":
        return this.opts.nightshift.clarify(
          String(params.prompt),
          (params.triggerType as TriggerType) ?? "adhoc",
        );

      case "workflow.compile":
        return this.opts.nightshift.compile(
          String(params.prompt),
          params.answers as Record<string, string> | undefined,
        );

      case "workflow.start":
        return await this.opts.nightshift.startRun({
          prompt: String(params.prompt),
          triggerType: (params.triggerType as TriggerType) ?? "adhoc",
          dag: params.dag as WorkflowDAG,
          channels: (params.channels as ReportChannel[]) ?? ["github"],
          maxRetries: Number(params.maxRetries ?? 3),
        });

      case "workflow.status":
        return await this.opts.nightshift.getStatus(String(params.runId));

      case "state.readMemory":
        return await this.opts.nightshift.readMemory(
          typeof params.runId === "string" ? params.runId : undefined,
        );

      case "sonarqube.scan":
        return await this.opts.nightshift.runSonarScan(String(params.runId));

      case "report.dispatch":
        return await this.opts.nightshift.dispatchMorningReport(
          String(params.runId),
          (params.channels as ReportChannel[]) ?? ["github"],
        );
    }
  }

  private assertAllowedWorkspacePath(targetPath: string): void {
    const resolved = path.resolve(targetPath);
    const allowed = this.allowedRootsReal.some((root) => {
      const rel = path.relative(root, resolved);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    });
    if (!allowed) {
      throw new DaemonServiceError(
        "EACCES",
        `Workspace path is outside allowed roots: ${targetPath}`,
      );
    }
  }
}
