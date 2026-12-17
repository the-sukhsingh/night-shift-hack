import { useEffect, useState } from "react";
import { useBrowcodeStore } from "../stores/browcode-store.js";

type TriggerMode = "adhoc" | "cron_create";
type ChannelId = "github" | "discord" | "slack" | "email";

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
  role: string;
  title: string;
}

const DEFAULT_BLOCKS: DagBlock[] = [
  { id: "n1", template: "sonarqube-remediate", label: "SonarQube Auto-Remediation", enabled: true },
  { id: "n2", template: "test-gen", label: "Test Generation & Coverage", enabled: true },
  { id: "n3", template: "cve-patch", label: "Dependency CVE Patching", enabled: false },
  { id: "n4", template: "repo-audit", label: "Repo Health & Docs Sync", enabled: false },
  { id: "n5", template: "morning-report", label: "Morning Report & PR", enabled: true },
];

export function NightShiftWorkspace() {
  const transport = useBrowcodeStore((s) => s.transport);
  const connectionState = useBrowcodeStore((s) => s.connectionState);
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
    gateStatus?: string;
  } | null>(null);

  useEffect(() => {
    if (!transport || !activeRun?.runId) return;
    const unsubStep = transport.rpc.onEvent("workflow.stepUpdated", (ev) => {
      if (ev.runId !== activeRun.runId) return;
      void transport.rpc.call("workflow.status", { runId: ev.runId }).then((res) => {
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                status: res.manifest.status,
                prMode: res.manifest.prMode,
                tasks: res.tasks,
              }
            : prev,
        );
      });
    });
    const unsubGate = transport.rpc.onEvent("sonarqube.gateEvaluated", (ev) => {
      if (ev.runId !== activeRun.runId) return;
      setActiveRun((prev) => (prev ? { ...prev, gateStatus: ev.gateStatus } : prev));
    });
    return () => {
      unsubStep();
      unsubGate();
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
        return;
      }

      const compiled = await transport.rpc.call("workflow.compile", { prompt, answers });
      const enabledTemplates = new Set(blocks.filter((b) => b.enabled).map((b) => b.template));
      const filteredNodes = compiled.dag.nodes.filter((n) => enabledTemplates.has(n.template));
      const dag = filteredNodes.length > 0 ? { nodes: filteredNodes } : compiled.dag;

      const started = await transport.rpc.call("workflow.start", {
        prompt,
        triggerType: triggerMode,
        dag,
        channels,
        maxRetries: 3,
      });

      const statusRes = await transport.rpc.call("workflow.status", { runId: started.runId });
      setQuestions([]);
      setAnswers({});
      setActiveRun({
        runId: started.runId,
        branch: started.branch,
        status: statusRes.manifest.status,
        prMode: statusRes.manifest.prMode,
        tasks: statusRes.tasks,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto bg-background px-4 py-8">
      <div className="w-full max-w-2xl space-y-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-foreground">NightShift</h2>
          <p className="text-xs text-muted-foreground">
            Queue an overnight workflow from a single prompt or schedule. Switch to IDE mode anytime to inspect diffs or repo files.
          </p>
        </div>

        {/* Composer Card */}
        <div className="rounded-lg border border-border bg-surface p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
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
                Schedule Cron
              </button>
            </div>

            {triggerMode === "cron_create" && (
              <input
                value={cronExpr}
                onChange={(e) => setCronExpr(e.target.value)}
                aria-label="Cron expression"
                className="h-7 w-32 rounded-md border border-border bg-sunken px-2 font-mono text-xs text-foreground outline-none focus:ring-1 focus:ring-primary"
              />
            )}
          </div>

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="Describe what to fix, test, or audit overnight (e.g. Fix SonarQube blockers and add unit tests)..."
            className="w-full resize-none rounded-md border border-border bg-sunken p-2.5 text-sm text-foreground placeholder:text-faint outline-none focus:ring-1 focus:ring-primary"
          />

          {/* Wildcard Workflow Blocks */}
          <div className="flex flex-wrap gap-1.5">
            {blocks.map((block) => (
              <button
                key={block.id}
                type="button"
                onClick={() => toggleBlock(block.id)}
                className={`btn-tactile rounded-md px-2.5 py-1 text-xs transition-colors ${
                  block.enabled
                    ? "bg-control text-foreground ring-1 ring-line"
                    : "bg-sunken text-muted-foreground hover:text-foreground"
                }`}
              >
                {block.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2.5">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Report:</span>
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
              className="btn-tactile rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy ? "Starting…" : triggerMode === "cron_create" ? "Save Schedule" : "Start NightShift"}
            </button>
          </div>
        </div>

        {/* Inline Clarifier Gate */}
        {questions.length > 0 && (
          <div className="rounded-lg border border-border bg-surface p-3.5 space-y-3">
            <div className="text-xs font-medium text-foreground">Quick clarification before starting</div>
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
                Confirm & Run
              </button>
            </div>
          </div>
        )}

        {/* Active Run Progress */}
        {activeRun && (
          <div className="rounded-lg border border-border bg-surface p-3.5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono text-foreground">{activeRun.branch}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {activeRun.status}
                </span>
              </div>
              {activeRun.gateStatus && (
                <span className="text-muted-foreground">
                  SonarQube Gate: <span className="font-mono text-foreground">{activeRun.gateStatus}</span>
                </span>
              )}
            </div>

            <ul className="space-y-1.5 text-xs">
              {activeRun.tasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between rounded bg-sunken px-2.5 py-1.5">
                  <span className="text-foreground">
                    <span className="mr-2 font-mono text-muted-foreground">{t.status}</span>
                    {t.title}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">{t.role}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
