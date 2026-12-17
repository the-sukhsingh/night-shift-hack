import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useBrowcodeStore } from "../stores/browcode-store.js";

type TriggerMode = "adhoc" | "cron_create";
type ChannelId = "github" | "discord" | "slack" | "email";
type StateTab = "tasks" | "memory" | "findings" | "report";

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

const DEFAULT_BLOCKS: DagBlock[] = [
  { id: "n1", template: "sonarqube-remediate", label: "Tech-Debt & SonarQube Auto-Remediation", enabled: true },
  { id: "n2", template: "test-gen", label: "Automated Test Generation & Coverage Boost", enabled: true },
  { id: "n3", template: "cve-patch", label: "Dependency & Security CVE Patching", enabled: false },
  { id: "n4", template: "repo-audit", label: "Nightly Repo Health Audit & Documentation Sync", enabled: false },
  { id: "n5", template: "morning-report", label: "Compile Morning Report & Dispatch Notifications", enabled: true },
];

export function NightShiftPage() {
  const connectionState = useBrowcodeStore((s) => s.connectionState);
  const transport = useBrowcodeStore((s) => s.transport);
  const isConnected = connectionState.status === "connected" && transport !== null;

  const [prompt, setPrompt] = useState(
    "Fix SonarQube blockers in auth, add unit tests, and send me a Slack morning report",
  );
  const [triggerMode, setTriggerMode] = useState<TriggerMode>("adhoc");
  const [cronExpr, setCronExpr] = useState("0 23 * * *");
  const [channels, setChannels] = useState<ChannelId[]>(["github", "slack"]);
  const [blocks, setBlocks] = useState<DagBlock[]>(DEFAULT_BLOCKS);

  const [questions, setQuestions] = useState<ClarifyQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<StateTab>("tasks");
  const [runStatus, setRunStatus] = useState<{
    runId?: string;
    branch?: string;
    status: string;
    tasksMd: string;
    memoryMd: string;
    findingsMd: string;
    reportMd: string;
  }>({
    status: "idle",
    tasksMd:
      "# Run Tasks (Preview)\n- [ ] `T-01` | role:scanner | Baseline SonarQube Cloud scan\n- [ ] `T-02` | role:tirion  | Execute Tech-Debt & SonarQube Auto-Remediation\n- [ ] `T-03` | role:verifier| Verify tests & Quality Gate (maxRetries=3)\n- [ ] `T-04` | role:reporter| Compile report.md & dispatch Morning Report",
    memoryMd:
      "# Repository Memory (.nightshift/memory.md)\n- Monorepo: pnpm + Turborepo; tests via Vitest\n- Dual-layer Filesystem-as-State committed to nightshift/<run-id>",
    findingsMd: "# SonarQube & Verification Findings\n_Run a NightShift workflow to populate SonarQube Quality Gate telemetry._",
    reportMd: "# NightShift Morning Report\n_Report will appear here upon workflow completion._",
  });

  const toggleChannel = (ch: ChannelId) => {
    setChannels((prev) => (prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]));
  };

  const toggleBlock = (id: string) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id && b.template !== "morning-report" ? { ...b, enabled: !b.enabled } : b)),
    );
  };

  async function handleLaunch() {
    if (isConnected && transport) {
      const clarify = await transport.rpc.call("workflow.clarify", {
        prompt,
        triggerType: triggerMode,
      });
      if (clarify.needsClarification && Object.keys(answers).length === 0) {
        setQuestions(clarify.questions);
        return;
      }
      const compiled = await transport.rpc.call("workflow.compile", { prompt, answers });
      const started = await transport.rpc.call("workflow.start", {
        prompt,
        triggerType: triggerMode,
        dag: compiled.dag,
        channels,
        maxRetries: 3,
      });
      setQuestions([]);
      setRunStatus((prev) => ({
        ...prev,
        runId: started.runId,
        branch: started.branch,
        status: "running",
      }));
      return;
    }

    // Local preview simulation when daemon is not paired yet
    const needsClarify =
      Object.keys(answers).length === 0 &&
      (triggerMode === "cron_create" && !cronExpr.trim() ? true : prompt.trim().length < 15);
    if (needsClarify) {
      setQuestions([
        {
          id: "workflow_scope",
          question: "Which pre-created overnight workflow should NightShift prioritize?",
          options: blocks.filter((b) => b.template !== "morning-report").map((b) => b.label),
          required: true,
        },
      ]);
      return;
    }

    const mockRunId = `run_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_demo`;
    const activeBlocks = blocks.filter((b) => b.enabled);
    setQuestions([]);
    setRunStatus({
      runId: mockRunId,
      branch: `nightshift/${mockRunId}`,
      status: "completed (preview)",
      tasksMd: [
        `# Run Tasks — ${mockRunId}`,
        ...activeBlocks.map(
          (b, i) => `- [x] \`T-0${i + 1}\` | role:${b.template === "morning-report" ? "reporter" : "tirion"} | ${b.label}`,
        ),
      ].join("\n"),
      memoryMd: [
        "# Repository Memory (.nightshift/memory.md)",
        `- Completed ${mockRunId} (${triggerMode}) with ${activeBlocks.length} Wildcard blocks`,
        "- SonarQube Quality Gate passed on first verification",
      ].join("\n"),
      findingsMd: `# SonarQube Cloud Scan — \`nightshift/${mockRunId}\`\n- **Quality Gate:** \`OK\`\n- **Open Issues:** 0`,
      reportMd: `# NightShift Morning Report — ${mockRunId}\n- **Status:** PASS\n- **Channels Dispatched:** ${channels.join(", ") || "web"}`,
    });
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-auto bg-sunken text-foreground">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <div className="flex items-center gap-3">
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-400">
            NightShift
          </span>
          <h1 className="text-base font-semibold">Autonomous Overnight Engineering Control Center</h1>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className={isConnected ? "text-emerald-400" : "text-amber-400"}>
            {isConnected ? "Omega VM Connected (E2EE)" : "Preview Mode (Pair daemon for live Omega VM)"}
          </span>
          <Link to="/ide" className="rounded border border-border px-2.5 py-1 hover:bg-surface">
            Open IDE
          </Link>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 p-6 lg:grid-cols-12">
        {/* Left: Prompt Launcher + Clarifier + Wildcard Builder */}
        <section className="space-y-5 lg:col-span-7">
          <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">1. Single-Prompt Launcher</h2>
              <div className="flex gap-1 rounded border border-border p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTriggerMode("adhoc")}
                  className={`rounded px-2 py-1 ${triggerMode === "adhoc" ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}
                >
                  Ad-hoc Run
                </button>
                <button
                  type="button"
                  onClick={() => setTriggerMode("cron_create")}
                  className={`rounded px-2 py-1 ${triggerMode === "cron_create" ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}
                >
                  Schedule Cron
                </button>
              </div>
            </div>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="Describe what NightShift should fix, test, or audit while you sleep..."
              className="w-full rounded border border-border bg-sunken p-2.5 text-sm outline-none focus:border-emerald-500"
            />

            {triggerMode === "cron_create" && (
              <div className="flex items-center gap-3 text-xs">
                <label className="text-muted-foreground">Cron Schedule (asks clarifier only at creation):</label>
                <input
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  className="rounded border border-border bg-sunken px-2 py-1 font-mono"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">Morning Report:</span>
                {(["github", "discord", "slack", "email"] as ChannelId[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => toggleChannel(ch)}
                    className={`rounded border px-2 py-0.5 capitalize ${
                      channels.includes(ch)
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void handleLaunch()}
                className="rounded bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                {triggerMode === "cron_create" ? "Save Scheduled NightShift" : "Start Night Shift"}
              </button>
            </div>
          </div>

          {questions.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-amber-300">
                Clarifier Gate — Quick Questions Before Launch
              </h3>
              {questions.map((q) => (
                <div key={q.id} className="space-y-1.5">
                  <p className="text-xs font-medium">{q.question}</p>
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`rounded border px-2.5 py-1 text-xs ${
                          answers[q.id] === opt
                            ? "border-amber-400 bg-amber-400/20 text-amber-200"
                            : "border-border bg-sunken text-muted-foreground"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() => void handleLaunch()}
                className="rounded bg-amber-500 px-3 py-1 text-xs font-semibold text-black hover:bg-amber-400"
              >
                Confirm & Launch
              </button>
            </div>
          )}

          <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
            <h2 className="text-sm font-semibold">2. Wildcard Workflow DAG Builder</h2>
            <p className="text-xs text-muted-foreground">
              Compose custom overnight pipelines from pre-created blocks (executed sequentially on Omega VM with Tirion & SonarQube Cloud).
            </p>
            <div className="space-y-2">
              {blocks.map((block, idx) => (
                <div
                  key={block.id}
                  onClick={() => toggleBlock(block.id)}
                  className={`flex cursor-pointer items-center justify-between rounded border px-3 py-2 text-xs ${
                    block.enabled
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : "border-border bg-sunken opacity-60"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-muted-foreground">0{idx + 1}</span>
                    <span className="font-medium">{block.label}</span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">{block.template}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right: .nightshift/ Filesystem-as-State Inspector */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">3. Filesystem-as-State (`.nightshift/`)</h2>
              <span className="rounded bg-sunken px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                {runStatus.status}
              </span>
            </div>

            <div className="flex gap-1 border-b border-border pb-2 text-xs">
              {(["tasks", "memory", "findings", "report"] as StateTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded px-2.5 py-1 font-mono ${
                    activeTab === tab ? "bg-foreground text-background" : "text-muted-foreground hover:bg-sunken"
                  }`}
                >
                  {tab}.md
                </button>
              ))}
            </div>

            <pre className="max-h-[460px] overflow-auto whitespace-pre-wrap rounded border border-border bg-sunken p-3 font-mono text-xs leading-relaxed">
              {activeTab === "tasks" && runStatus.tasksMd}
              {activeTab === "memory" && runStatus.memoryMd}
              {activeTab === "findings" && runStatus.findingsMd}
              {activeTab === "report" && runStatus.reportMd}
            </pre>
          </div>
        </section>
      </main>
    </div>
  );
}
