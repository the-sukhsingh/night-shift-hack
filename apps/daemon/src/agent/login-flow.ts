import type { EventPayload, PtyInfo } from "@nightshift/protocol";
import type { PtyManager } from "../pty-manager.js";
import { DaemonServiceError } from "../fs-service.js";
import type { AgentAdapter } from "./types.js";

const POLL_MS = 2000;
/** A sign-in nobody finishes should not keep a process alive forever. */
const MAX_MS = 15 * 60 * 1000;

/**
 * Signs an agent in by running its own program in a terminal on the daemon's machine, which the web
 * page shows. This is for machines, such as VMs, where nobody has signed in yet and no browser can
 * be opened on that machine: the agent prints a link and the user opens it in their own browser.
 *
 * The sign-in ends when the program exits with code 0, or, for programs that keep running after
 * they sign in (Gemini CLI), when the daemon sees the account appear.
 */
export async function startAgentLogin(
  adapter: AgentAdapter,
  methodId: string,
  pty: PtyManager,
  emit: (event: EventPayload<"agent.login.finished">) => void,
): Promise<PtyInfo> {
  if (!adapter.loginSpec) {
    throw new DaemonServiceError("AGENT_UNSUPPORTED", `${adapter.displayName} cannot be signed in from here.`);
  }
  const spec = adapter.loginSpec(methodId);
  const signedInBefore = adapter.readAccount ? (await adapter.readAccount()) !== null : null;

  let finished = false;
  let poll: ReturnType<typeof setInterval> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let ptyId = "";

  const finish = async (ok: boolean, exitCode: number) => {
    if (finished) return;
    finished = true;
    clearInterval(poll);
    clearTimeout(limit);
    if (ok) await adapter.afterLogin?.().catch(() => {});
    emit({ adapterId: adapter.id, ptyId, ok, exitCode });
  };

  const info = pty.spawnProcess({
    command: spec.command,
    args: spec.args,
    env: spec.env,
    title: spec.title,
    onExit: (code) => void finish(code === 0, code),
  });
  ptyId = info.ptyId;

  // Programs that stay open after signing in never exit, so watch for the account instead. When
  // someone is already signed in the account is always there, so only the exit code counts.
  if (signedInBefore === false && adapter.readAccount) {
    poll = setInterval(() => {
      void adapter.readAccount?.().then((account) => {
        if (account === null || finished) return;
        void finish(true, 0);
        pty.kill(ptyId);
      });
    }, POLL_MS);
  }
  limit = setTimeout(() => {
    void finish(false, -1);
    pty.kill(ptyId);
  }, MAX_MS);

  return info;
}
