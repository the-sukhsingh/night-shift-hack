import type { AgentMessage, AgentMessagePart } from "@nightshift/protocol";
import * as React from "react";
import { AgentComposer } from "@/components/agent/agent-composer";
import { ChatMessage } from "@/components/AgentChatPanel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { markPromptSent } from "@/lib/prompt-enter";

/* ================================================================== */
/* Scenarios: what the fake agent says                                  */
/* ================================================================== */

type Segment =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | { kind: "tool"; name: string; title: string; input: Record<string, unknown>; output: string; ms: number };

const MARKDOWN = `## What changed

I moved the sign-in work into \`src/lib/agent-status.ts\` so the picker and the dialog agree. The old check only asked whether the program was **installed**; now it also asks whether anyone has *signed in*.

### Steps I took

1. Added \`summarizeAgent\` and used it in both places.
2. Loaded sign-in state together with the agent list, so nothing flips after first paint.
3. Updated the picker to show agents that are not ready under **Needs setup**.

- Nothing is stored in the browser.
- Keys stay on the computer that runs the daemon.
- A saved key wins over an environment variable.

\`\`\`ts
export function summarizeAgent(a: AgentAdapterInfo, auth?: AgentAuthStatus) {
  const hasKey = !!auth && auth.apiKey.source !== "none";
  if (a.available && auth?.login?.signedIn === false && !hasKey) {
    return { label: "Sign-in needed", tone: "warn", ready: false };
  }
  return { label: "Ready", tone: "ok", ready: true };
}
\`\`\`

| Agent | Installed | Signed in | Shown as |
| --- | --- | --- | --- |
| Kiro | yes | yes | Ready |
| Gemini CLI | yes | no | Sign-in needed |
| Claude | no | n/a | Needs an API key |

See [the Gemini CLI terms](https://geminicli.com/docs/resources/tos-privacy/) for what is allowed.
`;

const SHORT = "Sure. The fix is a one-line change in `src/main.ts:42`: pass the options object instead of spreading it.";

const LONG = Array.from(
  { length: 6 },
  (_, i) =>
    `Paragraph ${i + 1}. Streaming should feel like steady, readable writing: words arrive in order, at a pace the eye can follow, and nothing already on screen jumps or flickers while new text is added below it. When the reply ends, the last words settle without a flash.`,
).join("\n\n");

const SCENARIOS: Record<string, { label: string; segments: Segment[] }> = {
  short: { label: "Short answer", segments: [{ kind: "text", text: SHORT }] },
  markdown: { label: "Markdown mix", segments: [{ kind: "text", text: MARKDOWN }] },
  long: { label: "Long answer", segments: [{ kind: "text", text: LONG }] },
  tools: {
    label: "Thinking, tools, then text",
    segments: [
      { kind: "reasoning", text: "**Checking the diff**\nI should look at how the picker decides an agent is ready before changing it." },
      {
        kind: "tool",
        name: "read",
        title: "Read agent-menu.tsx",
        input: { filePath: "src/components/agent/agent-menu.tsx" },
        output: "export function AgentMenuBody(…)",
        ms: 900,
      },
      {
        kind: "tool",
        name: "bash",
        title: "Run typecheck",
        input: { command: "pnpm exec tsc --noEmit" },
        output: "",
        ms: 1400,
      },
      { kind: "text", text: MARKDOWN.split("\n\n").slice(0, 4).join("\n\n") },
    ],
  },
};

type Burst = "smooth" | "typical" | "bursty";
const BURSTS: Record<Burst, { label: string; min: number; max: number }> = {
  smooth: { label: "Smooth", min: 1, max: 4 },
  typical: { label: "Typical", min: 6, max: 28 },
  bursty: { label: "Bursty", min: 40, max: 220 },
};

/* ================================================================== */
/* The page                                                             */
/* ================================================================== */

const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const SESSION = "train";

/**
 * A playground for the chat's motion: it sends fake prompts and streams fake replies through the
 * real composer and the real message renderer, with no agent or daemon needed.
 */
