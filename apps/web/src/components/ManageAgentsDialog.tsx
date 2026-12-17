import type { AgentAdapterInfo, AgentAuthStatus } from "@nightshift/protocol";
import * as React from "react";
import {
  AlertCircle as AlertIcon,
  ArrowRight as ArrowRightIcon,
  Copy as CopyIcon,
  SecurityCheck as ShieldIcon,
  Tick as TickIcon,
} from "@/components/icons/huge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AgentLogo } from "@/components/agent/agent-logo";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getLoginBacklog, subscribePtyData, useBrowcodeStore } from "../stores/browcode-store.js";
import { summarizeAgent as summarize, type AgentTone as Tone } from "../lib/agent-status.js";
import { ProvidersPanel } from "./ProvidersPanel.js";
import { XtermInstance } from "./TerminalPanel.js";

const TONE_DOT: Record<Tone, string> = {
  ok: "bg-success",
  warn: "bg-warning",
  off: "bg-muted-foreground/40",
};

const TONE_PILL: Record<Tone, string> = {
  ok: "bg-success/10 text-success-fg",
  warn: "bg-warning/10 text-warning-fg",
  off: "bg-muted text-muted-foreground",
};

/** Install state, sign-in and API keys for every agent. Opened from the agent picker. */
export function ManageAgentsDialog() {
  const open = useBrowcodeStore((s) => s.manageAgentsOpen);
  const setOpen = useBrowcodeStore((s) => s.setManageAgentsOpen);
  const adapters = useBrowcodeStore((s) => s.adapters);
  const auth = useBrowcodeStore((s) => s.agentAuth);
  const error = useBrowcodeStore((s) => s.agentAuthError);
  const load = useBrowcodeStore((s) => s.loadAgentAuth);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<"models" | "agents">("models");

  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // Open on the first agent that needs attention, so a fresh machine lands where the work is.
  const selected =
    adapters.find((a) => a.id === selectedId) ??
    adapters.find((a) => summarize(a, auth[a.id]).tone === "warn") ??
    adapters[0];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="h-[min(40rem,88dvh)] grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-3xl"
        aria-describedby="manage-agents-desc"
      >
        <DialogHeader className="gap-1 px-5 pt-4 pr-12">
          <DialogTitle className="text-base font-semibold">Models and agents</DialogTitle>
          <DialogDescription id="manage-agents-desc" className="text-pretty">
            {tab === "models"
              ? "Connect the services OpenCode uses for models. Keys and sign-ins are kept by OpenCode on your computer, never in this browser."
              : "Other agents run on the computer that runs the Browcode daemon. Their sign-ins and keys stay on that computer."}
          </DialogDescription>
          <div role="tablist" aria-label="Section" className="mt-2 -mb-px flex gap-1">
            {(
              [
                ["models", "Models"],
                ["agents", "Other agents"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "cursor-pointer rounded-t-md border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
                  tab === id
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </DialogHeader>
        <div className="border-t border-line" />

        {tab === "models" ? (
          <div className="min-h-0 overflow-y-auto overscroll-contain p-5">
            <ProvidersPanel />
          </div>
        ) : (
        <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-[13.5rem_minmax(0,1fr)] sm:grid-rows-1">
          <nav
            aria-label="Agents"
            className="flex gap-1 overflow-x-auto overscroll-contain border-b border-line bg-sunken/60 p-2 sm:flex-col sm:overflow-x-visible sm:overflow-y-auto sm:border-r sm:border-b-0"
          >
            {adapters.map((a) => (
              <AgentTab
                key={a.id}
                adapter={a}
                summary={summarize(a, auth[a.id])}
                selected={a.id === selected?.id}
                onSelect={() => setSelectedId(a.id)}
              />
            ))}
          </nav>

          <div className="min-h-0 overflow-y-auto overscroll-contain p-5">
            {error && (
              <p role="alert" className="mb-4 flex gap-2 rounded-lg bg-warning/10 px-3 py-2.5 text-xs text-warning-fg">
                <AlertIcon className="mt-px size-3.5 shrink-0" />
                {error}
              </p>
            )}
            {selected ? (
              <AgentDetail key={selected.id} adapter={selected} auth={auth[selected.id]} loaded={!!auth[selected.id] || !error} />
            ) : (
              <p className="text-sm text-muted-foreground">Connecting to your computer…</p>
            )}
          </div>
        </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AgentTab({
  adapter: a,
  summary,
  selected,
  onSelect,
}: {
  adapter: AgentAdapterInfo;
  summary: { label: string; tone: Tone };
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "flex h-10 min-w-36 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary sm:min-w-0 sm:w-full",
        selected ? "bg-card shadow-xs ring-1 ring-line" : "hover:bg-muted/70",
      )}
    >
      <AgentLogo id={a.id} className="size-[18px]" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{a.displayName}</span>
      <span
        role="img"
        aria-label={summary.label}
        title={summary.label}
        className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[summary.tone])}
      />
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      {children}
    </section>
  );
}

/** A rounded surface whose rows are inset by 4px, so row radius (8) + inset (4) = surface radius (12). */
function Rows({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-0.5 rounded-xl bg-card p-1 shadow-xs ring-1 ring-line">{children}</div>;
}

function AgentDetail({
  adapter: a,
  auth,
  loaded,
}: {
  adapter: AgentAdapterInfo;
  auth: AgentAuthStatus | undefined;
  loaded: boolean;
}) {
  const save = useBrowcodeStore((s) => s.saveAgentApiKey);
  const remove = useBrowcodeStore((s) => s.removeAgentApiKey);
  const startLogin = useBrowcodeStore((s) => s.startAgentLogin);
  const cancelLogin = useBrowcodeStore((s) => s.cancelAgentLogin);
  const signOut = useBrowcodeStore((s) => s.signOutAgent);
  const loginState = useBrowcodeStore((s) => s.agentLogins[a.id]);
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const inputId = React.useId();

  const key = auth?.apiKey;
  const login = auth?.login;
  const summary = summarize(a, auth);
  const signingIn = loginState?.state === "running";
  const showForm = editing || (key?.supported === true && key.source === "none");

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setValue("");
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-card shadow-xs ring-1 ring-line">
            <AgentLogo id={a.id} className="size-5" />
          </span>
          <h3 className="text-lg font-semibold tracking-tight text-foreground">{a.displayName}</h3>
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", TONE_PILL[summary.tone])}>
            {summary.label}
          </span>
          {a.version && <span className="font-mono text-xs text-muted-foreground tabular-nums">{a.version}</span>}
          {a.termsUrl && (
            <a
              href={a.termsUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="ml-auto text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              Terms
            </a>
          )}
        </div>
        {!a.available && a.reason && <p className="text-sm text-pretty text-muted-foreground">{a.reason}</p>}
      </header>

      {login && (
        <Section title="Account">
          <Rows>
            <div className="flex min-h-10 items-center justify-between gap-3 rounded-lg px-3 py-1.5">
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    login.signedIn === true ? "bg-success" : login.signedIn === false ? "bg-warning" : "bg-muted-foreground/40",
                  )}
                />
                <span className="truncate text-foreground">
                  {login.signedIn === true
                    ? (login.account ?? "Signed in")
                    : login.signedIn === false
                      ? "Not signed in on this computer"
                      : "Sign-in state unknown"}
                </span>
              </span>
              {login.canSignOut && !signingIn && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => signOut(a.id))}>
                  Sign out
                </Button>
              )}
            </div>

            {!signingIn &&
              login.methods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => startLogin(a.id, m.id))}
                  className="group/row flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium text-foreground">
                      {login.signedIn === true ? "Switch to" : "Sign in with"} {m.label}
                    </span>
                    {m.description && <span className="text-xs text-pretty text-muted-foreground">{m.description}</span>}
                  </span>
                  <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/row:translate-x-0.5" />
                </button>
              ))}
          </Rows>

          {loginState && (
            <LoginPanel ptyId={loginState.ptyId} state={loginState.state} onClose={() => void cancelLogin(a.id)} />
          )}
        </Section>
      )}

      {key?.supported && (
        <Section title="API key">
          <Rows>
            {key.source !== "none" && !editing && (
              <div className="flex min-h-10 items-center justify-between gap-3 rounded-lg px-3 py-1.5">
                <span className="flex min-w-0 items-center gap-2.5">
                  <ShieldIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-mono text-sm text-foreground tabular-nums">
                      ••••{key.last4 ?? ""}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {key.source === "stored" ? "Saved on this computer" : `From ${key.envVars.join(" or ")}`}
                      {key.source === "env" && ". A saved key replaces it."}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(true)}>
                    {key.hasStored ? "Replace" : "Add key"}
                  </Button>
                  {key.hasStored && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => remove(a.id))}>
                      Remove
                    </Button>
                  )}
                </span>
              </div>
            )}

            {showForm && (
              <form
                className="flex flex-col gap-2 rounded-lg px-3 py-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (value.trim()) void run(() => save(a.id, value.trim()));
                }}
              >
                <label htmlFor={inputId} className="text-xs text-muted-foreground">
                  {login ? "Or paste an API key instead" : `Paste your ${a.displayName} API key`}
                </label>
                <div className="flex gap-2">
                  <Input
                    id={inputId}
                    type="password"
                    name={`${a.id}-api-key`}
                    autoComplete="new-password"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder={key.envVars[0] ?? "API key"}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="font-mono"
                  />
                  <Button type="submit" variant="default" disabled={busy || value.trim().length < 8}>
                    {busy ? "Saving…" : "Save"}
                  </Button>
                  {editing && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setEditing(false);
                        setValue("");
                        setError(null);
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">Saving restarts {a.displayName}, which reads the key at startup.</p>
              </form>
            )}
          </Rows>
        </Section>
      )}

      {!key?.supported && !login && loaded && (
        <p className="text-sm text-pretty text-muted-foreground">
          {auth?.signInHint ?? `${a.displayName} manages its own sign-in. Set it up in ${a.displayName} itself.`}
        </p>
      )}

      {error && (
        <p role="alert" className="flex gap-2 text-xs text-destructive">
          <AlertIcon className="mt-px size-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

/* eslint-disable-next-line no-control-regex */
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

/** Web links in what the sign-in program printed, newest first. */
function findLinks(output: string): string[] {
  const text = output.replace(ANSI, "").replace(/\r/g, "");
  const found = text.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  const links = found.map((l) => l.replace(/[.,;:)\]]+$/, ""));
  return [...new Set(links.reverse())];
}

