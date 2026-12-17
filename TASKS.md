# NightShift Build Tracker (`TASKS.md`)

> Structure: **Tasks** represent overall components or problems; **Jobs** represent their individual sub-processes.
> Status: `[ ]` Pending | `[/]` In Progress | `[x]` Done | `[!]` Blocked

---

## Task 1: Monorepo & `browcode` Base Scaffolding
- [x] **Job 1.1:** Initialize pnpm + Turborepo workspace (`package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`)
- [x] **Job 1.2:** Port `packages/crypto`, `packages/protocol`, `packages/transport-client`, and `apps/relay` from `E:\Projects\browcode`
- [x] **Job 1.3:** Initialize `.nightshift/memory.md` and `.env.example`

## Task 2: Filesystem-as-State Engine (`packages/workflow-engine`)
- [x] **Job 2.1:** Implement atomic `StateStore` (`.lock` + `.tmp.<pid>` + `fs.rename`)
- [x] **Job 2.2:** Implement dual-layer `.nightshift/memory.md` & `runs/<id>/tasks.md` parsers/writers
- [x] **Job 2.3:** Implement Wildcard DAG Compiler & 4 pre-created workflow templates
- [x] **Job 2.4:** Implement `ClarifierGate` (`adhoc`, `cron_create`, `cron_run`)
- [x] **Job 2.5:** Write unit tests (`vitest`) for `StateStore`, parser, DAG, and `ClarifierGate`

## Task 3: Omega VM, Tirion & SonarQube Cloud Integration (`apps/daemon`)
- [x] **Job 3.1:** Port `apps/daemon` (`fs.*`, `git.*`, `pty.*`) and extend with `workflow.*`, `state.*`, `sonarqube.*`, `report.*` RPCs
- [x] **Job 3.2:** Implement Tirion coding worker adapter & Omega orchestrator loop
- [x] **Job 3.3:** Implement SonarQube Cloud scanner runner & bounded auto-remediation loop (`maxRetries = 3`, Draft PR fallback)
- [x] **Job 3.4:** Add `.nightshift/` file watcher streaming live diffs to `apps/web`

## Task 4: Multi-Channel Morning Reporters (`packages/reporters`)
- [x] **Job 4.1:** Implement `ReportSynthesizer` (`report.md` generator)
- [x] **Job 4.2:** Implement `GitHubAdapter` (PR creation + `needs-review` draft fallback)
- [x] **Job 4.3:** Implement `DiscordAdapter` (Rich Embeds) & `SlackAdapter` (Block Kit)
- [x] **Job 4.4:** Implement `EmailAdapter` (HTML digest via SMTP/Resend)

## Task 5: Web Dashboard & Wildcard Builder (`apps/web`)
- [x] **Job 5.1:** Port `apps/web` shell (shadcn/ui, Monaco, xterm) from `E:\Projects\browcode`
- [x] **Job 5.2:** Build Single-Prompt Launcher + Interactive Clarifier modal
- [x] **Job 5.3:** Build Wildcard Workflow visual DAG builder & cron scheduler
- [x] **Job 5.4:** Build `.nightshift/` State Inspector & Morning Report viewer