export function TrainPage() {
  const [messages, setMessages] = React.useState<AgentMessage[]>([]);
  const [running, setRunning] = React.useState(false);
  const [scenario, setScenario] = React.useState<keyof typeof SCENARIOS>("markdown");
  const [burst, setBurst] = React.useState<Burst>("typical");
  const [cps, setCps] = React.useState(240);
  const [firstDelay, setFirstDelay] = React.useState(500);
  const [instant, setInstant] = React.useState(false);
  const lastPrompt = React.useRef("Why does Gemini CLI show as Ready in the picker when I have not signed in?");
  const cancelled = React.useRef(false);
  const run = React.useRef(0);
  const scroller = React.useRef<HTMLDivElement>(null);
  const settings = React.useRef({ scenario, burst, cps, firstDelay, instant });
  settings.current = { scenario, burst, cps, firstDelay, instant };

  // Keep the newest text in view while it streams, unless the user scrolled up.
  const stick = React.useRef(true);
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  const patchAssistant = (id: string, fn: (parts: AgentMessagePart[]) => AgentMessagePart[]) =>
    setMessages((all) => all.map((m) => (m.id === id ? { ...m, parts: fn(m.parts) } : m)));

  const play = async (prompt: string) => {
    const mine = ++run.current;
    const alive = () => !cancelled.current && run.current === mine;
    cancelled.current = false;
    lastPrompt.current = prompt;
    const { scenario: sc, burst: b, cps: rate, firstDelay: wait, instant: now } = settings.current;
    const burstCfg = BURSTS[b];

    const userId = uid("u");
    // The composer marks real sends; the sample button does not go through it.
    markPromptSent(prompt);
    setMessages((all) => [
      ...all,
      {
        id: userId,
        sessionId: SESSION,
        role: "user",
        createdAt: Date.now(),
        parts: [{ partType: "text", partId: `${userId}_t`, text: prompt }],
      },
    ]);
    setRunning(true);
    stick.current = true;

    await sleep(wait);
    if (!alive()) return;
    const id = uid("a");
    setMessages((all) => [
      ...all,
      { id, sessionId: SESSION, role: "assistant", createdAt: Date.now(), parts: [] },
    ]);

    for (const [i, seg] of SCENARIOS[sc]!.segments.entries()) {
      if (!alive()) return;
      const partId = `${id}_p${i}`;
      if (seg.kind === "tool") {
        const base = { partType: "tool" as const, callId: partId, toolName: seg.name, title: seg.title, input: seg.input };
        patchAssistant(id, (p) => [...p, { ...base, status: "running" }]);
        await sleep(now ? 0 : seg.ms);
        if (!alive()) return;
        patchAssistant(id, (p) =>
          p.map((x) => (x.partType === "tool" && x.callId === partId ? { ...base, status: "completed", output: seg.output } : x)),
        );
        continue;
      }
      const kind = seg.kind;
      patchAssistant(id, (p) => [...p, { partType: kind, partId, text: "" }]);
      let shown = 0;
      while (shown < seg.text.length) {
        const size = now
          ? seg.text.length
          : burstCfg.min + Math.floor(Math.random() * (burstCfg.max - burstCfg.min + 1));
        shown = Math.min(seg.text.length, shown + size);
        const text = seg.text.slice(0, shown);
        patchAssistant(id, (p) => p.map((x) => (x.partType === kind && x.partId === partId ? { ...x, text } : x)));
        // Time between chunks follows the rate, with some jitter like a real network.
        await sleep(now ? 0 : Math.max(8, (size / rate) * 1000 * (0.7 + Math.random() * 0.6)));
        if (!alive()) return;
      }
    }
    if (alive()) setRunning(false);
  };

  const stop = () => {
    cancelled.current = true;
    setRunning(false);
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");

  return (
    <div className="flex h-full min-h-0 flex-col bg-background lg:flex-row">
      <main className="flex min-h-0 flex-1 flex-col">
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-line px-4">
          <h1 className="text-sm font-semibold">Train</h1>
          <span className="text-xs text-muted-foreground">Fake agent, real chat. Nothing is sent anywhere.</span>
        </header>

        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
            {messages.length === 0 && (
              <p className="py-16 text-center text-sm text-muted-foreground">
                Type a prompt below, or press <strong className="font-medium text-foreground">Send sample prompt</strong>.
              </p>
            )}
            {messages.map((m) => (
              <ChatMessage
                key={m.id}
                message={m}
                streaming={running && m.id === lastAssistant?.id}
                onOpenFile={() => {}}
              />
            ))}
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl shrink-0 px-2 pb-3">
          <AgentComposer
            isRunning={running}
            models={[]}
            selectedModel={null}
            onSelectModel={() => {}}
            mode="ask"
            onModeChange={() => {}}
            selectionContext={null}
            searchFiles={async () => []}
            onSend={(text) => void play(text)}
            onStop={stop}
          />
        </div>
      </main>

      <aside className="max-h-[45%] w-full shrink-0 overflow-y-auto overscroll-contain border-t border-line bg-sunken/60 p-4 lg:max-h-none lg:w-80 lg:border-t-0 lg:border-l">
        <div className="flex flex-col gap-5">
          <Field label="Reply">
            <div className="flex flex-col gap-1">
              {Object.entries(SCENARIOS).map(([id, s]) => (
                <Choice key={id} active={scenario === id} onClick={() => setScenario(id as keyof typeof SCENARIOS)}>
                  {s.label}
                </Choice>
              ))}
            </div>
          </Field>

          <Field label="How the text arrives">
            <div className="grid grid-cols-3 gap-1">
              {(Object.keys(BURSTS) as Burst[]).map((id) => (
                <Choice key={id} active={burst === id} onClick={() => setBurst(id)}>
                  {BURSTS[id].label}
                </Choice>
              ))}
            </div>
          </Field>

          <Slider label="Speed" value={cps} min={20} max={1500} step={20} unit="chars/s" onChange={setCps} />
          <Slider label="Wait before first text" value={firstDelay} min={0} max={3000} step={100} unit="ms" onChange={setFirstDelay} />

          <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
            <span>Show the whole reply at once</span>
            <input
              type="checkbox"
              checked={instant}
              onChange={(e) => setInstant(e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <Button variant="default" size="sm" disabled={running} onClick={() => void play(lastPrompt.current)}>
              Send sample prompt
            </Button>
            <Button size="sm" variant="outline" disabled={!running} onClick={stop}>
              Stop
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                stop();
                setMessages([]);
              }}
            >
              Clear
            </Button>
          </div>

          <p className="text-xs text-pretty text-muted-foreground">
            Watch for: the prompt fading in from below its spot, text arriving word by word at an even pace, each new
            paragraph rising in once, and no flash when the reply ends. Switch on reduce motion in your system settings
            to check that everything still works without animation.
          </p>
        </div>
      </aside>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>
      {children}
    </div>
  );
}

function Choice({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "cursor-pointer rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
        active ? "bg-card font-medium shadow-xs ring-1 ring-primary" : "bg-card/50 ring-1 ring-line hover:bg-card",
      )}
    >
      {children}
    </button>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const id = React.useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between text-sm">
        <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
          {label}
        </label>
        <span className="font-mono text-xs tabular-nums">
          {value} {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--primary)]"
      />
    </div>
  );
}
