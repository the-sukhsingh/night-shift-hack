import { useEffect, useRef, useState } from "react";
import { ArrowUpIcon, PlusIcon } from "@phosphor-icons/react";
import {
  AlertTriangle,
  Check,
  Clock,
  Code2,
  FileCheck2,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Send,
  ShieldCheck,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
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
  Icon: typeof Code2;
}> = [
  { role: "scanner", name: "Sonar Scanner", subtitle: "Baseline & issues", Icon: ShieldCheck },
  { role: "tirion", name: "Tirion", subtitle: "Sonar coding agent", Icon: Code2 },
  { role: "verifier", name: "Quality Gate", subtitle: "Tests & SonarQube", Icon: FileCheck2 },
  { role: "reporter", name: "Reporter", subtitle: "PR & channels", Icon: Send },
];

const EASE_SNAPPY = "cubic-bezier(0.23, 1, 0.32, 1)";

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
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
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
      ...prev.slice(0, 59),
    ]);
  };

  useEffect(() => {
    if (!transport || !activeRun?.runId) return;

    const unsubStep = transport.rpc.onEvent("workflow.stepUpdated", (ev) => {
      if (ev.runId !== activeRun.runId) return;
      pushLog(
        "Omega",
        `${ev.taskId} ${ev.status === "[/]" ? "started" : ev.status === "[x]" ? "completed" : ev.status}${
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
      pushLog("SonarQube", `Quality Gate ${ev.gateStatus} (${ev.issueCount} issues)`);
      setActiveRun((prev) => (prev ? { ...prev, gateStatus: ev.gateStatus } : prev));
    });

    const unsubFile = transport.rpc.onEvent("state.fileChanged", (ev) => {
      if (ev.runId !== activeRun.runId && ev.runId !== "global") return;
      pushLog("StateFS", ev.path);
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
      prev.map((b) =>
        b.id === id && b.template !== "morning-report" ? { ...b, enabled: !b.enabled } : b,
      ),
    );
  };

  async function handleLaunch() {
    if (!prompt.trim() || !transport || !isConnected || busy) return;
    setBusy(true);
    try {
      const clarify = await transport.rpc.call("workflow.clarify", {
        prompt,
        triggerType: triggerMode,
      });
      if (clarify.needsClarification && Object.keys(answers).length === 0) {
        setQuestions(clarify.questions);
        pushLog("Clarifier", `Waiting on ${clarify.questions.length} answer(s)`);
        return;
      }

      const compiled = await transport.rpc.call("workflow.compile", { prompt, answers });
      const enabledTemplates = new Set(blocks.filter((b) => b.enabled).map((b) => b.template));
      const filteredNodes = compiled.dag.nodes.filter((n) => enabledTemplates.has(n.template));
      const dag = filteredNodes.length > 0 ? { nodes: filteredNodes } : compiled.dag;

      pushLog("Omega", `Compiled ${dag.nodes.length}-step Wildcard DAG`);

      const started = await transport.rpc.call("workflow.start", {
        prompt,
        triggerType: triggerMode,
        dag,
        channels,
        maxRetries: 3,
      });

      pushLog("Omega", `Spawned ${started.branch}`);
      const statusRes = await transport.rpc.call("workflow.status", { runId: started.runId });

      setQuestions([]);
      setAnswers({});
      setInspectorOpen(true);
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
    <div className="flex min-h-0 flex-1 bg-background">
      {/* Left Sidebar: Agent Team Roster (matches SessionSidebar rhythm) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-sunken/50 lg:flex">
        <div className="flex h-10 items-center justify-between border-b border-border px-3.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Agent Team
          </span>
          <span className="font-mono text-[11px] tabular-nums text-faint">
            {isConnected ? "online" : "offline"}
          </span>
        </div>

        <div className="flex-1 space-y-1 p-2">
          {AGENT_TEAM.map(({ role, name, subtitle, Icon }) => {
            const state = getAgentState(role);
            return (
              <div
                key={role}
                className={cn(
                  "flex items-center justify-between rounded-md px-2.5 py-2",
                  state === "working" ? "bg-control ring-1 ring-line" : "hover:bg-muted/50",
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground">{name}</div>
                    <div className="truncate text-[11px] text-faint">{subtitle}</div>
                  </div>
                </div>
                <div className="ml-2 shrink-0">
                  {state === "working" && (
                    <Loader2 className="size-3.5 animate-spin text-primary" style={{ animationDuration: "650ms" }} />
                  )}
                  {state === "done" && <Check className="size-3.5 text-foreground" />}
                  {state === "failed" && <AlertTriangle className="size-3.5 text-destructive" />}
                  {state === "idle" && <span className="block size-1.5 rounded-full bg-border" />}
                </div>
              </div>
            );
          })}
        </div>

        {activeRun && (
          <div className="border-t border-border p-3 text-xs">
            <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Active Branch</span>
              <span className="tabular-nums">
                {completedCount}/{totalCount}
              </span>
            </div>
            <div className="truncate font-mono text-[11px] text-foreground">{activeRun.branch}</div>
            <button
              type="button"
              onClick={() => setAppMode("ide")}
              className="mt-2.5 w-full rounded-md bg-control py-1.5 text-[11px] font-medium text-foreground ring-1 ring-line transition-transform duration-150 ease-out hover:bg-surface-hover active:scale-[0.97]"
            >
              Inspect Diffs in IDE
            </button>
          </div>
        )}
      </aside>

      {/* Center Stage: Trace + Composer (matches AgentChatPanel rhythm) */}
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-4">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-foreground">NightShift</span>
            {activeRun && (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {activeRun.status}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-label="Toggle live trace"
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-transform duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-[0.97]"
          >
            {inspectorOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
          </button>
        </div>

        {/* Scrollable Stage */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-2xl">
            {!activeRun ? (
              <div className="py-12 text-center">
                <h1 className="text-lg font-medium tracking-tight text-foreground">
                  What should your agents ship tonight?
                </h1>
                <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
                  Describe a task below. Omega orchestrates Tirion and SonarQube Cloud on a clean branch, then delivers your Morning Report.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {activeRun.tasks.map((t, idx) => {
                  const isLast = idx === activeRun.tasks.length - 1;
                  return (
                    <div key={t.id} className="relative flex gap-3 pb-4">
                      {!isLast && (
                        <div className="absolute left-[9px] top-5 bottom-0 w-px bg-border" />
                      )}
                      <div className="relative z-10 mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-border bg-surface">
                        {t.status === "[x]" && <Check className="size-3 text-foreground" />}
                        {t.status === "[/]" && (
                          <Loader2 className="size-3 animate-spin text-primary" style={{ animationDuration: "650ms" }} />
                        )}
                        {t.status === "[!]" && <AlertTriangle className="size-3 text-destructive" />}
                        {t.status === "[ ]" && <span className="size-1.5 rounded-full bg-faint" />}
                      </div>
                      <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3 pt-0.5">
                        <span
                          className={cn(
                            "text-sm",
                            t.status === "[ ]" ? "text-muted-foreground" : "text-foreground",
                          )}
                        >
                          {t.title}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-faint">{t.role}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Docked Composer + Inline Clarifier */}
        <div className="shrink-0 border-t border-border bg-background px-4 py-3">
          <div className="mx-auto max-w-2xl space-y-2.5">
            {questions.length > 0 && (
              <div
                className="rounded-lg border border-border bg-surface p-3 space-y-2.5"
                style={{ transition: `opacity 180ms ${EASE_SNAPPY}, transform 180ms ${EASE_SNAPPY}` }}
              >
                <div className="text-xs font-medium text-foreground">Quick clarification</div>
                {questions.map((q) => (
                  <div key={q.id} className="space-y-1.5">
                    <p className="text-xs text-muted-foreground">{q.question}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {q.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-xs transition-transform duration-150 ease-out active:scale-[0.97]",
                            answers[q.id] === opt
                              ? "bg-control text-foreground ring-1 ring-line"
                              : "bg-sunken text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <InputGroup className="h-auto rounded-[24px] border-transparent bg-control ring-0 dark:bg-muted has-[[data-slot=input-group-control]:focus-visible]:[&:not(:has([popover]_[data-slot=input-group-control]:focus-visible))]:ring-0 shadow-[0_0_0_1px_rgb(0_0_0/0.04),0_1px_3px_rgb(0_0_0/0.04),0_4px_14px_-2px_rgb(0_0_0/0.06)] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_1px_2px_rgb(0_0_0/0.5),0_10px_32px_-6px_rgb(0_0_0/0.6)] has-[[data-slot=input-group-control]:focus-visible]:shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_1px_3px_rgb(0_0_0/0.05),0_6px_20px_-2px_rgb(0_0_0/0.09)] dark:has-[[data-slot=input-group-control]:focus-visible]:shadow-[inset_0_1px_0_rgb(255_255_255/0.09),0_1px_2px_rgb(0_0_0/0.55),0_14px_40px_-6px_rgb(0_0_0/0.7)]">
              <InputGroupTextarea
                ref={textareaRef}
                rows={2}
                value={prompt}
                disabled={busy}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleLaunch();
                  }
                }}
                placeholder="Tell Tirion & Omega what to fix, test, or audit overnight…"
                aria-label="NightShift prompt"
                className="max-h-56 min-h-20 px-5 pt-4 text-[15px] leading-relaxed placeholder:text-muted-foreground/80"
              />

              <InputGroupAddon align="block-end" className="min-w-0 justify-between gap-2 px-3 pt-1 pb-3">
                <div className="flex min-w-0 items-center gap-1.5">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <InputGroupButton
                          size="icon-sm"
                          variant="ghost"
                          className="size-10 rounded-full bg-muted text-foreground hover:bg-surface-hover dark:bg-foreground/10 dark:hover:bg-foreground/15 [&_svg]:size-4.5"
                          aria-label="Configure workflows and report channels"
                          disabled={busy}
                        />
                      }
                    >
                      <PlusIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top" className="w-56">
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>Wildcard Workflows</DropdownMenuLabel>
                        {blocks
                          .filter((b) => b.template !== "morning-report")
                          .map((b) => (
                            <DropdownMenuCheckboxItem
                              key={b.id}
                              checked={b.enabled}
                              onCheckedChange={() => toggleBlock(b.id)}
                            >
                              {b.label}
                            </DropdownMenuCheckboxItem>
                          ))}
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>Morning Report Channels</DropdownMenuLabel>
                        {(["github", "slack", "discord", "email"] as ChannelId[]).map((ch) => (
                          <DropdownMenuCheckboxItem
                            key={ch}
                            checked={channels.includes(ch)}
                            onCheckedChange={() => toggleChannel(ch)}
                            className="capitalize"
                          >
                            {ch}
                          </DropdownMenuCheckboxItem>
                        ))}
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <InputGroupButton
                    size="xs"
                    variant="ghost"
                    onClick={() => setTriggerMode((m) => (m === "adhoc" ? "cron_create" : "adhoc"))}
                    className={cn(
                      "h-10 gap-1.5 rounded-full px-3 text-sm",
                      triggerMode === "cron_create"
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Clock className="size-3.5" />
                    <span>{triggerMode === "cron_create" ? "Scheduled" : "Run now"}</span>
                  </InputGroupButton>

                  {triggerMode === "cron_create" && (
                    <input
                      value={cronExpr}
                      onChange={(e) => setCronExpr(e.target.value)}
                      aria-label="Cron expression"
                      className="h-8 w-28 rounded-full border border-border bg-sunken px-3 font-mono text-xs text-foreground outline-none"
                    />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="hidden font-mono text-xs text-faint sm:inline">
                    {blocks.filter((b) => b.enabled && b.template !== "morning-report").length} workflows ·{" "}
                    {channels.length} channels
                  </span>
                  <InputGroupButton
                    type="button"
                    size="icon-sm"
                    variant="default"
                    disabled={!isConnected || !prompt.trim() || busy}
                    onClick={() => void handleLaunch()}
                    aria-label="Dispatch NightShift"
                    className="size-10 rounded-full transition-transform duration-150 ease-out active:scale-[0.95] [&_svg]:size-4.5"
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" style={{ animationDuration: "650ms" }} />
                    ) : (
                      <ArrowUpIcon weight="bold" />
                    )}
                  </InputGroupButton>
                </div>
              </InputGroupAddon>
            </InputGroup>
          </div>
        </div>
      </main>

      {/* Collapsible Right Inspector: Live Under-the-Hood Stream */}
      <aside
        className="hidden shrink-0 overflow-hidden border-l border-border bg-sunken/40 lg:block"
        style={{
          width: inspectorOpen ? 340 : 0,
          borderLeftWidth: inspectorOpen ? 1 : 0,
          transition: `width 220ms ${EASE_SNAPPY}`,
        }}
        aria-hidden={!inspectorOpen}
      >
        <div className="flex h-full w-[340px] flex-col">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Live Trace
            </span>
            {activeRun?.gateStatus && (
              <span className="font-mono text-[11px] text-foreground">
                Gate: {activeRun.gateStatus}
              </span>
            )}
          </div>

          {feed.length === 0 ? (
            <div className="flex flex-1 items-center justify-center px-4 text-center text-xs text-faint">
              Agent events stream here in real time once dispatched.
            </div>
          ) : (
            <ul className="flex-1 divide-y divide-border/50 overflow-y-auto px-3 py-2 font-mono text-[11px]">
              {feed.map((item) => (
                <li key={item.id} className="py-1.5 leading-relaxed">
                  <span className="tabular-nums text-faint">{item.time}</span>{" "}
                  <span className="text-foreground">[{item.agent}]</span>{" "}
                  <span className="text-muted-foreground">{item.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
