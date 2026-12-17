# Low-Level Design (LLD)
## Project: NightShift — Autonomous Overnight Engineering Platform

**Version:** 1.0  
**Date:** December 16, 2026  

---

## 1. Monorepo Package & Module Breakdown (Adapted from `browcode`)

NightShift uses a **pnpm + Turborepo** monorepo with TypeScript 5.8 and Vitest:

```text
nightshift/
├── apps/
│   ├── web/                  # @nightshift/web — Vite + React + shadcn/ui + Monaco + xterm
│   ├── daemon/               # nightshift-daemon — Runs inside Omega VM (fs, git, pty, rpc, watchers)
│   └── relay/                # @nightshift/relay — WebSocket signaling & fallback E2E relay
├── packages/
│   ├── protocol/             # @nightshift/protocol — Zod RPC schemas & event contracts
│   ├── crypto/               # @nightshift/crypto — X25519 + HKDF + AES-256-GCM
│   ├── transport-client/     # @nightshift/transport-client — WebRTC + Relay RPC client
│   ├── workflow-engine/      # @nightshift/workflow-engine — Wildcard DAG compiler & .nightshift/ FS Engine
│   └── reporters/            # @nightshift/reporters — Discord, Slack, GitHub PR, Email adapters
└── .nightshift/              # Dual-layer Filesystem-as-State root (committed on nightshift/<run-id>)
    ├── memory.md             # Long-term repo knowledge shared across runs
    └── runs/<run-id>/
        ├── manifest.json     # Run metadata + compiled DAG
        ├── tasks.md          # Atomic task checklist & dependency state
        ├── findings.md       # SonarQube Cloud issues & quality gate metrics
        └── report.md         # Final Morning Report
```

---

## 2. Filesystem-as-State Engine (`packages/workflow-engine`)

### 2.1 Dual-Layer State Schemas

#### A. Global Memory (`.nightshift/memory.md`)
Structured Markdown with deterministic section headers so agents can parse or append without scanning the whole file:
```markdown
# Repository Memory
## Architecture & Conventions
- Monorepo: pnpm + Turborepo; tests via `pnpm test` (Vitest)
## Known Quirks & Build Notes
- `node-pty` requires Python/build tools on Linux Omega VMs
## Historical Remediation Patterns
- [2026-12-15] Auth middleware requires `asyncHandler` wrapper to pass SonarQube S6544
```

#### B. Per-Run Task Queue (`.nightshift/runs/<run-id>/tasks.md`)
Machine- and human-parseable task lines:
```markdown
# Run Tasks — run_20261216_01
- [x] `T-01` | role:scanner | SonarQube baseline scan | retries:0/3
- [/] `T-02` | role:tirion  | Fix S3776 cognitive complexity in auth.ts | deps:T-01 | retries:1/3
- [ ] `T-03` | role:tirion  | Generate unit tests for src/services/token.ts | deps:T-02 | retries:0/3
- [ ] `T-04` | role:reporter| Compile report.md & dispatch Discord/Slack/PR | deps:T-03
```
Status tokens: `[ ]` pending, `[/]` in-progress, `[x]` done, `[!]` failed/blocked.

#### C. Run Manifest (`.nightshift/runs/<run-id>/manifest.json`)
```json
{
  "runId": "run_20261216_01",
  "prompt": "Fix SonarQube blockers, boost auth test coverage, and send Slack report",
  "branch": "nightshift/run_20261216_01",
  "status": "running",
  "maxRetries": 3,
  "startedAt": "2026-12-16T23:00:00Z",
  "dag": {
    "nodes": [
      { "id": "n1", "template": "sonarqube-remediate", "dependsOn": [] },
      { "id": "n2", "template": "test-gen", "dependsOn": ["n1"] },
      { "id": "n3", "template": "morning-report", "dependsOn": ["n2"] }
    ]
  }
}
```

### 2.2 Atomic File Operations (`StateStore` Class)
To prevent race conditions between Omega sub-agents and the daemon's `chokidar` watcher:
1. Acquire `.nightshift/runs/<run-id>/.lock` via `fs.open(..., 'wx')` with exponential backoff (50ms–500ms, 5s timeout).
2. Write updated content to `<target>.tmp.<pid>`.
3. `fs.rename(<target>.tmp.<pid>, <target>)` (POSIX atomic replace).
4. Release `.lock` via `fs.unlink`.

---

## 3. Protocol Extensions (`packages/protocol`)

Extending `browcode`'s existing JSON-RPC namespaces (`fs.*`, `git.*`, `pty.*`, `session.*`):

