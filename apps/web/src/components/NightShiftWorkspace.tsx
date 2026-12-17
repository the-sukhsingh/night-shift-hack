import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  Circle,
  Clock,
  Code2,
  FileCheck2,
  Loader2,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import { useBrowcodeStore } from "../stores/browcode-store.js";

type TriggerMode = "adhoc" | "cron_create";
type ChannelId = "github" | "discord" | "slack" | "email";
type AgentRole = "scanner" | "tirion" | "verifier" | "reporter";

interface ClarifyQuestion {
  id: string;
  question: string;
  options: string[];
  required: boolean;
}

interface DagBlock {
  id: string;
  template: "sonarqube-remediate" | "test-gen" | "cve-patch" | "repo-audit" | "morning-report";
  label: string;
  enabled: boolean;
}

interface RunTask {
  id: string;
  status: "[ ]" | "[/]" | "[x]" | "[!]";
  role: AgentRole;
  title: string;
  retries?: number;
  maxRetries?: number;
}

interface ActivityEntry {
  id: string;
  time: string;
  agent: string;
  message: string;
}

const DEFAULT_BLOCKS: DagBlock[] = [
  { id: "n1", template: "sonarqube-remediate", label: "SonarQube Fix", enabled: true },
  { id: "n2", template: "test-gen", label: "Test Gen", enabled: true },
  { id: "n3", template: "cve-patch", label: "CVE Patch", enabled: false },
  { id: "n4", template: "repo-audit", label: "Docs Audit", enabled: false },
  { id: "n5", template: "morning-report", label: "Morning Report", enabled: true },
];

