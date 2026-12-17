import path from "node:path";
import fs from "node:fs/promises";
import { formatPairingFragment } from "@nightshift/crypto";
import type { EventPayload, EventTopic } from "@nightshift/protocol";
import { AcpAdapter } from "./agent/acp-adapter.js";
import { ACP_AGENT_PRESETS } from "./agent/acp-presets.js";
import { AgentHost } from "./agent/host.js";
import { OpenCodeAdapter } from "./agent/opencode-adapter.js";
import { FsService } from "./fs-service.js";
import { GitService } from "./git-service.js";
import { NightShiftOrchestrator } from "./nightshift/omega-orchestrator.js";
import { PtyManager } from "./pty-manager.js";
import { PushService, vapidSubject } from "./push-service.js";
import { RpcRouter } from "./rpc-router.js";
import { DaemonTransportHost } from "./transport-host.js";
import { TunnelManager } from "./tunnel-manager.js";

export * from "./fs-service.js";
export * from "./git-service.js";
export * from "./pty-manager.js";
export * from "./tunnel-manager.js";
export * from "./agent/types.js";
export * from "./agent/opencode-adapter.js";
export * from "./agent/acp-adapter.js";
export * from "./agent/acp-presets.js";
export * from "./agent/host.js";
export * from "./rpc-router.js";
export * from "./transport-host.js";

export interface StartDaemonOptions {
  workspaceDir: string;
  relayUrl: string;
  webUrl: string;
  allowWorkspaceSwitch?: boolean;
  allowedRoots?: string[];
  sessionTtlMs?: number;
  openCodeBaseUrl?: string;
  enableWebRtc?: boolean;
}

export interface RunningDaemon {
  roomId: string;
  pairingSecret: string;
  pairingToken: string;
  pairingUrl: string;
  workspaceRoot: string;
  close(): Promise<void>;
}

/**
 * Start the Browcode machine daemon for a workspace directory and register it with the Relay.
 */
export async function startDaemon(options: StartDaemonOptions): Promise<RunningDaemon> {
  const workspaceDir = path.resolve(options.workspaceDir);
  const fsService = new FsService(workspaceDir);
  const gitService = new GitService(fsService.jail);
  const agentHost = new AgentHost([
    new OpenCodeAdapter(
      options.openCodeBaseUrl ? { baseUrl: options.openCodeBaseUrl } : {},
    ),
    ...ACP_AGENT_PRESETS.map((preset) => new AcpAdapter(preset)),
  ]);
  await agentHost.init(fsService.jail.root);

  let hostRef: DaemonTransportHost | null = null;
  const pushService = new PushService({
    subject: vapidSubject(options.webUrl),
    workspaceName: () => path.basename(fsService.jail.root) || fsService.jail.root,
  });
  const emitEvent = <T extends EventTopic>(topic: T, payload: EventPayload<T>) => {
    hostRef?.emitEvent(topic, payload);
  };

  const ptyManager = new PtyManager(fsService.jail, {
    onData: (ptyId, data) => emitEvent("pty.data", { ptyId, data }),
    onExit: (ptyId, exitCode, signal) => emitEvent("pty.exit", { ptyId, exitCode, signal }),
  });

  const tunnelManager = new TunnelManager((info) => emitEvent("tunnel.updated", info));
  const nightshift = new NightShiftOrchestrator({
    workspaceRoot: fsService.jail.root,
    agentHost,
    emitEvent,
  });

  agentHost.onEvent((ev) => {
    emitEvent(ev.topic, ev.payload as never);
    pushService.handleAgentEvent(ev);
  });

  const router: RpcRouter = new RpcRouter({
    daemonVersion: "0.1.0",
    fsService,
    gitService,
    ptyManager,
    agentHost,
    pushService,
    tunnelManager,
    nightshift,
    reconnectTokens: {
      getOrIssue: () => {
        if (!hostRef) throw new Error("Daemon transport not initialized");
        return hostRef.getOrIssue();
      },
      rotate: () => {
        if (!hostRef) throw new Error("Daemon transport not initialized");
        return hostRef.rotate();
      },
    },
    allowWorkspaceSwitch: options.allowWorkspaceSwitch ?? false,
    allowedRoots:
      options.allowedRoots && options.allowedRoots.length > 0
        ? options.allowedRoots
        : [path.dirname(fsService.jail.root)],
    emitEvent,
  });

  const host = new DaemonTransportHost(
    {
      relayUrl: options.relayUrl,
      sessionTtlMs: options.sessionTtlMs,
      enableWebRtc: options.enableWebRtc,
    },
    router,
  );
  hostRef = host;

  let gitRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  fsService.startWatcher((events) => {
    emitEvent("fs.watchEvents", { events });
    for (const ev of events) {
      const normalized = ev.path.replace(/\\/g, "/");
      if (
        normalized.startsWith(".nightshift/") &&
        !normalized.endsWith("/.lock") &&
        !normalized.includes(".tmp.") &&
        ev.kind !== "unlink"
      ) {
        const match = /\.nightshift\/runs\/([^/]+)\//.exec(normalized);
        const runId = match?.[1] ?? "global";
        void fs
          .readFile(path.join(fsService.jail.root, normalized), "utf8")
          .then((content) =>
            emitEvent("state.fileChanged", { runId, path: normalized, content }),
          )
          .catch(() => {});
      }
    }
    if (!gitRefreshTimer) {
      gitRefreshTimer = setTimeout(() => {
        gitRefreshTimer = null;
        void gitService.status().then((st) => emitEvent("git.statusChanged", st)).catch(() => {});
      }, 350);
    }
  });

  await host.connect();

  const pairingToken = formatPairingFragment({
    roomId: host.roomId,
    secret: host.pairingSecret,
  });
  const baseWebUrl = options.webUrl.replace(/\/+$/, "");
  const pairingUrl = `${baseWebUrl}/connect#${pairingToken}`;

  return {
    roomId: host.roomId,
    pairingSecret: host.pairingSecret,
    pairingToken,
    pairingUrl,
    workspaceRoot: fsService.jail.root,
    async close() {
      if (gitRefreshTimer) clearTimeout(gitRefreshTimer);
      fsService.stopWatcher();
      ptyManager.killAll();
      tunnelManager.stopAll();
      await agentHost.stopAll();
      await host.close();
    },
  };
}