| RPC Method | Request Params | Response |
| --- | --- | --- |
| `workflow.clarify` | `{ prompt: string, triggerType: 'adhoc' \| 'cron_create' \| 'cron_run' }` | `{ needsClarification: boolean, questions: ClarifyQuestion[] }` |
| `workflow.compile` | `{ prompt: string, answers?: Record<string, string> }` | `{ dag: WorkflowDAG, yaml: string }` |
| `workflow.start` | `{ dag: WorkflowDAG, branch?: string }` | `{ runId: string, branch: string }` |
| `workflow.status` | `{ runId: string }` | `{ manifest: Manifest, tasks: TaskItem[] }` |
| `state.readMemory` | `{ runId?: string }` | `{ globalMemory: string, findings?: string }` |
| `sonarqube.scan` | `{ runId: string }` | `{ gateStatus: 'OK' \| 'ERROR', issues: SonarIssue[] }` |
| `report.dispatch` | `{ runId: string, channels: Channel[] }` | `{ prUrl?: string, delivered: string[] }` |

**Streamed Events (Daemon -> Web UI):**
- `state.fileChanged`: `{ runId, path, diff, timestamp }`
- `workflow.stepUpdated`: `{ runId, taskId, status, retryCount }`
- `sonarqube.gateEvaluated`: `{ runId, status, blockerCount, coverageDelta }`

---

## 3.1 Adaptive Clarifier Gate (`workflow.clarify`)
Before compiling a prompt into a Wildcard DAG:
- `triggerType === 'cron_run'`: **Bypass** clarification immediately (`needsClarification: false`) using the answers persisted in the cron job's saved `manifest.json`.
- `triggerType === 'cron_create'`: Run ambiguity check **once** during cron setup; persist resolved answers with the schedule.
- `triggerType === 'adhoc'`: Run ambiguity check; return `questions[]` **only if** critical parameters (target scope, branch, or report channel) are missing.

---

## 4. Execution Loop & Bounded Auto-Remediation (`apps/daemon` + Omega + Tirion)

```text
function executeRun(runId):
  manifest = StateStore.readManifest(runId)
  for node in topologicalSort(manifest.dag):
    while true:
      task = StateStore.nextPendingTask(runId)
      if !task: break
      StateStore.markTask(runId, task.id, '[/]')

      // 1. Hydrate minimal context from Filesystem-as-State
      context = buildAgentContext(
        globalMemory = StateStore.readGlobalMemory(),
        taskSpec = task,
        findings = StateStore.readFindings(runId)
      )

      // 2. Invoke Tirion coding agent inside Omega VM
      result = tirionClient.executeTask(context, workspaceDir)

      // 3. Local verification (build + tests)
      testRes = runCommand("pnpm test", workspaceDir)
      if !testRes.ok:
        StateStore.appendMemory(testRes.stderrSummary)
        if task.retries < manifest.maxRetries:
          task.retries++ ; continue
        else:
          StateStore.markTask(runId, task.id, '[!]') ; break

      // 4. SonarQube Cloud Quality Gate check
      sq = sonarClient.runScanAndPollGate(workspaceDir, manifest.branch)
      StateStore.writeFindings(runId, sq)

      if sq.gateStatus == 'OK':
        git.commitAll("nightshift(" + task.id + "): " + task.title)
        StateStore.markTask(runId, task.id, '[x]')
      else if task.retries < manifest.maxRetries:
        StateStore.appendRemediationTask(runId, sq.topIssues)
        task.retries++
      else:
        StateStore.markTask(runId, task.id, '[!]')
        manifest.prMode = 'draft-needs-review'
        break

  // 5. Commit .nightshift/ state, push branch, open PR, send Morning Report
  git.commitPaths([".nightshift/"], "chore(nightshift): persist run state " + runId)
  git.push(manifest.branch)
  reporters.dispatchAll(runId, manifest.prMode)
```

---

## 5. Multi-Channel Morning Report Adapters (`packages/reporters`)

Each adapter implements a uniform interface:
```ts
export interface ReportAdapter {
  readonly channel: 'discord' | 'slack' | 'github' | 'email';
  send(report: CompiledReport): Promise<{ ok: boolean; externalUrl?: string; error?: string }>;
}
```
- **GitHubAdapter:** Uses `@octokit/rest` to create a PR (`draft: report.prMode === 'draft-needs-review'`), attaches label `needs-review` if Quality Gate failed, and embeds a collapsible table of `tasks.md` + SonarQube metrics.
- **DiscordAdapter:** Posts a Webhook Embed (green `#22c55e` if Quality Gate `OK`, amber `#f59e0b` if `needs-review`) with PR link, tasks completed, and coverage delta.
- **SlackAdapter:** Posts Block Kit JSON (Header, Section fields for Gate/Tests/Tasks, Actions button linking to Web Dashboard replay & PR).
- **EmailAdapter:** Renders `report.md` to responsive HTML via `marked` and dispatches over SMTP/Resend.

---

## 6. Security & Secret Isolation
- API keys (`OMEGA_API_KEY`, `TIRION_API_KEY`, `SONAR_TOKEN`, `GITHUB_TOKEN`, `DISCORD_WEBHOOK_URL`, `SLACK_WEBHOOK_URL`) live strictly in Omega VM environment variables.
- Before committing `.nightshift/` files, a regex secret-scrubber scans `memory.md`, `findings.md`, and `report.md` to guarantee zero credential leakage.
- All browser <-> daemon RPC traffic is encrypted end-to-end with `@nightshift/crypto` (X25519 + HKDF + AES-256-GCM).
