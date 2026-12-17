import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCapture } from "./process-utils.js";

/** One way to sign in by running the agent's own program in a terminal. */
export interface AcpLoginMethod {
  id: string;
  label: string;
  description?: string;
  /** Arguments for the agent's program. These replace the ones used for ACP. */
  args: string[];
  env?: Record<string, string>;
}

/** Sign-in done by the agent's own program, on the machine that runs Browcode's daemon. */
export interface AcpLogin {
  methods: AcpLoginMethod[];
  /** Who is signed in, or null when nobody is. Receives the resolved path of the agent's program. */
  account?: (command: string) => Promise<string | null>;
  /** Arguments that sign out. Absent when the agent has no sign-out command. */
  logoutArgs?: string[];
}
/**
 * Agents Browcode runs over the Agent Client Protocol (ACP).
 *
 * Browcode only starts the official program the user installed and talks to it over
 * stdin/stdout. Each program signs in on its own; Browcode never reads, stores or
 * forwards a login token. Claude and Codex run with an API key from the user's
 * environment only, because their vendors do not allow third-party apps to use
 * consumer subscription logins.
 */
export interface AcpAgentPreset {
  id: string;
  displayName: string;
  /** Executable name looked up on PATH. */
  command: string;
  args: string[];
  /** Environment variable that overrides the executable path. */
  binEnv: string;
  /** API key variables, in order of preference. The first one set is used. */
  apiKeyEnv?: string[];
  /** When true the agent is unavailable unless one of `apiKeyEnv` is set. */
  requireApiKey?: boolean;
  /** Extra environment for the agent process. */
  env?: Record<string, string>;
  /** Shown when the executable is missing. */
  installHint: string;
  /** Shown when the agent asks for a sign-in Browcode cannot do for it. */
  signInHint: string;
  termsUrl: string;
  /** Sign-in through a terminal, for machines (such as VMs) where nobody has signed in yet. */
  login?: AcpLogin;
}

export const ACP_AGENT_PRESETS: AcpAgentPreset[] = [
  {
    id: "kiro",
    displayName: "Kiro",
    command: "kiro-cli",
    args: ["acp"],
    binEnv: "BROWCODE_KIRO_BIN",
    installHint: "Install Kiro CLI (https://kiro.dev/cli) or set BROWCODE_KIRO_BIN.",
    signInHint: "Sign in by running `kiro-cli login` in a terminal, then try again.",
    termsUrl: "https://kiro.dev/license/",
    login: {
      methods: [
        {
          id: "builder-id",
          label: "Builder ID (free)",
          description: "Shows a link and a code to open in your own browser.",
          args: ["login", "--license", "free", "--use-device-flow"],
        },
        {
          id: "google",
          label: "Google",
          description: "Sign in with a Google account.",
          args: ["login", "--social", "google", "--use-device-flow"],
        },
        {
          id: "github",
          label: "GitHub",
          description: "Sign in with a GitHub account.",
          args: ["login", "--social", "github", "--use-device-flow"],
        },
      ],
      account: async (command) => {
        const res = await runCapture(command, ["whoami", "-f", "json"]);
        if (res.code !== 0) return null;
        try {
          const info = JSON.parse(res.stdout) as { provider?: string; accountType?: string; email?: string };
          return [info.provider ?? info.accountType, info.email].filter(Boolean).join(" · ") || "Signed in";
        } catch {
          return null;
        }
      },
      logoutArgs: ["logout"],
    },
  },
  {
    id: "gemini",
    displayName: "Gemini CLI",
    command: "gemini",
    args: ["--acp"],
    binEnv: "BROWCODE_GEMINI_BIN",
    apiKeyEnv: ["GEMINI_API_KEY"],
    installHint: "Install Gemini CLI (npm install -g @google/gemini-cli) or set BROWCODE_GEMINI_BIN.",
    signInHint: "Run `gemini` in a terminal once to sign in, or set GEMINI_API_KEY, then try again.",
    termsUrl: "https://geminicli.com/docs/resources/tos-privacy/",
    login: {
      methods: [
        {
          id: "google",
          label: "Google account",
          description:
            "Opens Gemini CLI in a terminal. Choose \"Login with Google\", open the link in your own browser, and paste the code it gives you.",
          args: [],
          // Prints a link and asks for the code, instead of opening a browser on the machine the daemon runs on.
          env: { NO_BROWSER: "true" },
        },
      ],
      account: async () => {
        const dir = path.join(os.homedir(), ".gemini");
        if (!existsSync(path.join(dir, "oauth_creds.json"))) return null;
        try {
          const raw = JSON.parse(readFileSync(path.join(dir, "google_accounts.json"), "utf8")) as { active?: string };
          return raw.active ? `Google · ${raw.active}` : "Google account";
        } catch {
          return "Google account";
        }
      },
    },
  },
  {
    id: "claude",
    displayName: "Claude",
    command: "claude-agent-acp",
    args: [],
    binEnv: "BROWCODE_CLAUDE_BIN",
    apiKeyEnv: ["ANTHROPIC_API_KEY"],
    requireApiKey: true,
    installHint:
      "Install the Claude ACP adapter (npm install -g @agentclientprotocol/claude-agent-acp) or set BROWCODE_CLAUDE_BIN.",
    signInHint: "Set ANTHROPIC_API_KEY in the environment that starts Browcode, then restart it.",
    termsUrl: "https://www.anthropic.com/legal/commercial-terms",
  },
  {
    id: "codex",
    displayName: "Codex",
    command: "codex-acp",
    args: [],
    binEnv: "BROWCODE_CODEX_BIN",
    apiKeyEnv: ["CODEX_API_KEY", "OPENAI_API_KEY"],
    requireApiKey: true,
    // Hides the ChatGPT browser login so the adapter offers the API key method only.
    env: { NO_BROWSER: "1" },
    installHint:
      "Install the Codex ACP adapter (npm install -g @agentclientprotocol/codex-acp) or set BROWCODE_CODEX_BIN.",
    signInHint: "Set CODEX_API_KEY or OPENAI_API_KEY in the environment that starts Browcode, then restart it.",
    termsUrl: "https://openai.com/policies/",
  },
];
