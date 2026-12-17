# Software Requirements Specification (SRS)
## Project: NightShift — Autonomous Overnight Engineering Platform

**Version:** 1.0  
**Date:** December 16, 2026  
**Hackathon:** Night Shift: Build AI Agents That Work While You Sleep (WeMakeDevs × Sonar × Future AGI)  
**Target Stack:** Omega (Future AGI), Tirion (Sonar), SonarQube Cloud, Turborepo + pnpm Monorepo (adapted from `browcode`)

---

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) defines the functional, non-functional, interface, and system requirements for **NightShift**, an autonomous overnight software engineering platform. NightShift enables developers, SREs, and platform engineers to trigger multi-agent overnight workflows from a single natural-language prompt or a composable **Wildcard Workflow Builder**, execute them safely inside isolated **Omega VMs** using **Tirion** and **SonarQube Cloud**, manage all agent coordination and persistent context via a **Filesystem-as-State Engine** (`memory.md`, `tasks.md`, `findings.md`, `report.md`), and wake up to verified Pull Requests and a **Morning Report** delivered to Discord, Slack, GitHub, Email, and the Web Dashboard.

### 1.2 Scope
NightShift combines three pillars:
1. **Wildcard Workflow Builder:** Users compose custom overnight pipelines from pre-built workflow templates (or trigger them via a single prompt) with DAG-based step chaining, quality gates, and schedule/trigger rules.
2. **Filesystem-as-State Engine (Research Core):** Instead of opaque in-memory agent state, all agent memory, task queues, lockfiles, and handoffs are persisted as human-readable, git-trackable Markdown/JSON artifacts in `.nightshift/` inside the workspace.
3. **E2E Encrypted Control Plane & Morning Reporting:** Adapts `browcode`'s Turborepo monorepo (`apps/web`, `apps/daemon`, `apps/relay`, `packages/protocol`, `packages/crypto`, `packages/transport-client`) to connect the user's browser dashboard to Omega VM workers and deliver multi-channel Morning Reports.

### 1.3 Definitions & Acronyms
| Term | Definition |
| --- | --- |
| **Omega** | Future AGI's agent orchestration framework and isolated VM execution runtime. |
| **Tirion** | Sonar's autonomous coding agent responsible for code generation, refactoring, test writing, and issue remediation. |
| **SonarQube Cloud** | Cloud-based static analysis and security platform enforcing Quality Gates on generated branches/PRs. |
| **Filesystem-as-State** | Architectural paradigm where agent memory, task graphs, and inter-agent handoffs live in structured workspace files (`memory.md`, `tasks.md`, etc.). |
| **Wildcard Workflow** | A user-defined workflow composed from pre-created workflow blocks or a single prompt. |
| **Morning Report** | The consolidated overnight execution summary sent to Discord, Slack, GitHub, Email, and the Web UI. |

---

## 2. Overall Description

### 2.1 User Personas
1. **Solo Developer / Indie Hacker:** Wants to queue tech-debt cleanup, test coverage, and CVE patches before sleeping and review clean PRs in the morning.
2. **SRE / Platform Engineer:** Wants nightly repository health audits, dependency updates, and documentation syncs with strict SonarQube Quality Gate enforcement.
3. **Engineering Lead:** Wants team-wide visibility via Slack/Discord Morning Reports and auditable `.nightshift/` logs.

### 2.2 Product Perspective (Monorepo Adaptation from `browcode`)
NightShift reuses the `browcode` pnpm + Turborepo workspace architecture:
- `apps/web` (`@nightshift/web`): React + Vite dashboard featuring the Wildcard Workflow Builder, single-prompt launcher, live/replayable `.nightshift/` file inspector, Monaco diff viewer, xterm terminal, and Morning Report viewer.
- `apps/daemon` (`nightshift-daemon`): Runs inside the **Omega VM** (or local host) to manage the workspace, `.nightshift/` state files, git operations, PTYs, Tirion invocations, and SonarQube Cloud scanner execution.
- `apps/relay` (`@nightshift/relay`): WebSocket signaling & fallback relay for E2E-encrypted browser-to-VM communication (X25519 + HKDF + AES-256-GCM).
- `packages/protocol`, `packages/crypto`, `packages/transport-client`: Shared Zod RPC schemas, zero-trust encryption, and WebRTC/WebSocket transport.
- `packages/workflow-engine` *(new)*: Wildcard DAG compiler, pre-created workflow catalog, and Filesystem-as-State (`memory.md`, `tasks.md`) parser/serializer.
- `packages/reporters` *(new)*: Morning Report formatters and adapters for Discord, Slack, GitHub PR/Issue comments, and Email.