/**
 * The agent's own sign-in program, running on the daemon's computer. It prints a link; the user opens
 * it in this browser, signs in, and types any code it gives back into the terminal.
 */
function LoginPanel({
  ptyId,
  state,
  onClose,
}: {
  ptyId: string;
  state: "running" | "done" | "failed";
  onClose: () => void;
}) {
  const [links, setLinks] = React.useState<string[]>(() => findLinks(getLoginBacklog(ptyId)));
  const [copied, setCopied] = React.useState(false);
  const initial = React.useMemo(() => getLoginBacklog(ptyId), [ptyId]);

  React.useEffect(
    () =>
      subscribePtyData(ptyId, () => {
        const next = findLinks(getLoginBacklog(ptyId));
        setLinks((prev) => (prev.length === next.length && prev[0] === next[0] ? prev : next));
      }),
    [ptyId],
  );

  const link = links[0];

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-sunken p-3 ring-1 ring-line">
      {state === "running" ? (
        <ol className="flex flex-col gap-2 text-sm">
          <Step n={1} done={!!link}>
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="text-foreground">Open the sign-in link</span>
              {link ? (
                <>
                  <a
                    href={link}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex h-6.5 items-center rounded-md bg-primary px-2 text-xs font-medium text-white outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                  >
                    Open link
                  </a>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void navigator.clipboard?.writeText(link).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                  >
                    {copied ? <TickIcon /> : <CopyIcon />}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">waiting for the link…</span>
              )}
            </span>
          </Step>
          <Step n={2}>
            <span className="text-foreground">Sign in with your account</span>
          </Step>
          <Step n={3}>
            <span className="text-foreground">If it gives you a code, paste it into the terminal below</span>
          </Step>
        </ol>
      ) : (
        <p
          className={cn("flex items-center gap-2 text-sm", state === "done" ? "text-success-fg" : "text-destructive")}
          aria-live="polite"
        >
          {state === "done" ? <TickIcon className="size-4" /> : <AlertIcon className="size-4" />}
          {state === "done" ? "Signed in. The agent restarted with your account." : "Sign-in did not finish. Try again."}
        </p>
      )}

      <div className="h-48 overflow-hidden rounded-lg ring-1 ring-line">
        <XtermInstance ptyId={ptyId} active backlog={initial} />
      </div>

      <div className="flex justify-end">
        <Button size="sm" variant={state === "running" ? "ghost" : "secondary"} onClick={onClose}>
          {state === "running" ? "Cancel" : "Close"}
        </Button>
      </div>
    </div>
  );
}

function Step({ n, done, children }: { n: number; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums ring-1",
          done ? "bg-primary text-white ring-primary" : "bg-card text-muted-foreground ring-line",
        )}
      >
        {n}
      </span>
      {children}
    </li>
  );
}
