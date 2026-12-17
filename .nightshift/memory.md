# Repository Memory (`.nightshift/memory.md`)

## Architecture & Conventions
- Monorepo: pnpm@11.3.0 + Turborepo (`apps/*`, `packages/*`), TypeScript 5.8, Vitest 3.1.
- Control plane & E2E encrypted transport adapted from `E:\Projects\browcode` (`@nightshift/crypto`, `@nightshift/protocol`, `@nightshift/transport-client`, `@nightshift/relay`).
- Dual-layer Filesystem-as-State: global `.nightshift/memory.md` + per-run `.nightshift/runs/<run-id>/` (`manifest.json`, `tasks.md`, `findings.md`, `report.md`).

## Known Quirks & Build Notes
- On Windows PowerShell 5.1, avoid inline JSON quoting in CLI flags; prefer passing file paths.
- `NIGHTSHIFT_MOCK_MODE=true` enables local dry-run testing of Omega, Tirion, SonarQube Cloud, and Reporters without live tokens.

## Historical Remediation Patterns
- (None yet — populated automatically as NightShift runs complete.)
