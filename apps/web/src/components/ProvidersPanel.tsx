import type { AgentProviderInfo } from "@nightshift/protocol";
import * as React from "react";
import {
  AlertCircle as AlertIcon,
  ArrowDown as ChevronIcon,
  Copy as CopyIcon,
  Loading as SpinnerIcon,
  Search as SearchIcon,
  Tick as TickIcon,
} from "@/components/icons/huge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useBrowcodeStore } from "../stores/browcode-store.js";

/** Providers most people want, in the order they are listed. */
const POPULAR = [
  "opencode",
  "anthropic",
  "openai",
  "google",
  "github-copilot",
  "openrouter",
  "xai",
  "amazon-bedrock",
  "google-vertex",
  "mistral",
  "groq",
  "deepseek",
];

/** Short, factual notes for providers whose terms limit how you can sign in from a tool like this. */
const NOTES: Record<string, string> = {
  anthropic: "Use an API key. Anthropic does not allow Claude subscription logins in third-party tools.",
  google: "Use an API key from Google AI Studio. Google does not allow Gemini CLI sign-ins in third-party tools.",
  openai: "Sign in with your ChatGPT plan using the device code, or paste an API key.",
};

const INITIAL_LIMIT = 40;

/** Everything OpenCode can talk to: connect a provider here and its models show up in the model picker. */
export function ProvidersPanel() {
  const providers = useBrowcodeStore((s) => s.providers);
  const error = useBrowcodeStore((s) => s.providersError);
  const load = useBrowcodeStore((s) => s.loadProviders);
  const [query, setQuery] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [showAll, setShowAll] = React.useState(false);

  React.useEffect(() => {
    void load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const matches = (p: AgentProviderInfo) => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);

  const connected = providers.filter((p) => p.connected && matches(p));
  const popular = POPULAR.map((id) => providers.find((p) => p.id === id)).filter(
    (p): p is AgentProviderInfo => !!p && !p.connected && matches(p),
  );
  const rest = providers
    .filter((p) => !p.connected && !POPULAR.includes(p.id) && matches(p))
    .sort((a, b) => a.name.localeCompare(b.name));
  const visibleRest = q || showAll ? rest : rest.slice(0, 0);

  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={providers.length ? `Search ${providers.length} providers` : "Search providers"}
            aria-label="Search providers"
            className="pl-9"
          />
        </div>
        <p className="text-xs text-pretty text-muted-foreground">
          Connect your own accounts and keys. Each provider's terms apply to you, and Browcode cannot stop a provider
          from limiting an account.
        </p>
      </div>

      {error && (
        <p role="alert" className="flex gap-2 rounded-lg bg-warning/10 px-3 py-2.5 text-xs text-warning-fg">
          <AlertIcon className="mt-px size-3.5 shrink-0" />
          {error}
        </p>
      )}

      {!error && providers.length === 0 && <p className="text-sm text-muted-foreground">Loading providers…</p>}

      <Group title="Connected" providers={connected} openId={openId} onToggle={toggle} />
      <Group title="Popular" providers={popular} openId={openId} onToggle={toggle} />
      {visibleRest.length > 0 && <Group title="All providers" providers={visibleRest} openId={openId} onToggle={toggle} />}
      {!q && !showAll && rest.length > 0 && (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setShowAll(true)}>
          Show all {rest.length} other providers
        </Button>
      )}
      {q && connected.length + popular.length + rest.length === 0 && (
        <p className="text-sm text-muted-foreground">No provider matches "{query}".</p>
      )}
    </div>
  );
}