### 2.3 Assumptions & Dependencies
- Each overnight job runs inside an isolated **Omega VM** with Node.js ≥ 20, `git`, `pnpm`, `sonar-scanner`, and **Tirion** CLI/SDK available.
- Users provide valid API credentials for **Omega**, **Tirion**, **SonarQube Cloud**, **GitHub**, and optional **Discord/Slack/SMTP** webhooks.
- All code modifications occur on dedicated feature branches (`nightshift/<run-id>`); `main` is never pushed to directly without passing Quality Gates and user review.

---

## 3. Functional Requirements

### 3.1 Single-Prompt & Wildcard Workflow Builder
- **FR-1.1:** The system SHALL accept a single natural-language prompt (e.g., *"Fix all SonarQube blocker issues, add unit tests for auth, and send me a Slack report"*) and compile it via an AI Workflow Compiler into an inspectable YAML/JSON **Wildcard Workflow DAG** composed of pre-created workflow blocks.
- **FR-1.2:** The system SHALL provide a hybrid visual node builder allowing users to inspect, reorder, parameterize, or add custom blocks to the compiled DAG before clicking **Start Night Shift**.
- **FR-1.3:** The system SHALL ship with **4 pre-created workflows** out of the box:
  1. **Tech-Debt & SonarQube Auto-Remediation:** Scans repo via SonarQube Cloud, prioritizes issues in `tasks.md`, invokes Tirion to fix them, and re-verifies Quality Gate status.
  2. **Automated Test Generation & Coverage Boost:** Identifies low-coverage modules, generates unit/integration tests via Tirion, runs the test suite, and verifies coverage delta.
  3. **Dependency & Security CVE Patching:** Audits lockfiles/dependencies, applies safe upgrades, runs regression tests + SonarQube security scan, and opens a PR.
  4. **Nightly Repo Health Audit & Documentation Sync:** Checks stale docs, broken links, dead code, and README/API drift, updating docs on a clean branch.
- **FR-1.4:** Users SHALL be able to schedule workflows (cron/one-shot overnight) or trigger them immediately ("Run Now / Sleep Mode").
- **FR-1.5:** **Interactive Prompt Clarification:**
  - **Ad-hoc / Interactive Prompts:** Before compiling the Wildcard DAG, the Clarifier Agent SHALL evaluate prompt ambiguity and ask targeted clarifying questions **only if needed** (e.g., ambiguous target branch, scope, or notification channel).
  - **Cron / Scheduled Jobs:** Clarifying questions SHALL be asked **only once during cron job creation/configuration**. Scheduled cron executions SHALL run 100% autonomously without blocking for user input.

### 3.2 Filesystem-as-State Engine (`.nightshift/`)
- **FR-2.1:** Every repository SHALL maintain a **dual-layer** `.nightshift/` state hierarchy, committed to the feature branch (`nightshift/<run-id>`) for full auditability:
  - **Global Layer (`.nightshift/memory.md`):** Long-term repository knowledge (architecture conventions, recurring build/test quirks, past remediation patterns) shared across runs.
  - **Per-Run Layer (`.nightshift/runs/<run-id>/`):**
    - `manifest.json`: Run metadata, compiled Wildcard DAG, trigger prompt, timestamps, and status.
    - `tasks.md`: Ordered checklist of atomic tasks (`[ ]`, `[/]`, `[x]`, `[!]`) with assigned agent roles, dependencies, and retry counts.
    - `findings.md` / `sonarqube.json`: Parsed SonarQube Cloud issues, coverage metrics, and Quality Gate results.
    - `report.md`: Final synthesized Morning Report in Markdown.
- **FR-2.2:** Agents SHALL read `.nightshift/memory.md` and `.nightshift/runs/<run-id>/tasks.md` at the start of every step and atomically update them (using `.lock` files + temp-file rename) upon step completion.
- **FR-2.3:** The daemon inside the Omega VM SHALL watch `.nightshift/` for changes and stream real-time file diffs and state transitions to the Web Dashboard over the E2E-encrypted RPC channel.
- **FR-2.4:** If an Omega VM restarts or an agent crashes, the orchestrator SHALL resume from the last committed `tasks.md` and `memory.md` state without losing progress.

