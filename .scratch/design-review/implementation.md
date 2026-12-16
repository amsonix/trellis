# Design review — implementation status (P0–P2)

> 0.12.1 之后的功能设计复评见 [design-review-2/report.md](../design-review-2/report.md)。

Baseline review: `.scratch/design-review/report.md` (v0.9.95, design score 3.4/5).
This file maps the review's recommendations to shipped changes.

## P0 — 0.9.96

| Item | Shipped | Evidence |
|---|---|---|
| Canonical board root | `BOARD_NOT_CANONICAL` on linked worktrees with their own `.trellis`; symlink to main allowed; `init` refuses too | `test/canonical-root.test.mjs` |
| Change-level loop | `change add/list/show/archive` (`.trellis/changes.jsonl`), `task add --change`, G3/G4 digests exclude change tasks; archive requires closed tasks | `test/change-loop.test.mjs` |
| Numbered acceptance criteria | `A1: ...; A2: ...`; `done` requires pass per criterion; `evidence.proves` validates ids; `task show` prints coverage | `test/acceptance-evidence.test.mjs` |
| Evidence verification levels | `asserted` / `machine` (command+exitCode; finish records it) / `independent` (human/reviewer/verifier) | `test/acceptance-evidence.test.mjs` |
| Approval identity + scoped waivers | `identity` metadata (`mode: asserted`, OS user, agent, session); waiver object (check, digest, until, identity); `GATE_WAIVER_EXPIRED` | `test/approval-identity-waiver.test.mjs` |

## P1 — 0.9.97

| Item | Shipped | Evidence |
|---|---|---|
| Gate frequency / risk | G3 TASKS digest shape-only; coordinator/human `task add` refreshes G3/G4; executor add stales G4; `TASK_SCOPE_OVERLAP` warn; claim-time `LEASE_CONFLICT` is the hard check | `test/change-loop.test.mjs`, `test/gates.test.mjs`, `test/task-add.test.mjs` |
| Board compaction | `compact --board` moves `done` row prose and unknown columns to `.trellis/reports/board/T-NNN.md`; keeps every row and graph field; dry-run; idempotent | `test/board-compact.test.mjs` |
| Lease liveness + landing | `lease heartbeat`, `lease reap --observe`, `heartbeatAt`; `lease status` STALE display; `integration open/list/close` with one open intent per target | `test/integration-liveness.test.mjs` |
| Record links | `record add` requires `--from` or explicit `--global`; unknown task refused `RECORD_TASK_UNKNOWN` | `test/records.test.mjs` |

## P2 — 0.9.97

| Item | Shipped | Evidence |
|---|---|---|
| Active `profile.gates` + solo | `profile.gates` enforced; `solo` = G0/G3/G6/G7 with PROJECT/ROADMAP/TASKS/VERIFICATION; inactive gates skipped, `GATE_NOT_IN_PROFILE`; empty board gates on the active pre-G3 gate | `test/solo-profile.test.mjs` |
| Skill tracking + AGENTS pointer | `state.skill` version/sha256; `doctor` `SKILL_OK/DRIFT/MISSING/UNTRACKED/UNREADABLE`; `init`/`skill sync` create AGENTS.md pointer when absent, existing file untouched unless `--agents-md` | `test/skill-agents.test.mjs` |
| MCP budget | `TRELLIS_MCP_TOOLSET=core` = 13 read + 11 write vs 40 full | `test/mcp.test.mjs` |
| Docs alignment | SPEC lock stale 20 s; profiles/gates table; board/lease/integration/record docs; AGENTS/SKILL updates; 464 tests | `npm test`, `npm run coverage`, `npm run health` |

## 0.10.0 (next design step)

- **Optional hash task IDs**: `init --task-id-mode hash` allocates `T-<8 hex>`; default `seq` remains `T-NNN`. `isTaskId` and all ID validators accept both.
- **Signed approvals/waivers**: `TRELLIS_SIGNING_KEY` Ed25519 private key adds `proof` + `identity.mode = signed`; `trust add/list` manages `.trellis/trust.json`; `check`/`doctor` report `SIGNATURE_OK/UNTRUSTED/INVALID` and `TRUST_CORRUPT`.
- 473 tests.

## 0.11.0

- Waivers default to `TRELLIS_WAIVER_DEFAULT_DAYS` (30) with `defaulted: true`; `--permanent` is the explicit no-expiry choice.
- Evidence records are Ed25519-signed when `TRELLIS_SIGNING_KEY` is set and verified by `check`/`doctor` alongside gate records.
- 476 tests.

## 0.12.0

- `compact --board` truncates long done-row titles and indexes archives.
- `report.metrics` adds stale gate approval ages.
- 478 tests.

## Not done in this pass

- ~~Adoption metric in `report`~~ — shipped in 0.9.98: `report.metrics` (gate approvals per 100 task rows, waiver ratio, stale gates, digest refreshes, G5 coverage; stale-lifetime not computed).
- External identity is opt-in: Ed25519 approval/evidence signatures and `.trellis/trust.json` exist, but there is no required-proof policy, actor-bound key, revocation/rotation, or CI attestation integration; the default remains `asserted`.
- Actual merge/landing execution: `integration` records intent only (as designed).
- Real-agent behavior and cross-project measurement remain unmeasured.
- Board compaction now truncates `Title` >120 characters and writes `.trellis/reports/board/index.jsonl` (0.12.0); the full title stays in the archive.
- `mote`'s existing 4 copied worktree boards are not migrated/cleaned; new commands refuse them, but old copies remain until removed.
