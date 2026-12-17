# High-Level Design (HLD)
## Project: NightShift — Autonomous Overnight Engineering Platform

**Version:** 1.0  
**Date:** December 16, 2026  

---

## 1. Architectural Vision

NightShift is designed as a **layered, zero-trust, filesystem-backed autonomous agent platform**. It bridges:
1. **Control & Visualization Plane** (adapted from `browcode`'s `apps/web` + `apps/relay` + `@nightshift/crypto`)
2. **Orchestration & Workflow Plane** (**Omega** + **Wildcard Workflow Engine**)
3. **Execution & Quality Plane** (**Omega VM** + **Tirion** + **SonarQube Cloud** + **Filesystem-as-State Engine**)
4. **Delivery & Reporting Plane** (**Discord**, **Slack**, **GitHub PRs**, **Email**, **Web UI**)

The central architectural innovation is the **Filesystem-as-State Engine (`.nightshift/`)**: instead of keeping agent memory and task graphs locked inside ephemeral LLM context windows or proprietary databases, the workspace filesystem itself acts as the **single source of truth** for planning (`tasks.md`), episodic memory (`memory.md`), quality findings (`findings.md`), and reporting (`report.md`).

---

## 2. System Context Diagram (Conceptual Overview)

```
+------------------+       E2E Encrypted RPC        +-------------------------+
|   Developer /    | <============================> |   Relay Server          |
|   Web Dashboard  |    (X25519 + AES-256-GCM)      |   (apps/relay)          |
+------------------+                                +-------------------------+
         |                                                       ^
         | Prompt / Wildcard Workflow                            | WebRTC / WS
         v                                                       v
+-----------------------------------------------------------------------------+
|                        OMEGA VM (Isolated Sandbox)                          |
|                                                                             |
|  +-----------------------+      +----------------------------------------+  |
|  |  Omega Orchestrator   | ---> |  Filesystem-as-State (.nightshift/)    |  |
|  |  & Wildcard Engine    | <--- |  - manifest.json  - tasks.md           |  |
|  +-----------------------+      |  - memory.md      - findings.md        |  |
|            |                    |  - report.md      - locks/             |  |
|            v                    +----------------------------------------+  |
|  +-----------------------+                     ^                            |
|  |  NightShift Daemon    |                     |                            |
|  |  (apps/daemon)        | --------------------+                            |
|  |  git | pty | fs | rpc |                                                  |
|  +-----------------------+                                                  |
|       |              |                                                      |
|       v              v                                                      |
|  +---------+   +-----------+                                                |
|  | Tirion  |   | Sonar     |                                                |
|  | Coding  |   | Scanner   |                                                |
|  | Agent   |   | CLI       |                                                |
|  +---------+   +-----------+                                                |
+-------|--------------|------------------------------------------------------+
        |              |
        |              v
        |     +-----------------+
        |     | SonarQube Cloud | (Quality Gates, Issues, Coverage)
        |     +-----------------+
        v
+-----------------------------------------------------------------------------+
|                        Morning Report & Delivery Plane                      |
|   [GitHub PRs]     [Discord Embeds]     [Slack Block Kit]     [Email SMTP]  |
+-----------------------------------------------------------------------------+
```

---

## 3. Core Subsystems

### 3.1 Control Plane (`apps/web` & `apps/relay`)
- **Web Dashboard (`apps/web`):**
  - Built on `browcode`'s React + Vite + shadcn/ui + Monaco + xterm stack.
  - **Single-Prompt Launcher & Clarifier:** Evaluates a 1-sentence overnight goal, asks targeted clarifying questions **if needed** for ad-hoc prompts (or **only at creation time** for cron jobs), and compiles the disambiguated intent into a Wildcard Workflow.
  - **Wildcard Workflow Builder:** Visual DAG editor where users drag/chain pre-created blocks (*SonarQube Fixer*, *Test Generator*, *CVE Patcher*, *Docs Auditor*) or define custom prompt blocks.
  - **Live & Replayable State Inspector:** Renders `tasks.md`, `memory.md`, git diffs, and terminal logs.
- **Zero-Trust Relay (`apps/relay`):**
  - Reused directly from `browcode`. Pairs the browser and the Omega VM daemon via room IDs and X25519 key exchange. The relay only sees AES-256-GCM ciphertext.

### 3.2 Orchestration Plane (`Omega` + `packages/workflow-engine`)
- **Wildcard DAG Compiler:** Validates workflow graphs, resolves dependencies between pre-created blocks, and serializes the execution plan into `.nightshift/runs/<run-id>/manifest.json` and `tasks.md`.
- **Omega Runtime:** Manages the lifecycle of the overnight run:
  - Spawns/attaches an isolated **Omega VM**.
  - Schedules agent turns (Planner -> Tirion Worker -> Verifier -> Reporter).
  - Enforces retry budgets, token/time guardrails, and Quality Gate loops.

### 3.3 Filesystem-as-State Engine (`.nightshift/`)
- **Why Filesystem?**
  1. **Context Window Efficiency:** Agents read only the active task and relevant `memory.md` sections instead of carrying a 100k-token chat history.
  2. **Crash Recovery & Resumability:** If an Omega VM restarts, `tasks.md` and `memory.md` preserve exact progress.
  3. **Auditability & Git-Native:** Humans can inspect, diff, or even edit `tasks.md` and `memory.md` directly.
- **Concurrency & Safety:** Atomic write-rename pattern + `.lock` files prevent race conditions when multiple sub-agents or the daemon watcher access state files simultaneously.

### 3.4 Execution & Quality Plane (`apps/daemon` + `Tirion` + `SonarQube Cloud`)
- **NightShift Daemon (`apps/daemon`):** Evolved from `browcode`'s daemon (`fs.*`, `git.*`, `pty.*`). Adds `workflow.*`, `state.*`, `sonarqube.*`, and `report.*` RPC handlers.
- **Tirion Coding Agent:** Invoked per atomic task in `tasks.md`. Reads workspace files + `memory.md`, applies edits on `nightshift/<run-id>`, runs local tests, and writes a summary back to `memory.md`.
- **SonarQube Cloud Feedback Loop:**
  - After Tirion commits changes, the daemon runs `sonar-scanner` and polls SonarQube Cloud for the **Quality Gate** result.
  - **Pass:** Marks task `[x]` in `tasks.md` and advances the DAG.
  - **Fail:** Parses blocker/critical issues into `findings.md`, appends a remediation task to `tasks.md`, and re-invokes Tirion (up to `maxRetries`, default 3). If still failing, opens a **Draft PR** labeled `needs-review` and includes partial results in the Morning Report.

### 3.5 Morning Report & Delivery Plane (`packages/reporters`)
- **Report Synthesizer:** Reads `manifest.json`, `tasks.md`, `memory.md`, `findings.md`, and `git diff --stat` to generate `report.md`.
- **Channel Adapters:**
  - **GitHub:** Pushes `nightshift/<run-id>` and opens a Draft/Ready PR with Quality Gate status and diff summary.
  - **Discord & Slack:** Sends formatted embeds / Block Kit cards with status badges, PR links, and key metrics.
  - **Email & Web UI:** Sends HTML digest and stores the run in the dashboard history.

---

## 4. High-Level Data Flow (Overnight Lifecycle)

1. **Trigger (11:00 PM):** User enters a single prompt or selects a Wildcard Workflow in `apps/web` and clicks **Start Night Shift**.
2. **Provisioning:** Omega spins up an isolated VM, starts `nightshift-daemon`, clones the repo, and initializes `.nightshift/runs/<run-id>/`.
3. **Planning:** Planner writes atomic tasks into `tasks.md` and initial repo context into `memory.md`.
4. **Autonomous Loop (Overnight):**
   - Omega picks the next `[ ]` task from `tasks.md` and marks it `[/]`.
   - Tirion executes the coding/test/doc task and updates `memory.md`.
   - Daemon runs `pnpm test` and `sonar-scanner` -> SonarQube Cloud.
   - If Quality Gate fails -> remediation task added -> Tirion retries.
   - If Quality Gate passes -> task marked `[x]`, commit created.
5. **Morning Report (7:00 AM):** Reporter compiles `report.md`, opens GitHub PRs, and dispatches notifications to Discord, Slack, and Email.
6. **Wake-Up Review:** User clicks the PR/Dashboard link, inspects the exact `memory.md` reasoning and `tasks.md` trace, and merges with confidence.