### 3.3 Omega VM, Tirion & SonarQube Cloud Execution
- **FR-3.1:** Omega Orchestrator SHALL provision or attach an isolated **Omega VM** running `nightshift-daemon`, clone the target repository, and checkout a clean `nightshift/<run-id>` branch.
- **FR-3.2:** For each coding task in `tasks.md`, Omega SHALL invoke **Tirion** as the coding worker with the task specification and relevant excerpts from `.nightshift/memory.md`.
- **FR-3.3:** After code changes, the daemon SHALL run project build/test commands and trigger a **SonarQube Cloud** analysis.
- **FR-3.4:** **Bounded Auto-Remediation:** If the SonarQube Quality Gate **FAILS**, the system SHALL log the failing issues into `findings.md`, append remediation tasks to `tasks.md`, and retry Tirion up to `maxRetries` (default `3`). If the gate still fails after `maxRetries`, the system SHALL open a **Draft PR** labeled `needs-review` and include partial results in the Morning Report.

### 3.4 Multi-Channel Morning Report & GitHub Integration
- **FR-4.1:** Upon workflow completion (or partial failure/timeout), the Reporter Agent SHALL compile `report.md` containing:
  - Executive summary (status, duration, branches/PRs created)
  - Tasks completed vs. failed (`tasks.md` summary)
  - SonarQube Cloud Quality Gate badge, issues fixed, and coverage delta
  - Key learnings recorded in `memory.md`
  - Direct links to GitHub PRs and the Web Dashboard run replay
- **FR-4.2:** The system SHALL deliver the Morning Report to configured channels:
  - **Discord:** Rich Embeds via Webhook/Bot
  - **Slack:** Block Kit message via Webhook/Bot
  - **GitHub:** Automated Pull Request creation with structured PR body + Issue comments
  - **Email:** HTML/Markdown digest via SMTP/Resend
  - **Web Dashboard:** Interactive Morning Report view with file-state timeline

---

## 4. Non-Functional Requirements

- **NFR-1 Security & Isolation:** All code execution happens inside ephemeral/isolated Omega VMs. Browser-to-daemon RPC traffic uses X25519 + HKDF + AES-256-GCM end-to-end encryption (inherited from `@nightshift/crypto`). Secrets (API keys, webhooks) are injected via VM environment variables and never written to `memory.md` or git commits.
- **NFR-2 Reliability & Idempotency:** File-state writes are atomic; max-retry budgets and wall-clock timeouts prevent runaway overnight loops or excessive token spend.
- **NFR-3 Observability:** Every agent action, shell command, SonarQube scan, and file mutation is logged with timestamps and viewable in the Web Dashboard.
- **NFR-4 Extensibility:** New Wildcard workflow blocks and notification adapters can be added via declarative JSON/TypeScript plugins without modifying the core orchestrator.
- **NFR-5 Performance:** The Web Dashboard UI shall reflect `.nightshift/` state updates within < 500ms over WebRTC/Relay when online, and load full overnight replays in < 2s.

---

## 5. External Interface Requirements

### 5.1 User Interfaces
- **Web Dashboard (`apps/web`):** Adapted from `browcode`'s shadcn/ui + Tailwind + Monaco + xterm layout, adding:
  - Single-Prompt Overnight Launcher
  - Wildcard Workflow Canvas / Builder
  - `.nightshift/` State Inspector (`tasks.md`, `memory.md` live viewer)
  - Morning Report & SonarQube Gate Dashboard

### 5.2 API & Protocol Interfaces
- **JSON-RPC over WebRTC/WebSocket (`packages/protocol`):** Extends `browcode` RPC namespaces (`fs.*`, `git.*`, `pty.*`) with `workflow.*`, `state.*`, `sonarqube.*`, and `report.*`.
- **External APIs:** Future AGI Omega API, Sonar Tirion SDK/CLI, SonarQube Cloud REST API (`/api/qualitygates/project_status`, `/api/issues/search`), GitHub REST/GraphQL API, Discord Webhook API, Slack Incoming Webhook API, SMTP.