const AGENT_TEAM: Array<{
  role: AgentRole;
  name: string;
  subtitle: string;
  Icon: typeof Bot;
}> = [
  { role: "scanner", name: "Sonar Scanner", subtitle: "Baseline & issues", Icon: ShieldCheck },
  { role: "tirion", name: "Tirion Agent", subtitle: "Sonar coding worker", Icon: Code2 },
  { role: "verifier", name: "Quality Gate", subtitle: "Tests & SonarQube", Icon: FileCheck2 },
  { role: "reporter", name: "Morning Reporter", subtitle: "PR & notifications", Icon: Send },
];

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function NightShiftWorkspace() {
  const transport = useBrowcodeStore((s) => s.transport);
  const connectionState = useBrowcodeStore((s) => s.connectionState);
  const setAppMode = useBrowcodeStore((s) => s.setAppMode);
  const isConnected = connectionState.status === "connected" && transport !== null;

  const [prompt, setPrompt] = useState("");
  const [triggerMode, setTriggerMode] = useState<TriggerMode>("adhoc");
  const [cronExpr, setCronExpr] = useState("0 23 * * *");
  const [channels, setChannels] = useState<ChannelId[]>(["github"]);
  const [blocks, setBlocks] = useState<DagBlock[]>(DEFAULT_BLOCKS);
  const [questions, setQuestions] = useState<ClarifyQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const [activeRun, setActiveRun] = useState<{
    runId: string;
    branch: string;
    status: string;
    prMode?: string;
    tasks: RunTask[];
    gateStatus?: "OK" | "ERROR";
  } | null>(null);

  const [feed, setFeed] = useState<ActivityEntry[]>([]);

  const pushLog = (agent: string, message: string) => {
    setFeed((prev) => [
      { id: `${Date.now()}-${Math.random()}`, time: nowTime(), agent, message },
      ...prev.slice(0, 49),
    ]);
  };

  useEffect(() => {
    if (!transport || !activeRun?.runId) return;

    const unsubStep = transport.rpc.onEvent("workflow.stepUpdated", (ev) => {
      if (ev.runId !== activeRun.runId) return;
      pushLog(
        "Omega",
        `Task ${ev.taskId} -> ${ev.status === "[/]" ? "running" : ev.status === "[x]" ? "completed" : ev.status}${
          ev.retryCount > 0 ? ` (retry ${ev.retryCount})` : ""
        }`,
      );
      void transport.rpc.call("workflow.status", { runId: ev.runId }).then((res) => {
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                status: res.manifest.status,
                prMode: res.manifest.prMode,
                tasks: res.tasks as RunTask[],
              }
            : prev,
        );
      });
    });

    const unsubGate = transport.rpc.onEvent("sonarqube.gateEvaluated", (ev) => {
      if (ev.runId !== activeRun.runId) return;
      pushLog("SonarQube", `Quality Gate: ${ev.gateStatus} (${ev.issueCount} open issues)`);
      setActiveRun((prev) => (prev ? { ...prev, gateStatus: ev.gateStatus } : prev));
    });

    const unsubFile = transport.rpc.onEvent("state.fileChanged", (ev) => {
      if (ev.runId !== activeRun.runId && ev.runId !== "global") return;
      pushLog("StateFS", `Updated ${ev.path}`);
    });

    return () => {
      unsubStep();
      unsubGate();
      unsubFile();
    };
  }, [transport, activeRun?.runId]);

  const toggleChannel = (ch: ChannelId) => {
    setChannels((prev) => (prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]));
  };

  const toggleBlock = (id: string) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id && b.template !== "morning-report" ? { ...b, enabled: !b.enabled } : b)),
    );
  };

  async function handleLaunch() {
    if (!prompt.trim() || !transport || !isConnected) return;
    setBusy(true);
    try {
      const clarify = await transport.rpc.call("workflow.clarify", {
        prompt,
        triggerType: triggerMode,
      });
      if (clarify.needsClarification && Object.keys(answers).length === 0) {
        setQuestions(clarify.questions);
        pushLog("Clarifier", `Asked ${clarify.questions.length} clarification question(s)`);
        return;
      }

      const compiled = await transport.rpc.call("workflow.compile", { prompt, answers });
      const enabledTemplates = new Set(blocks.filter((b) => b.enabled).map((b) => b.template));
      const filteredNodes = compiled.dag.nodes.filter((n) => enabledTemplates.has(n.template));
      const dag = filteredNodes.length > 0 ? { nodes: filteredNodes } : compiled.dag;

      pushLog("Omega", `Compiled ${dag.nodes.length}-node Wildcard DAG`);

      const started = await transport.rpc.call("workflow.start", {
        prompt,
        triggerType: triggerMode,
        dag,
        channels,
        maxRetries: 3,
      });

      pushLog("Omega", `Started ${started.runId} on branch ${started.branch}`);
      const statusRes = await transport.rpc.call("workflow.status", { runId: started.runId });

      setQuestions([]);
      setAnswers({});
      setActiveRun({
        runId: started.runId,
        branch: started.branch,
        status: statusRes.manifest.status,
        prMode: statusRes.manifest.prMode,
        tasks: statusRes.tasks as RunTask[],
      });
    } finally {
      setBusy(false);
    }
  }

  const getAgentState = (role: AgentRole) => {
    if (!activeRun) return "idle" as const;
    const roleTasks = activeRun.tasks.filter((t) => t.role === role);
    if (roleTasks.some((t) => t.status === "[/]")) return "working" as const;
    if (roleTasks.some((t) => t.status === "[!]")) return "failed" as const;
    if (roleTasks.length > 0 && roleTasks.every((t) => t.status === "[x]")) return "done" as const;
    return "idle" as const;
  };

  const completedCount = activeRun?.tasks.filter((t) => t.status === "[x]").length ?? 0;
  const totalCount = activeRun?.tasks.length ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Agent Team Strip */}
      <div className="border-b border-border bg-surface px-4 py-3">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-2.5 lg:grid-cols-4">
          {AGENT_TEAM.map(({ role, name, subtitle, Icon }) => {
            const state = getAgentState(role);
            return (
              <div
                key={role}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 transition-colors ${
                  state === "working"
                    ? "border-primary/50 bg-control"
                    : "border-border bg-sunken"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                    <Icon className="size-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground">{name}</div>
                    <div className="truncate text-[11px] text-muted-foreground">{subtitle}</div>
                  </div>
                </div>
                <span className="ml-2 flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                  {state === "working" && (
                    <>
                      <Loader2 className="size-3 animate-spin text-primary" />
                      <span className="text-foreground">Working</span>
                    </>
                  )}
                  {state === "done" && (
                    <>
                      <CheckCircle2 className="size-3 text-foreground" />
                      <span>Done</span>
                    </>
                  )}
                  {state === "failed" && (
                    <>
                      <AlertTriangle className="size-3 text-destructive" />
                      <span>Review</span>
                    </>
                  )}
                  {state === "idle" && <span>Standby</span>}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Workbench */}
      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
        {/* Left: Prompt Composer + Clarifier + Pipeline */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <div className="rounded-lg border border-border bg-surface p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Sparkles className="size-3.5 text-muted-foreground" />
                <span>Overnight Mission</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTriggerMode("adhoc")}
                    className={`btn-tactile h-6 rounded-md px-2.5 font-medium ${
                      triggerMode === "adhoc"
                        ? "bg-control text-foreground shadow-xs ring-1 ring-line"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setTriggerMode("cron_create")}
                    className={`btn-tactile h-6 rounded-md px-2.5 font-medium ${
                      triggerMode === "cron_create"
                        ? "bg-control text-foreground shadow-xs ring-1 ring-line"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" />
                      Cron
                    </span>
                  </button>
                </div>
                {triggerMode === "cron_create" && (
                  <input
                    value={cronExpr}
                    onChange={(e) => setCronExpr(e.target.value)}
                    aria-label="Cron expression"
                    className="h-7 w-28 rounded-md border border-border bg-sunken px-2 font-mono text-xs text-foreground outline-none focus:ring-1 focus:ring-primary"
                  />
                )}
              </div>
            </div>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="Tell your agent team what to fix, test, or audit overnight..."
              className="w-full resize-none rounded-md border border-border bg-sunken p-2.5 text-sm text-foreground placeholder:text-faint outline-none focus:ring-1 focus:ring-primary"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {blocks.map((block) => (
                  <button
                    key={block.id}
                    type="button"
                    onClick={() => toggleBlock(block.id)}
                    className={`btn-tactile rounded-md px-2 py-1 text-xs ${
                      block.enabled
                        ? "bg-control text-foreground ring-1 ring-line"
                        : "bg-sunken text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {block.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-muted-foreground">Deliver to:</span>
                {(["github", "discord", "slack", "email"] as ChannelId[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => toggleChannel(ch)}
                    className={`btn-tactile rounded-md px-2 py-0.5 capitalize ${
                      channels.includes(ch)
                        ? "bg-control text-foreground ring-1 ring-line"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={!isConnected || !prompt.trim() || busy}
                onClick={() => void handleLaunch()}
                className="btn-tactile inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
              >
                <Play className="size-3" />
                {busy ? "Dispatching…" : triggerMode === "cron_create" ? "Save Schedule" : "Dispatch Team"}
              </button>
            </div>
          </div>

          {/* Inline Clarifier Gate */}
          {questions.length > 0 && (
            <div className="rounded-lg border border-border bg-surface p-3.5 space-y-3">
              <div className="text-xs font-medium text-foreground">Clarification needed before dispatch</div>
              {questions.map((q) => (
                <div key={q.id} className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">{q.question}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {q.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`btn-tactile rounded-md px-2.5 py-1 text-xs ${
                          answers[q.id] === opt
                            ? "bg-control text-foreground ring-1 ring-line"
                            : "bg-sunken text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleLaunch()}
                  className="btn-tactile rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                >
                  Confirm & Dispatch
                </button>
              </div>
            </div>
          )}

          {/* Execution Pipeline */}
          <div className="rounded-lg border border-border bg-surface p-3.5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                Execution Pipeline {activeRun ? `(${completedCount}/${totalCount})` : ""}
              </span>
              {activeRun && (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-muted-foreground">{activeRun.branch}</span>
                  <button
                    type="button"
                    onClick={() => setAppMode("ide")}
                    className="btn-tactile rounded-md bg-control px-2 py-0.5 text-[11px] text-foreground ring-1 ring-line"
                  >
                    Inspect in IDE
                  </button>
                </div>
              )}
            </div>

            {!activeRun ? (
              <div className="rounded-md border border-dashed border-border bg-sunken px-3 py-6 text-center text-xs text-muted-foreground">
                Dispatch a mission above to watch Tirion, SonarQube Cloud, and the Morning Reporter execute step-by-step.
              </div>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {activeRun.tasks.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center justify-between rounded-md border border-border bg-sunken px-2.5 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {t.status === "[x]" && <CheckCircle2 className="size-3.5 shrink-0 text-foreground" />}
                      {t.status === "[/]" && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />}
                      {t.status === "[!]" && <AlertTriangle className="size-3.5 shrink-0 text-destructive" />}
                      {t.status === "[ ]" && <Circle className="size-3.5 shrink-0 text-faint" />}
                      <span className="truncate text-foreground">{t.title}</span>
                    </div>
                    <span className="ml-2 shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {t.role}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Right: Live Under-the-Hood Agent Activity Feed */}
        <div className="flex min-h-[320px] flex-col rounded-lg border border-border bg-surface p-3.5 lg:col-span-5">
          <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <Activity className="size-3.5 text-muted-foreground" />
              <span>Under the Hood</span>
            </div>
            {activeRun?.gateStatus && (
              <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                Gate: {activeRun.gateStatus}
              </span>
            )}
          </div>

          {feed.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
              Waiting for agent activity…
            </div>
          ) : (
            <ul className="flex-1 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px]">
              {feed.map((item) => (
                <li key={item.id} className="rounded bg-sunken px-2 py-1.5 text-muted-foreground">
                  <span className="text-faint">{item.time}</span>{" "}
                  <span className="font-semibold text-foreground">[{item.agent}]</span>{" "}
                  <span className="text-foreground/90">{item.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