function Group({
  title,
  providers,
  openId,
  onToggle,
}: {
  title: string;
  providers: AgentProviderInfo[];
  openId: string | null;
  onToggle: (id: string) => void;
}) {
  if (providers.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      <ul className="flex flex-col gap-0.5 rounded-xl bg-card p-1 shadow-xs ring-1 ring-line">
        {providers.map((p) => (
          <li key={p.id}>
            <ProviderRow provider={p} open={openId === p.id} onToggle={() => onToggle(p.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProviderRow({
  provider: p,
  open,
  onToggle,
}: {
  provider: AgentProviderInfo;
  open: boolean;
  onToggle: () => void;
}) {
  const panelId = React.useId();
  return (
    <div className={cn("rounded-lg transition-colors", open && "bg-muted/50")}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-xs font-semibold text-foreground"
        >
          {p.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium text-foreground">{p.name}</span>
          <span className="truncate text-xs text-muted-foreground tabular-nums">
            {p.modelCount} model{p.modelCount === 1 ? "" : "s"}
            {p.connected && (p.source === "env" ? `, from ${p.env.find(Boolean) ?? "environment"}` : ", saved")}
          </span>
        </span>
        {p.connected ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success-fg">
            <TickIcon className="size-3" /> Connected
          </span>
        ) : (
          <span className="shrink-0 text-xs font-medium text-muted-foreground">Connect</span>
        )}
        <ChevronIcon
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-150", open && "rotate-180")}
        />
      </button>
      {open && (
        <div id={panelId} className="px-3 pb-3">
          <ConnectPanel provider={p} />
        </div>
      )}
    </div>
  );
}

type Flow =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "auto"; url: string; instructions: string }
  | { kind: "code"; url: string; instructions: string; method: number }
  | { kind: "done" }
  | { kind: "error"; message: string };

/** The code in "Enter code: ABCD-1234", so it can be shown large and copied. */
function extractCode(instructions: string): string | null {
  const m = instructions.match(/code:\s*([A-Z0-9][A-Z0-9-]{3,})/i);
  return m?.[1] ?? null;
}

function ConnectPanel({ provider: p }: { provider: AgentProviderInfo }) {
  const connectKey = useBrowcodeStore((s) => s.connectProviderKey);
  const startOAuth = useBrowcodeStore((s) => s.startProviderOAuth);
  const submitOAuth = useBrowcodeStore((s) => s.submitProviderOAuth);
  const result = useBrowcodeStore((s) => s.providerResult);
  const [flow, setFlow] = React.useState<Flow>({ kind: "idle" });
  const [startedAt, setStartedAt] = React.useState(0);
  const [apiKey, setApiKey] = React.useState("");
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const keyId = React.useId();

  const oauth = p.methods.filter((m) => m.type === "oauth");
  const hasKey = p.methods.length === 0 || p.methods.some((m) => m.type === "api");
  const note = NOTES[p.id];

  // The daemon reports when a sign-in that waits for the browser has finished.
  React.useEffect(() => {
    if (!result || result.providerId !== p.id || result.at < startedAt) return;
    setFlow(result.ok ? { kind: "done" } : { kind: "error", message: result.error ?? "The sign-in did not finish." });
  }, [result, p.id, startedAt]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const begin = (method: number) =>
    run(async () => {
      setStartedAt(Date.now());
      setFlow({ kind: "starting" });
      try {
        const res = await startOAuth(p.id, method);
        setFlow(
          res.mode === "auto"
            ? { kind: "auto", url: res.url, instructions: res.instructions }
            : { kind: "code", url: res.url, instructions: res.instructions, method },
        );
      } catch (err) {
        setFlow({ kind: "idle" });
        throw err;
      }
    });

  const shownCode = flow.kind === "auto" || flow.kind === "code" ? extractCode(flow.instructions) : null;

  return (
    <div className="flex flex-col gap-3">
      {note && <p className="text-xs text-pretty text-muted-foreground">{note}</p>}

      {flow.kind === "done" ? (
        <p className="flex items-center gap-2 text-sm text-success-fg" aria-live="polite">
          <TickIcon className="size-4" /> Connected. Its models are in the model picker.
        </p>
      ) : flow.kind === "auto" || flow.kind === "code" ? (
        <div className="flex flex-col gap-2.5 rounded-lg bg-sunken p-3 ring-1 ring-line">
          <ol className="flex flex-col gap-2 text-sm">
            <li className="flex flex-wrap items-center gap-2">
              <span className="text-foreground">Open the sign-in page</span>
              <a
                href={flow.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-6.5 items-center rounded-md bg-primary px-2 text-xs font-medium text-white outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
              >
                Open link
              </a>
            </li>
            {shownCode ? (
              <li className="flex flex-wrap items-center gap-2">
                <span className="text-foreground">Enter this code</span>
                <code className="rounded-md bg-card px-2 py-1 font-mono text-sm font-semibold tracking-wider tabular-nums ring-1 ring-line">
                  {shownCode}
                </code>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void navigator.clipboard?.writeText(shownCode).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    });
                  }}
                >
                  {copied ? <TickIcon /> : <CopyIcon />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </li>
            ) : (
              <li className="text-foreground">{flow.instructions}</li>
            )}
          </ol>
          {flow.kind === "auto" ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
              <SpinnerIcon className="size-3.5 animate-spin" /> Waiting for you to finish…
            </p>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) void run(() => submitOAuth(p.id, flow.method, code.trim()).then(() => setFlow({ kind: "done" })));
              }}
            >
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Paste the code"
                aria-label="Authorization code"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
              />
              <Button type="submit" variant="default" disabled={busy || !code.trim()}>
                Submit
              </Button>
            </form>
          )}
          <div>
            <Button size="sm" variant="ghost" onClick={() => setFlow({ kind: "idle" })}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          {oauth.length > 0 && (
            <div className="flex flex-col gap-1">
              {oauth.map((m) => {
                const device = /headless|device/i.test(m.label);
                return (
                  <button
                    key={m.index}
                    type="button"
                    disabled={busy || flow.kind === "starting"}
                    onClick={() => void begin(m.index)}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-card px-3 py-2 text-left text-sm shadow-xs ring-1 ring-line outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="font-medium text-foreground">{m.label}</span>
                      <span className="text-xs text-muted-foreground">
                        {device
                          ? "Works from any browser. Recommended on a remote computer."
                          : /browser/i.test(m.label)
                            ? "Opens a page that needs a browser on the daemon's computer."
                            : "Sign in with your account."}
                      </span>
                    </span>
                    {device && (
                      <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        Recommended
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {hasKey && (
            <form
              className="flex flex-col gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (apiKey.trim()) {
                  void run(async () => {
                    await connectKey(p.id, apiKey.trim());
                    setApiKey("");
                    setFlow({ kind: "done" });
                  });
                }
              }}
            >
              <label htmlFor={keyId} className="text-xs text-muted-foreground">
                {oauth.length > 0 ? "Or paste an API key" : p.connected ? "Replace the API key" : "Paste an API key"}
              </label>
              <div className="flex gap-2">
                <Input
                  id={keyId}
                  type="password"
                  name={`${p.id}-api-key`}
                  autoComplete="new-password"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder={p.env[0] ?? "API key"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="font-mono"
                />
                <Button type="submit" variant="default" disabled={busy || apiKey.trim().length < 8}>
                  {busy ? "Saving…" : "Save"}
                </Button>
              </div>
            </form>
          )}
          {p.connected && (
            <p className="text-xs text-muted-foreground">
              To disconnect, run <code className="font-mono">opencode auth logout</code> on the daemon's computer.
            </p>
          )}
        </>
      )}

      {(error || flow.kind === "error") && (
        <p role="alert" className="flex gap-2 text-xs text-destructive">
          <AlertIcon className="mt-px size-3.5 shrink-0" />
          {error ?? (flow.kind === "error" ? flow.message : "")}
        </p>
      )}
    </div>
  );
}
