# Project & Research Report
## NightShift: Filesystem-as-State Orchestration for Autonomous Overnight Software Engineering

**Authors:** NightShift Team (WeMakeDevs Night Shift Hackathon)  
**Date:** December 16, 2026  
**Tech Stack:** Future AGI Omega, Sonar Tirion, SonarQube Cloud, `browcode` Monorepo (Turborepo + pnpm + E2E Encrypted WebRTC/Relay)

---

## 1. Abstract
Autonomous coding agents routinely fail on long-running, multi-step overnight workflows due to three compounding problems: (1) **context window bloat** from retaining full tool/chat histories, (2) **brittle crash recovery** when a sandbox VM restarts mid-run, and (3) **lack of deterministic quality verification** before opening Pull Requests.  

We present **NightShift**, a unified autonomous overnight engineering platform that pairs a **Wildcard Workflow Builder** with a **Filesystem-as-State Engine (`.nightshift/`)**, running inside isolated **Omega VMs** with **Tirion** as the coding worker and **SonarQube Cloud** as an automated Quality Gate. Rather than storing agent memory and task graphs in ephemeral LLM context windows, NightShift persists all state as structured, human-auditable Markdown and JSON files (`memory.md`, `tasks.md`, `findings.md`, `report.md`) committed directly to the feature branch. We formalize the Filesystem-as-State protocol, detail the bounded auto-remediation loop, and outline an empirical evaluation framework comparing Filesystem-as-State against traditional chat-history-based agent orchestration.

---

## 2. Problem Statement & Motivation
1. **The "Wake Up to Broken Code" Problem:** Unchecked overnight agents often hallucinate fixes, break builds, or introduce security vulnerabilities while the developer sleeps.
2. **Ephemeral Context Degradation:** In standard multi-turn agent loops, passing 50k–150k tokens of prior conversation history increases latency, cost, and "lost-in-the-middle" reasoning errors.
3. **Rigid Pre-Built Scripts vs. Unconstrained Prompts:** Developers want both the simplicity of a *single overnight prompt* and the reliability of *composable, repeatable workflows* (Wildcard Builder).
4. **Zero-Trust Remote Visibility:** Developers need to inspect or replay what happened overnight inside an Omega VM without exposing their workspace or credentials to untrusted relays.

---

## 3. Core Contributions

### 3.1 Dual-Layer Filesystem-as-State Protocol (`.nightshift/`)
Our central research thesis is that **the workspace filesystem is the optimal medium for long-horizon agent state**:
- **Global Layer (`.nightshift/memory.md`):** Accumulates durable repository conventions, build quirks, and historical SonarQube fix patterns across nights.
- **Per-Run Layer (`.nightshift/runs/<run-id>/`):** Holds `manifest.json` (DAG), `tasks.md` (atomic state machine `[ ] -> [/] -> [x] | [!]`), `findings.md` (SonarQube Cloud telemetry), and `report.md` (Morning Report).
- **Why it works:**
  1. **O(1) Context Hydration:** Each Tirion invocation receives only the active task + relevant `memory.md` sections rather than the entire run transcript.
  2. **Deterministic Crash Resumability:** If an Omega VM is preempted or restarts, Omega reads `tasks.md` and resumes from the exact `[/]` or `[ ]` task.
  3. **Git-Native Auditability:** Committing `.nightshift/` to the `nightshift/<run-id>` branch lets reviewers inspect *why* the agent made every decision alongside the code diff.

### 3.2 Wildcard Workflow Builder + Single-Prompt Compiler
NightShift ships with 4 pre-created workflows:
1. **Tech-Debt & SonarQube Auto-Remediation**
2. **Automated Test Generation & Coverage Boost**
3. **Dependency & Security CVE Patching**
4. **Nightly Repo Health Audit & Documentation Sync**

Users can type a single prompt (*"Clean up SonarQube blockers in auth, add tests, and ping me on Discord"*). An adaptive **Clarifier Gate** disambiguates under-specified prompts before execution—asking questions **only at creation time** for cron jobs (preserving zero-touch overnight runs) and **only if needed** for ad-hoc prompts—before the AI Compiler translates the intent into an inspectable YAML/JSON DAG in the Wildcard Builder.

### 3.3 Bounded Quality Gate Remediation (Tirion + SonarQube Cloud)
Every coding task passes through a closed verification loop:
$$\text{Tirion Edit} \rightarrow \text{Local Build/Test} \rightarrow \text{SonarQube Cloud Scan} \rightarrow \begin{cases} \text{Gate OK} & \Rightarrow \text{Commit } \rightarrow \text{Next Task} \\ \text{Gate Fail} & \Rightarrow \text{Log to } \texttt{findings.md} \rightarrow \text{Retry } (\le 3) \end{cases}$$
If `maxRetries` (3) is exhausted, NightShift safely degrades to a **Draft PR** labeled `needs-review` rather than silently failing or pushing broken code.

### 3.4 Multi-Channel Morning Report & `browcode` Control Plane
Adapting `browcode`'s E2E-encrypted WebRTC/Relay architecture (`X25519 + HKDF + AES-256-GCM`), NightShift streams live `.nightshift/` mutations to the Web Dashboard and dispatches rich Morning Reports to **Discord**, **Slack**, **GitHub PRs**, and **Email**.

---

## 4. Research Evaluation Framework & Hypotheses

To validate the Filesystem-as-State architecture for the accompanying research paper, we define four measurable evaluation dimensions comparing **NightShift (Filesystem-as-State)** against a **Baseline (Ephemeral Chat-History Agent)** on 10+ step overnight repository tasks:

| Metric | Definition | Hypothesis (NightShift vs. Baseline) |
| --- | --- | --- |
| **Prompt Token Efficiency** | Mean input tokens per agent step across a 10-task overnight run | **45–65% reduction** due to bounded `memory.md` + `tasks.md` hydration vs. growing chat history |
| **VM Crash Resumability** | % of runs completing cleanly after an injected mid-run Omega VM restart | **~100% resumption** from `tasks.md` checkpoint vs. 0% (full restart) in in-memory baselines |
| **Multi-Agent Handoff Accuracy** | % of downstream tasks (e.g., Test Gen after Refactor) that succeed without repeating prior errors | **Higher accuracy** via structured `memory.md` failure logs and `findings.md` |
| **SonarQube Quality Gate Pass Rate** | % of generated PRs passing SonarQube Cloud Quality Gate on first or bounded-retry pass | **Significant uplift** via deterministic `findings.md` feedback loop (max 3 retries) |

---

## 5. Hackathon Alignment (WeMakeDevs Night Shift)
- **One Simple Prompt -> Autonomous Execution:** Single-Prompt Launcher compiles directly to Wildcard DAGs.
- **Required Stack:** **Omega** (orchestration & isolated VM), **Tirion** (autonomous coding worker), **SonarQube Cloud** (Quality Gate enforcement).
- **Wildcard Idea:** Pre-created workflow catalog + custom DAG composer.
- **Best Morning Report:** Multi-channel delivery (Discord Embeds, Slack Block Kit, GitHub PR summary, Email digest, Web Dashboard replay).

---

## 6. Conclusion & Future Work
NightShift demonstrates that treating the **filesystem as the primary agent state machine** solves context bloat, crash recovery, and auditability simultaneously. Future work includes cross-repository `.nightshift/memory.md` federation, parallel sub-agent worktrees inside Omega VMs, and automated benchmark publication on SWE-bench-style multi-step maintenance tasks.
