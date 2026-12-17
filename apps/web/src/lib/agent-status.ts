import type { AgentAdapterInfo, AgentAuthStatus } from "@nightshift/protocol";

export type AgentTone = "ok" | "warn" | "off";

/**
 * Whether an agent can be used right now, in one place so the picker and the Manage dialog agree.
 * "Installed" is not enough: an agent that has no sign-in and no key will fail on its first message.
 */
export function summarizeAgent(
  a: AgentAdapterInfo,
  auth: AgentAuthStatus | undefined,
): { label: string; tone: AgentTone; ready: boolean } {
  const hasKey = !!auth && auth.apiKey.source !== "none";
  if (a.available && auth?.login?.signedIn === false && !hasKey) {
    return { label: "Sign-in needed", tone: "warn", ready: false };
  }
  if (a.available) return { label: "Ready", tone: "ok", ready: true };
  if (auth?.apiKey.required && !hasKey) return { label: "Needs an API key", tone: "warn", ready: false };
  return { label: "Not installed", tone: "off", ready: false };
}
