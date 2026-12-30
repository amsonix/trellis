# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.35.0] - 2026-12-29

### Added

- Read-only Trellis Console on IPv4 loopback with live project snapshots,
  task filters, Inbox links, evidence details and expiring process observations.
- Preview-first local task dispatch with explicit confirmation, bounded attempts,
  Codex app-server and DSH headless adapters. Offline fixtures cover handoff and
  failure cases. Actual two-model execution still requires independent receipts.

### Changed

- New approvals and waivers no longer collect OS usernames. Initialization
  audits use project-relative directories without changing the CLI result.
  Git evidence stores the relative path to the checkout root. The library's
  `compact` can explicitly clear selected unsigned absolute worktree paths;
  historical signatures are verified unchanged.

## [0.34.0] - 2026-12-24

### Added

- Requirement review now traces registered decisions through revisions, changes,
  milestones, task dependencies, parent-child context, evidence and project gates.
- `proposal status`, `proposal impact`, `proposal revise` and `proposal extend`
  provide read-only review and developer-confirmed registration for changed
  requirements. `reviewPlan` groups completed work into keep, reverify, regression,
  context checks and conditional reopen candidates.
- CLI and MCP expose the same proposal and impact-review data, including current
  evidence coverage, stale evidence, G5/G6 effects and concrete next commands.

### Fixed

- Completed work is not silently rewritten when a requirement changes. Reopening
  requires a human or coordinator, a reason and a dry-run-capable command.
- Proposal extension registration rechecks the reviewed snapshot, leases, task
  state, scope, exits and dependency graph under the project lock.
- 654 `node:test` cases.

## [0.33.0] - 2026-12-24

### Added

- Gate read surfaces (`next`, `status`, `brief`, `context`, `task show --context`)
  now expose the real `approvers` and the human-only `--waive` command template;
  `brief.task`, `context.tasks.active` and `next --context` carry `milestone` and
  `source` / `effectiveSource`.
- `context.intake` is a read-only guidance object naming the existing backlog,
  record, decision, change and task commands for evaluating out-of-plan
  requirements; no new ledger or blocking check was added.
- `skills/trellis/SKILL.md` documents the G4 new-requirement evaluation and
  human-confirmation flow while keeping in-scope `--parent` / `--follow-up-of`
  work direct.

### Fixed

- `main(argv)` restores `TRELLIS_SESSION` on every exit path, with same-process
  consecutive-call regression tests. `--clear` is advertised consistently in
  `work.finish` and disposition hints; `RESEARCH_REQUIRED_OR_WAIVE` and
  `GATE_BLOCKED` hints give concrete repair commands.
- 580 `node:test` cases.

## [0.32.0] - 2026-12-24

### Added

- **`trellis context [dir] [--role <role>]`** is the single read entry for a
  working session: it aggregates the stage and gate, the `next` candidate set
  with each task's read set, active tasks with their leases and open records,
  open records, held leases, blocking checks and one concrete next command. It
  is a projection of the existing state (`status`, `next`, `brief`,
  `task show --context`) and never writes the ledger; `meta.defaults` reports
  environment-supplied roots and actors.
- **`task finish --clear`** as the CLI alias for `--disposition clear`. It is
  refused together with `--gap` / `--decision` and cannot hide a failed
  verification or an open decision.
- **`task start <T-NNN> --by <role>:<name>`** as the controlled entry into
  execution: it refuses `TASK_NOT_IN_NEXT` unless `next` names the task for the
  role, then runs the ordinary claim (same lease, scope and dependency checks)
  and returns the work package. It adds no state.
- **`TRELLIS_DIR` and `TRELLIS_ACTOR`** input defaults for a missing project
  directory or `--by`. An explicit argument wins, and role / human-only checks
  still run on the resolved value.
- **`init --minimal`**: writes only the artifacts the profile requires, plus
  `README.md`, the entry skill and the `AGENTS.md` pointer; optional artifacts,
  the starter ADR, gate guides and companion skills are deferred and reported.
  Gates stay active (`check` warns, G1 still needs `RESEARCH`), and
  `skill sync --force` / `doc scaffold <ID>` are the catch-up paths.
- **MCP `trellis_context` and `trellis_task_start`**: `context` joins the core
  read set and `task start` the full write surface, so an MCP runtime uses the
  same shapes as the CLI. The core set is 26 tools with writes; the full
  surface is 43.
- **`trellis completion <bash|zsh|fish>`**: shell completion generated from the
  same HELP/SUBCOMMANDS tables the CLI dispatches from, so a new command cannot
  silently be missing from the script.
- **`context --panel`**: a compact terminal panel for the context view
  (stage, gate, candidates, active tasks, records, leases, checks, next
  command); it is the default when stdout is a TTY, and `--json` still wins.
- **Session active task**: `task start --session <id>` binds its task in
  `.trellis/sessions.json`; `task show`, `lease heartbeat` and `task finish` may
  then omit the task id for the actor that started it. The pointer is a
  projection re-validated against the board and lease (a finished, canceled,
  recovered, released, taken-over, expired or other-root entry is ignored), and
  a second task in one session is refused (`SESSION_ACTIVE_TASK`).
- **A2A context projection**: `export --a2a` now carries a derived `context`
  summary (stage, next gate, task counts, open records, held leases), per-task
  `commands` (`show`, `start`, `claim`, `finish`) and any held lease, so an A2A
  runtime uses the same operational shapes as the CLI.

### Changed

- The `--help` listing is grouped by workflow (start here, plan and documents,
  work the board, approve and release, maintain) instead of one flat list;
  every command line is unchanged.
- 571 `node:test` cases.

## [0.31.0] - 2026-12-18

### Added

- **Restored `board strip --column`** as an expert command. 0.30.0 removed it,
  but it is the only way to delete a whole column: `compact --board-only` only
  compacts done rows, and a hand edit can safely drop only optional columns
  (Priority, Created, Parent, Source). It keeps `--dry-run`, the stderr note and
  `meta.expert`; `board stats` is unchanged. `task derive` and
  `task report --state done` remain removed.
- 521 `node:test` cases.

## [0.30.0] - 2026-12-18

### Removed

- **`task report --state done`** (breaking at the CLI and MCP). `task finish` is
  the only completion path on those surfaces; it records the verification run.
  The public library `reportTask` keeps the lower-level operation, including the
  idempotent audit backfill for an already-done row.
- **`board strip --column`** (breaking). `board stats` remains; `compact
  --board-only` is the routine board-cleanup path. Removing a column outright is
  no longer supported.
- Their help pages, subcommand listings, `--column` option, and the
  `meta.deprecated` / `meta.expert` notices are gone.
- 519 `node:test` cases.

## [0.29.0] - 2026-12-18

### Changed

- **Gate read sets live in the gate definition.** The separate `GATE_READS`
  table is merged into `GATE_DEFS[].reads`, so a gate's approvers, artifacts and
  read set are declared once.
- **`report` no longer recounts what `status` already computed.** `progress`
  is projected from `status.gates`/`status.tasks` and `next` is passed through
  unchanged instead of being copied field by field.
- **`NO_TASKS_TO_INTEGRATE`** replaces the G6 use of `TASKS_EMPTY`, which keeps
  its board-level meaning (the task table has no rows). A consumer matching the
  old code at G6 must match the new one.
- **README/README.zh point to SPEC for the exact `Source` grammar** instead of
  restating every reference form; SPEC §7 stays the contract.
- 522 `node:test` cases.

## [0.28.0] - 2026-12-18

### Added

- A documentation test pins the canonical `Source` reference grammar across
  SPEC, README/README.zh, AGENTS, the main skill, the G0-G7 guides and the
  templates (`PROJECT#AC-N`, `RESEARCH#F/Q-N`, `ADR#NNNN`, `ROADMAP#Mx/exit-N`).
  A drifted token such as `PROJECT#A1` or `ADR#1` fails the test; CHANGELOG is
  exempt because it records history.
- 521 `node:test` cases.

## [0.27.0] - 2026-12-18

### Removed

- **`task derive`** (breaking). Use `task add --parent <T-NNN>` for containment
  or `--follow-up-of <T-NNN>` for ordering; both were already the underlying
  implementation. The subcommand, its help page and its deprecation notice are
  gone, and the unknown-subcommand message no longer lists it.
- The follow-up depth hint now points at `task add --parent`.

`task report --state done` and `board strip` were reviewed in the same pass and
kept: the first is the only way to close a task that already has evidence
without fabricating a verification run (and the documented audit backfill for
an already-done row); the second is the only way to remove a board column and
has no replacement. Both stay marked deprecated/expert.

- 519 `node:test` cases.

## [0.26.0] - 2026-12-18

### Changed

- `plan coverage` and `plan trace` now share one `readProjectGraph` loader for
  PROJECT, RESEARCH, ADRs, ROADMAP and TASKS, so the two read surfaces cannot
  drift on which document is read or how a missing one is treated.
- G6/G7 `provenance` stores integration-intent **ids** plus the total instead of
  copying target/state/outcome; `integrations.jsonl` remains the detail.
- 520 `node:test` cases.

## [0.25.0] - 2026-12-18

### Changed

- **One Source reference resolver.** `src/core/refs.mjs` owns the reference
  grammar and resolution rules; `task add/edit`, gate checks, `plan coverage`
  and `plan trace` all use it instead of four separate implementations.
- **One ADR listing.** `listAdrFiles` in `adr.mjs` is shared by artifacts,
  gates, docs, coverage and trace; the duplicated directory scans are gone.
- **`plan coverage --strict` mirrors G3.** It exits `3` on the same gaps G3
  blocks on (uncovered PROJECT acceptance, invalid or duplicate links, and
  uncovered exits of active milestones). Planned milestones remain advisory,
  matching the gate; the non-strict output still lists them.
- `util.listDir` was removed after its last caller moved to the strict helper.
- 520 `node:test` cases.

## [0.24.0] - 2026-12-18

### Added

- **`trellis plan trace`**: a read-only traversal of
  `PROJECT` acceptance → `RESEARCH` question/finding → ADR → `ROADMAP` exit →
  task → evidence. It reports dangling `Source` references, research or ADRs no
  task cites, PROJECT acceptance that reaches no ROADMAP exit, ROADMAP exits
  with no upstream PROJECT link, and orphan tasks. `--strict` exits `3` on a
  break; without it the command always exits `0`. It never writes the project.
- Per-node lists are capped (10) with exact totals, and at most 100 breaks are
  shown, so the payload stays a summary on a large board.
- 519 `node:test` cases.

## [0.23.0] - 2026-12-18

### Changed

- **G6/G7 approvals now point back at the delivery they covered.** A passed G6
  or G7 gate record carries `provenance`: the approved commit, task counts
  (total/done/canceled), evidence counts by verdict, and the most recent 50
  integration intents with their total. G7 also names the G6 approval it
  releases. `status` shows the short commit beside the gate and `--json`
  exposes the pointer; the board and evidence shards at that commit remain the
  detail, so no second ledger or delivery document is created.
- The G6/G7 guides, README/README.zh and SPEC describe the pointer and its
  limits (a snapshot, not a live view; absent on gates approved by older
  versions).
- 512 `node:test` cases.

## [0.22.0] - 2026-12-18

### Changed

- **G2 ADRs are now addressable from the task board.** Tasks can cite an existing
  ADR as `ADR#0001` (the filename number) alongside their roadmap and other
  provenance refs. ADR references are validated at task add/edit, G3/G4 and
  `plan coverage --strict`; `task show --context` includes the referenced ADR
  file in its read set. Decision-adjacent task links remain optional for tasks
  that do not rely on an ADR.
- The G2/G3 guides and README/SPEC explain the `ADR#NNNN` source form. Task rows
  stay the execution contract; there is no separate task-spec document or ledger.
- 507 `node:test` cases.

## [0.21.0] - 2026-12-18

### Changed

- **G1 findings now have stable `F-N` anchors.** The RESEARCH template pairs
  each `F-N` finding with its `Q-N` question; tasks may cite `RESEARCH#F-N`
  (finding) or `RESEARCH#Q-N` (question) in `Source`.
- Source references to research are validated at task add/edit, G4, G3 and
  `plan coverage --strict`. `task show --context` adds RESEARCH.md to the read
  set when a task cites it. Research findings are not forced to create tasks.
- 504 `node:test` cases.

## [0.20.0] - 2026-12-18

### Changed

- **First enforced upstream traceability edge.** G0 `PROJECT` acceptance now uses
  stable `AC-N` IDs; task `Source` can cite `PROJECT#AC-N` alongside its
  `ROADMAP#M.../exit-N`. `plan coverage --strict` and the G3 gate verify every
  numbered project acceptance is linked to a task, and reject unknown IDs or
  duplicate IDs. Existing unnumbered project acceptance remains readable and
  produces a G3 warning for migration.
- The task template's bootstrap row links both its roadmap exit and the two
  starter project acceptance IDs. Task-local `A1/A2` remains distinct and maps
  to evidence via `--proves`.
- No separate task-spec document or ledger was added; the edge lives in existing
  PROJECT, ROADMAP and TASKS artifacts. This closes G0 -> G3/task -> evidence as
  a first slice; G1/G2 decision references and G6/G7 outcome links remain open.
- 499 `node:test` cases.

## [0.19.0] - 2026-12-18

### Changed

- **`status.next` is now a summary, not a second candidate set.** It contains
  `kind`, `needsUser`, `reason`, command/gate metadata and the total ready-task
  count, but no `tasks` cards. Call `next` for the only authorized task
  candidate list. On the realistic 1,400-task payload fixture, `status --json`
  measured 21,075 B,
  down from the recorded 31,976 B baseline (~34% smaller).
- The human status listing and panel now show the ready-task count and point to
  `trellis next`, rather than repeating task IDs/titles already returned by
  `next`.
- **JSON compatibility note:** clients reading `status.next.tasks` must switch
  to calling `next`; the field has been removed. `report.next` remains a
  compact next-action summary.
- 494 `node:test` cases.

## [0.18.0] - 2026-12-18

### Changed

- **MCP default surface is now `core`.** The server exposes 14 read tools by
  default (25 with `TRELLIS_MCP_WRITE=1`) instead of all 41; the remaining
  doc/plan/report/profile/export reads and init/adr/report-save/cancel/recover/
  retract/reindex/compact writes require `TRELLIS_MCP_TOOLSET=full` (alias
  `all`). This keeps the default tool schemas cheap for a host context budget;
  gate approval remains CLI-only.
- README, README.zh and SPEC describe the core default and the full opt-in;
  tests cover the 14/25/41 counts.

## [0.17.0] - 2026-12-18

### Changed

- **Legacy entry points are deprecated at runtime.** `task report --state done`
  and `task derive` still work, but return `meta.deprecated` in the JSON
  envelope and print a warning to stderr pointing to `task finish` and
  `task add --parent` / `--follow-up-of`. `board strip` returns `meta.expert`
  and prints a note pointing to `compact --board-only` for routine cleanup.
- `--help` marks those commands legacy/expert; README and SPEC state the
  canonical entry point table.
- 493 `node:test` cases (new `test/legacy-paths.test.mjs`).

## [0.16.0] - 2026-12-18

### Changed

- **Method-layer subtraction.** The five companion skills are now thin routers
  (5,813 bytes total, down from 13,793): each only says when to use it, which
  guide holds the method, which existing artifact/ledger it writes into and the
  rules that never change. Detailed method prose lives only in the G0–G7
  guides. The main skill is trimmed from 18,628 to 16,724 bytes: its command
  reference is now the main loop plus `trellis help <command>`, and the
  companion list is one sentence instead of a paragraph of duplicated rules.
- **One skill-file manifest.** `state.skill.references` and
  `state.skill.companions` are merged into `state.skill.files` (13 guide and
  companion files). `doctor` reports one family: `SKILL_FILE_OK`,
  `SKILL_FILE_DRIFT`, `SKILL_FILE_MISSING` or `SKILL_FILE_UNTRACKED`. The
  `GUIDE_*` and `COMPANION_*` codes are removed. Existing projects get
  `SKILL_FILE_UNTRACKED` (warn) until `trellis skill sync --force`.
- README names canonical entry points for overlapping paths (`task finish`,
  `task add --parent/--follow-up-of`, `compact --board-only`, `task ask`)
  while keeping the compatibility commands tested.
- A test now guards companion thinness and the main skill size.
- 489 `node:test` cases.

## [0.15.0] - 2026-12-17

### Added

- Four further model-invoked companion skills, installed beside
  `trellis-research`: `trellis-inquiry` (human design-tree/frontier rounds),
  `trellis-domain` (terms, invariants, ADRs), `trellis-review` (G5/G6
  Standards/Spec two-axis review) and `trellis-debug` (red-capable feedback
  loop for bug-fix tasks). Each writes only into existing Trellis artifacts,
  records, evidence or task reports; no companion creates a parallel document.
- `state.skill.companions` now tracks all five skills and `doctor` verifies all
  of them (`COMPANION_OK/DRIFT/MISSING/UNTRACKED`).
- G0–G5/G7 guides point at the relevant companion skills and the existing
  artifact each one writes into.
- 488 `node:test` cases.

## [0.14.0] - 2026-12-17

### Added

- Native model-invoked companion skill `trellis-research`
  (`.agents/skills/trellis-research/SKILL.md`). It runs the G1 research loop
  using the host's own web/search/fetch and subagent tools, writes cited
  findings only into `.trellis/docs/RESEARCH.md`, keeps human decisions in
  global records, forbids recursive research agents, and leaves G1 approval to
  the architect/human.
- Borrowed method guidance now lives in existing guides and maps to existing
  artifacts: G0 scope decisions; G2 domain language, ADR threshold and spikes;
  G3 vertical slices and blocking edges; G5 two-axis review and bug-loop;
  G1 execution; G7 post-release retro. No parallel research document is added.
- `state.skill.companions` tracks the companion skill hash; `doctor` reports
  `COMPANION_OK`, `COMPANION_DRIFT`, `COMPANION_MISSING` or
  `COMPANION_UNTRACKED`.
- 488 `node:test` cases.

### Changed

- `init` and `skill sync` install both the main skill and the research
  companion skill. Refreshing a changed skill bundle requires
  `trellis skill sync --force`.
- Trellis core remains offline/no-LLM; actual web research is performed by the
  host agent, not the MCP server.

## [0.13.0] - 2026-12-17

### Added

- Native G0–G7 method guides under `skills/trellis/references/`, installed
  beside the skill as `.agents/skills/trellis/references/g0-project.md` …
  `g7-release.md`. They cover the questions each artifact answers, evidence and
  source rules, anti-patterns and an approver checklist; they are advisory and
  add no blocking content checks.
- `trellis guide [G0..G7|ARTIFACT] [--json]` prints a guide (aliases include
  `RESEARCH`, `ROADMAP`, `OPERATIONS`, etc.); `trellis_guide` is a read MCP
  tool (also in the core toolset). `brief.guide` names the current stage's
  guide and adds its installed path to `read`.
- Guide hashes are tracked in `state.skill.references`; `doctor` reports
  `GUIDE_OK`, `GUIDE_DRIFT`, `GUIDE_MISSING` or `GUIDE_UNTRACKED`.
- Templates point to their gate guide; `RESEARCH.md` now scaffolds
  `Decision served`, a question map, findings, out-of-scope, risks and a source
  register while keeping the existing required headings.
- 485 `node:test` cases.

### Changed

- `init` installs the guide references and `skill sync` manages them as part of
  the skill; refreshing a changed skill or guide bundle requires `--force`.

## [0.12.2] - 2026-12-17

### Added

- `compact --board-only` compacts only the task board: evidence shards, audit
  rotation and log compaction are untouched. It implies `--board`, works with
  `--dry-run`, and rejects `--archive-retracted` / `--logs-keep`.
- 482 `node:test` cases.

## [0.12.1] - 2026-12-16

### Fixed

- Re-approving or re-waiving a gate without `TRELLIS_SIGNING_KEY` now removes
  any old `proof`; previously the spread record could carry a stale signature.
- Evidence signature verification now matches the trusted key's role against
  `producedBy` (not a missing `approvedBy`).
- `check` only loads evidence for signature verification when at least one
  trusted key exists, avoiding an evidence scan on every status/check.

### Added

- 480 `node:test` cases.

## [0.12.0] - 2026-12-16

### Added

- `compact --board` truncates `done` rows' titles longer than 120 characters
  (full title remains in the archive) and appends each archive to
  `.trellis/reports/board/index.jsonl`; `columns` includes `Title`.
- `report.metrics` adds `staleGateAges` and `oldestStaleApprovalAgeHours`
  (age is measured from the gate's last approval/waiver time).
- 478 `node:test` cases.

## [0.11.0] - 2026-12-16

### Added

- **Evidence signatures**: when `TRELLIS_SIGNING_KEY` is set, `evidence add`
  (including evidence recorded by `task finish`) attaches an Ed25519 `proof`;
  `check` and `doctor` verify signed evidence together with signed gates
  (`SIGNATURE_OK/UNTRUSTED/INVALID`).
- **Waiver default expiry**: a gate waiver without `--until` now defaults to
  `TRELLIS_WAIVER_DEFAULT_DAYS` (30) and records `defaulted: true`; `--permanent`
  is the explicit no-expiry choice. `--until` and `--permanent` cannot be
  combined.
- 476 `node:test` cases.

## [0.10.0] - 2026-12-16

### Added

- **Optional hash task IDs**: `trellis init --task-id-mode hash` stores
  `state.taskIdMode = "hash"` and allocates `T-<8 hex>` IDs (e.g.
  `T-1a2b3c4d`) rather than sequential `T-NNN`; both forms are accepted by
  every command. Default remains sequential for compatibility.
- **Signed approvals and waivers**: when `TRELLIS_SIGNING_KEY` names an Ed25519
  private key (PEM text or path), gate records carry an Ed25519 `proof` and
  `identity.mode = "signed"`. Humans register trusted public keys in
  `.trellis/trust.json` with `trellis trust add --role <role> --key <pem> --by
  human:<name>`; `trellis trust list` shows them. `check`/`doctor` verify
  signatures: `SIGNATURE_OK` pass, `SIGNATURE_UNTRUSTED` warn,
  `SIGNATURE_INVALID` fail, `TRUST_CORRUPT` fail.
- 473 `node:test` cases.

## [0.9.99] - 2026-12-16

### Changed

- `init` and `skill sync` now create the managed `AGENTS.md` pointer by default
  when `AGENTS.md` is absent. An existing `AGENTS.md` is left untouched by
  default (it may be hand-written by the team); `--agents-md` adds or refreshes
  the pointer block inside an existing file without duplicating it.
- 466 `node:test` cases.

## [0.9.98] - 2026-12-16

### Added

- `report.metrics` summarises adoption from `.trellis/audit.jsonl`: task rows
  added, gate approvals/waivers, gate approvals per 100 added task rows, waiver
  ratio, stale gates, digest refreshes and G5 review coverage.
- 465 `node:test` cases.

## [0.9.97] - 2026-12-16

### Added

- **Board compaction**: `compact --board` keeps every task row and graph field,
  moves the prose of `done` rows (acceptance, verification and unknown columns
  such as provenance) into `.trellis/reports/board/T-NNN.md`, and leaves a
  pointer in those cells. Dry-run reports the saving; open rows stay intact.
- **Lease liveness**: `lease heartbeat <T-NNN> --by <holder>` refreshes
  `heartbeatAt`; `lease reap` measures age from it and `lease reap --observe`
  reports `wouldRelease` without changing a lease. `lease status` shows `seen`
  and `STALE` (display only, `TRELLIS_LEASE_TTL_MINUTES`, default 60).
- **Integration intents**: `integration open/list/close` records who is landing
  on a target in `.trellis/integrations.jsonl`; one open intent per target, and
  closing needs a human/coordinator/operator/verifier and an outcome
  (`merged|abandoned`). It makes landing collisions visible; it performs no
  merge.
- **`solo` profile and active `profile.gates`**: `solo` uses only G0, G3, G6,
  G7 and requires PROJECT/ROADMAP/TASKS/VERIFICATION. Inactive gates show
  `skipped`, cannot be approved or waived (`GATE_NOT_IN_PROFILE`), and their
  stage is skipped. `init --empty-tasks` gates on the active gate before G3
  (G2 normally, G0 in solo).
- **Skill tracking and AGENTS pointer**: `init`/`skill sync` store the skill's
  version + sha256 in `state.json`; `doctor` reports `SKILL_OK`,
  `SKILL_DRIFT`, `SKILL_MISSING`, `SKILL_UNTRACKED` or `SKILL_UNREADABLE`.
  `init --agents-md` or `skill sync --agents-md` maintains a short pointer block
  between `<!-- trellis:begin -->` / `<!-- trellis:end -->` in `AGENTS.md`
  without duplicating it or touching other text.
- **MCP core toolset**: `TRELLIS_MCP_TOOLSET=core` exposes 13 read tools (plus
  11 writes with `TRELLIS_MCP_WRITE=1`) instead of the full 40-tool surface.
- **Record task links**: `record add` now requires `--from <T-NNN>`; `--global`
  is the explicit project-level exception. A task id not on the board is
  refused (`RECORD_TASK_UNKNOWN`).

### Changed

- **Plan gate frequency**: G3's TASKS digest is shape-only, so adding tasks
  inside an approved milestone no longer re-opens the plan; a coordinator or
  human `task add` refreshes G3/G4 (`gate.digest.refreshed`), an executor add
  still stales G4. `TASK_SCOPE_OVERLAP` is now a warning; the claim-time lease
  (`LEASE_CONFLICT`) is the hard concurrency check and G4 no longer blocks on
  overlap.
- `SPEC.md`/docs now match the code: lock stale time is 20 s, profile gates are
  documented, a `TASK_SCOPE_OVERLAP` warning and `TASK_SCOPE_OVERLAP` test
  expectations were updated, and `state.schema` gains `skill`.
- 464 `node:test` cases.

## [0.9.96] - 2026-12-15

### Added

- **Change-level loop**: `change add/list/show/archive` stores work in
  `.trellis/changes.jsonl`; `task add --change C-NNN` links tasks, and those
  tasks are excluded from the G3/G4 plan digests (`GATE_CONTENT_DRIFT` vs
  `GATE_STALE` now follows the structure/content split).
- **Numbered acceptance criteria**: `A1: ...; A2: ...`; `done` requires a
  passing evidence item per criterion, `evidence.proves` names the criterion,
  and `task show` prints the coverage.
- **Evidence verification levels**: `asserted` (default), `machine`
  (`--command`/`--exit-code`, also recorded by `task finish`), `independent`
  (reviewer/verifier/human only).
- **Identity and waivers**: approvals record an asserted identity metadata
  block; waivers are objects with `--check`, digest, `--until`; expired waivers
  report `GATE_WAIVER_EXPIRED` and must be decided again.
- **Canonical board root**: a linked git worktree with its own `.trellis` copy
  refuses mutations with `BOARD_NOT_CANONICAL` (use `--dir <main>` or link).

### Changed

- `SPEC.md` now documents the structure/content digest split, change tasks,
  acceptance criteria, evidence levels and waiver expiry.
- 450 `node:test` cases.

## [0.9.95] - 2026-12-15

### Fixed

- The re-entrancy test in `test/lock.test.mjs` deadlocked (hung) instead of
  failing when the fast path was removed. It is bounded to 3 seconds now, so
  that mutation fails the test quickly. Reported mutation results from the
  targeted audit are recorded in `.scratch/quality-summary.md`.
- 432 `node:test` cases.

## [0.9.94] - 2026-12-15

### Fixed

- `test/core-branches.test.mjs` asserted `restore --force` with the same
  expression on both sides (always true). It now checks `root`,
  `restoredFrom` and `project`.

### Added

- `test/lock.test.mjs`: re-entrancy inside one call stack, serialisation of two
  callers, and reclaiming a stale `.trellis/.lock` left by a dead process.
- 432 `node:test` cases; lock branch coverage rose above the previous 61.54%
  low (the lowest is now `src/a2a/server.mjs` 66.67%).

## [0.9.93] - 2026-12-15

### Changed

- `node:fs` importers 6 → **1**: util is the only core module that imports
  `node:fs` now. lock, backup, compact and project use util helpers
  (`openExclusive`, `touch`, `removeFile`, `removeTree`, `copyTree`,
  `writeTextExclusive`, `appendText`, `statIfExists`); store no longer imports
  `node:fs` either.
- AGENTS.md names util as the single filesystem boundary.
- 430 `node:test` cases.

## [0.9.92] - 2026-12-15

### Changed

- Surface reduction: `node:fs` importers 11 → **6** and `store` importers
  10 → **7**. `STATE_DIR`/`AUDIT_FILE` moved to `constants.mjs`, so lease,
  evidence and compact no longer import store; records, reports, evidence,
  lease and doctor now use `util` helpers (`appendDurable`, `readText`,
  `writeText`, `ensureDir`, `statIfExists`, `isWritable`, `listDirStrict`).
- AGENTS.md said only store/evidence/lease touch `.trellis/`; it now names the
  real six `node:fs` importers and points at `npm run health`.
- 430 `node:test` cases; coverage gate ok.

## [0.9.91] - 2026-12-15

### Fixed

- The coverage gate keyed rows by file basename, so `src/a2a/server.mjs` and
  `src/mcp/server.mjs` collapsed into one entry and the report spoke of 41
  modules instead of 42. Rows are now keyed by path and both servers report
  separately.
- 430 `node:test` cases; coverage gate reports 42 modules.

## [0.9.90] - 2026-12-15

### Changed

- Coverage is measured in process. The gate passes `NODE_OPTIONS=--import
  test/disable-child-coverage.mjs`; test-file processes drop `NODE_V8_COVERAGE`
  before spawning the CLI, so the readings come from tests that import
  `src/cli.mjs` and call `main()` themselves. Six suites now use that harness
  (`test/cli-inproc.mjs`): usage errors, human output, branches, arguments,
  records/channels, hint trigger states and the skill loop.
- The measured cli numbers are now stable within about one point instead of
  several: lines 96.4%, branches 85.0%, functions 88.5% (in-process), against
  floors raised to 95/80/85. The gate still runs twice and takes the lower
  value.
- `test/docs-behavior.test.mjs` gained two more behaviour-paired assertions:
  a `done` report needs passing evidence, and a gate approver cannot be the
  producer.
- 430 `node:test` cases.

## [0.9.89] - 2026-12-15

### Changed

- `scripts/coverage-gate.mjs` runs the suite twice and takes the **lower**
  coverage per module. Node's cross-process coverage merge is not stable: the
  same suite reported `cli.mjs` branches between 57% and 63%, and a branch no
  test executes (`scope suggest --apply`) was counted as covered in one run.
  The gate now prints "min of 2 runs"; the floors keep their margin.
- `test/agent-loop.test.mjs` walks the skill's documented loop end to end —
  status → next → claim → evidence add → finish → next — and asserts the skill
  still names those commands.
- 424 `node:test` cases.

## [0.9.88] - 2026-12-15

### Changed

- CLI branch coverage 61.7% → 62.6% (line 97.8%). New tests cover `brief` with
  blocking checks, `claim` printing open/settled records and archived reports,
  `task show` parent/children, the `--ready` filter, and `guard commit --staged`
  outside a git repository.
- 422 `node:test` cases.

## [0.9.87] - 2026-12-15

### Fixed

- `trellis a2a serve` always answered `a2a supports: serve`: `a2a` was missing
  from the list of commands that take a subcommand, so the subcommand was never
  parsed. It works now.

### Changed

- Branch coverage: `text.mjs` 55.8→71.2%, `backup.mjs` 66.7→91.7%,
  `docs.mjs` 56.3→66.7%, `adr.mjs` 68.8→77.1%; `cli.mjs` ~59–61% depending on
  the run. New tests cover clipping/wide characters, front-matter states, ADR
  status updates and role refusals, restore refusals and `--force`, the file
  form of `task add --from`, and the `a2a serve` banner.
- 418 `node:test` cases.

## [0.9.86] - 2026-12-15

### Fixed

- `task claim --dry-run` was advertised in the help but rejected by the flag
  validator, so the branch that prints "would claim" was unreachable. It is
  accepted now.
- `--depends-on -` (0.9.83): covered again by a trigger-state test.

### Changed

- CLI branch coverage 52.3% → **60.9%** (line 97.1%); the `cli.mjs` floor in the
  coverage gate rises from 38 to 50. New tests cover the human printers
  (brief/next/report/task show), guard commit block/observe, claim work package,
  `--from -` via stdin, `--` option terminator and validation errors.
- 412 `node:test` cases.

## [0.9.85] - 2026-12-15

### Changed

- Moved filesystem work out of four domain modules: `gates`, `adr`, `docs` and
  `board` now use `util` helpers (`listDirStrict`, `ensureDir`, `writeText`)
  instead of importing `node:fs`. `exportA2A` takes the loaded state from its
  caller instead of importing `store`. The health ratchet records 11 modules
  importing `node:fs` and 10 importing `store` (was 15 and 11).
- `test/cli-usage.test.mjs`: a matrix of 30 documented usage errors, so those
  CLI branches are exercised; `test/cli-human.test.mjs` covers the human `next`
  output with records; `test/docs-behavior.test.mjs` runs documented behaviour
  (ask does not change status, `next` is capped) and asserts the docs state it.
- CLI branch coverage 52.3% → 51–56% depending on the run (coverage varies with
  test concurrency); the lowest module by branch is now `text.mjs`.
- 403 `node:test` cases.

## [0.9.84] - 2026-12-15

### Added

- `test/hint-trigger-states.test.mjs`: the five hints whose direction was only
  verified by hand now have trigger-state tests — each builds the error, follows
  the hint's action, and asserts the error is cleared (add a pass, retract the
  failed evidence, clear a dependency, fix the board row).

### Changed

- 33 exports that no other module, test or script referenced are no longer
  exported; the health ratchet is now down to zero dead exports.
- 399 `node:test` cases.

## [0.9.83] - 2026-12-15

### Fixed

- `--depends-on -` now clears the dependency list (`-` means "none" on the
  board); before it added a dependency on a task named `-`.
- Five hints that exited non-2 but did not clear their trigger now point at the
  action that does: legacy/invalid statuses say to edit the board row, a failed
  finish says to retract the failed evidence first, and a blocked dependency can
  be cleared with `--depends-on -`.
- AGENTS.md, README.md and README.zh.md no longer say `task ask` blocks the
  task; README.zh.md no longer teaches `<Q-NNN>`. A docs test now covers all
  three files plus the Chinese one.
- Removed a stale test comment claiming `LOCK_UNREADABLE` had no control.
- 395 `node:test` cases.

## [0.9.82] - 2026-12-15

### Fixed

- The ten hints that were complete commands but missed a required flag now name
  it (`--by`, task id, `--run`, `--task`), and `ADR_STATUS_MISSING` names the
  command that actually applies after the manual `## Status` fix. A behavioural
  test runs every hint's command with placeholders filled and fails on exit 2
  (USAGE), so a hint that cannot be executed is now a test failure.
- Corrected two CHANGELOG statements: the dead-export delta is nine test
  contracts, and 0.9.81 did not make all 84 hints runnable (73 did).
- `test/docs-consistency.test.mjs` now asserts the semantic claims the code
  implements: `next` documents its cap and `truncated`, `task ask` leaves the
  task status unchanged, README does not teach `pending`.
- 393 `node:test` cases.

## [0.9.81] - 2026-12-15

### Fixed

- Hints: all 84 now name a `trellis ...` command (27 were only a flag or a
  path); 73 of them execute as written, the other ten still needed flags (fixed
  in 0.9.82); the `ADR_STATUS_MISSING` hint now names the real fix.
  A test requires each hint to name a known command family.
- The ten remaining blocking checks have severity-asserting fixtures, including
  `LOCK_UNREADABLE` (a symlink loop makes `stat` fail with ELOOP) and the five
  parent-chain codes. `LOCK_UNREADABLE` and `TASK_PARENT_SELF` now mutate RED.
- `task answer` printed `T-001 is undefined` (the return lacked `task.status`);
  the CLI usage for `task answer` still said `<Q-NNN>`.
- 391 `node:test` cases.

## [0.9.80] - 2026-12-15

### Changed

- Negative controls now assert severity, not just that a code appears. Round 2
  found 38 blocking checks whose tests passed even when the check was
  downgraded to 'warn'; fixtures now require `fail` or `unavailable`, so a
  downgrade fails the suite. 37 of the 38 are covered; `LOCK_UNREADABLE` needs a
  filesystem fault and is documented instead.
- 385 `node:test` cases.

## [0.9.79] - 2026-12-15

### Changed

- `evidence list` is bounded (200 by default, `--limit` raises it, `--limit 0`
  for all) and reports `total`/`truncated`; the MCP tool takes the same `limit`.
  On a real project 2,041 records was a 1.34 MB default response — the largest
  read payload in the CLI.
- 379 `node:test` cases.

## [0.9.78] - 2026-12-15

### Changed

- `npm run health` ratchets by identity, not by count: the baseline now names
  the 15 modules that import `node:fs` and the 11 that import `store`, so
  moving one out and adding another fails. Dead exports are counted with
  `test/` and `scripts/` as users (44 fell to 33: nine were test contracts, and
  `page.mjs#scopeOf` — added by the previous remediation with a comment claiming
  callers that did not exist — is deleted).
- 378 `node:test` cases.

## [0.9.77] - 2026-12-15

### Fixed

- SPEC/README/HELP agree with the code again: `next` documents its 10-task cap
  and `tasksTotal`/`truncated`; `task report --state pending` is no longer
  described as releasing a lease; README's four `pending` teaching lines and
  `task answer <Q-NNN>` are gone; `record show` is in SUBCOMMANDS and has a help
  page; the duplicate `task:reports` HELP key is removed.
- `test/docs-consistency.test.mjs` now fails on a duplicate HELP key — the
  round-2 assessment found one that the suite did not see.
- 378 `node:test` cases.

### Fixed

- Hints: added the eight missing refusal codes (ADR/BACKUP/MILESTONE families),
  removed eight hints that could never fire (they belonged to check codes), and
  corrected `ALREADY_INITIALIZED` (it suggested `init --force`, which the CLI
  refuses). A test now requires every refusal code in `src/` to have a hint.
- 377 `node:test` cases.

### Fixed

- An invalid `--limit` is a usage error again (`exit 2`); `parseLimit` threw a
  bare Error that the CLI wrapped as `INTERNAL` with a misleading "rerun with
  --json" hint.
- Hints can read their refusal details: `TASK_BEFORE_PLAN` told the agent to
  approve G4 while the refusal it was appended to required G2. It now derives
  the gate from `details.gate`.
- 376 `node:test` cases.

## [0.9.76] - 2026-12-14

### Changed

- Payload bounds are now real. `status` embeds each attention record through
  `clampText` (160 chars) and `next` caps `Acceptance` at 240 chars. On a
  1,400-task board with realistic 3,213-byte rows and 200 open records of
  1,509 bytes, `status --json` fell from 122,723 B to **31,976 B** and `next`
  from 35,597 B to 12,162 B. The ceiling in `test/payload-bounds.test.mjs` is
  now 64 KB / 24 KB, and its fixture uses realistic widths (it used 193-byte
  rows before, which is why the 100 KB claim passed only on a toy board).
- 374 `node:test` cases.

## [0.9.75] - 2026-12-14

### Fixed

- Claiming a task no longer loses its records: the `in_progress` branch of
  `next` now carries `records`, as the `ready` branch already did.
- `task show` reads records through the wide channel (`related`: fromTask or
  named in the text) instead of only `fromTask`, which missed 85.8% of them in
  a real project.
- `status` prints the real open-record count from `health.records`; it read a
  field that does not exist and always said `0 open`.
- 374 `node:test` cases.

## [0.9.74] - 2026-12-14

### Fixed

- `scripts/negative-controls.mjs --run` was never usable: it passed a code
  string where a list of files was expected, and, had that been fixed, it would
  have mutated the working tree while running the suite in an unmutated copy,
  reporting every check as GREEN and leaving `src/` downgraded. It now copies
  the repo per code, overrides severity at runtime inside the copy (so ternary
  sites like `DECISION_OPEN`/`GAP_OPEN` are targeted exactly), and never writes
  to the working tree. The scan also finds all 58 blocking codes (it missed the
  five conditional ones because it read severity as a literal).
- Its parser is unit-tested (`test/negative-controls.test.mjs`).

## [0.9.73] - 2026-12-14

### Added

- `npm run health` / `scripts/health.mjs`: structural checks for the repository
  itself. Import cycles and any `src/core/` dependency on an adapter
  (`src/cli.mjs`, `src/mcp/`, `src/a2a/`) fail; the number of core modules that
  import `node:fs` (15) or `store` (11) and the 44 currently unused exports are
  ratcheted against `scripts/health-baseline.json`, so they can shrink but not
  grow. The assessment found AGENTS.md claimed otherwise and nothing checked it.
- `test/health-structure.test.mjs` runs the same analysis, so `npm test`
  enforces it. Verified by planting a dead export: the suite goes red.
- 369 `node:test` cases.

## [0.9.72] - 2026-12-14

### Changed

- Every one of the 75 refusal codes now carries a next step. `src/core/hints.mjs`
  maps a code to an actionable line (it must contain a backticked command, which
  a test enforces) and `ProtocolError` appends it once, only when the message
  does not already name a step. The assessment found 64 of 86 codes gave no
  guidance at all.
- 367 `node:test` cases.

## [0.9.71] - 2026-12-14

### Added

- `scripts/release-check.mjs` and `src/core/release.mjs`: the release identity
  must agree — `package.json`, `PROTOCOL_VERSION`, the CHANGELOG top entry and,
  when tagged, the git tag. The release workflow runs the strict form, and
  `release-tarball.mjs` now refuses to build a tagged HEAD that disagrees with
  `package.json` instead of warning.
- `npm run check:release` and `npm run check:negatives` for the maintenance
  commands the assessment introduced.
- 363 `node:test` cases.

## [0.9.70] - 2026-12-14

### Fixed

- Documentation no longer contradicts the code: SPEC rule 15 said `task ask`
  moves a task to `pending` two rules after saying the status is unchanged;
  `pending` is gone from the live-status lists; the MCP `task_ask` description
  said the task "becomes blocked" (a retired status) and `task_answer` called
  the id `Q-001`; HELP had a duplicate `task:reports` key printing `undefined`,
  omitted the whole `record` family and `search`, and `help gate` omitted
  `--reason`.
- README lists all 40 MCP tools (it listed 23).
- `test/docs-consistency.test.mjs` asserts that set equality and that every
  family's help page renders, so the drift cannot silently return.
- 359 `node:test` cases.

## [0.9.69] - 2026-12-14

### Changed

- Read commands now answer inside a payload budget. `next` returns at most 10
  tasks (`tasksTotal` / `truncated` say what was cut; `--limit` raises it) and
  `status` returns at most 50 attention items (`attentionTotal`,
  `attentionTruncated`). On a 1,400-task board with 200 open records, `status
  --json` was 1.39 MB and `next` 905 KB; both are now under 100 KB and 60 KB.
- A test builds that board and asserts the budget, so the numbers cannot creep
  back unnoticed.
- 356 `node:test` cases.

## [0.9.68] - 2026-12-14

### Changed

- Pagination and card projection live in `src/core/page.mjs` and are shared by
  CLI and MCP. They had drifted: the CLI task card carried `source` and
  `effectiveSource`, the MCP card did not, and `total` meant different things on
  each surface. A parity test now fails if the shapes diverge.
- 355 `node:test` cases.

## [0.9.67] - 2026-12-14

### Changed

- `scripts/coverage-gate.mjs` enforces per-module floors, not just one
  all-files number: named floors for `cli.mjs`, `project.mjs`, `text.mjs`,
  `docs.mjs`, `records.mjs`, and a default floor for every other module. The
  audit found `cli.mjs` at 36-44% branches while every recent P0 lived in it;
  the all-files figure hid that.
- `mcp/server.mjs` and `a2a/server.mjs` are exempt with a stated reason: their
  work happens in a spawned process, so V8 measures only the import. They are
  covered by the stdio tests.
- 354 `node:test` cases; the gate itself has tests.

## [0.9.66] - 2026-12-14

### Added

- `test/blocking-checks.test.mjs`: negative controls for 53 blocking checks,
  including the nine that no test had ever executed. Every blocking check now
  has a case that makes it fire.
- `scripts/negative-controls.mjs`: lists blocking checks that no test names, and
  with `--run` downgrades each unnamed one to `warn` in a throwaway copy and
  reports whether the suite still passes. The audit that produced the assessment
  was a one-off manuscript; this makes it re-runnable.
- 350 `node:test` cases.

## [0.9.65] - 2026-12-14

### Added

- `test/cli-surfaces.test.mjs`: one pass over every CLI surface (reads included),
  each asserted through the CLI in its human form. It exists because the quality
  assessment found 19 of 62 surfaces had never been invoked that way, and every
  recent P0 lived on one of them. Verified by injecting a fault: `board stats`
  throwing turns the suite red.
- 326 `node:test` cases; line coverage 92.3%.

## [0.9.64] - 2026-12-14

### Fixed

- `next --context` was parsed and never forwarded, so the documented read set
  (`read`, `stage`, `gate`) was always undefined. The skill's batch contract
  depended on it.
- `next --role executor:name` selected nothing: the flag was compared literally
  against `task.role`. The role half is now used, which is the form agents type.
- `next` read `records.jsonl` once per ready task; it now reads once per call.
  On a 1,400-task board in execution that was 154 MB of reads per call.
- `report` ran one `git rev-parse` per done task (1,038 calls, 4.2 s on a real
  board). The head commit is resolved once and passed down.
- 325 `node:test` cases.

## [0.9.63] - 2026-12-14

### Fixed

- `doc show` was dead: the `doc` block began with stale copies of the **task**
  `derive`/`show` handlers, whose `subcommand === 'show'` matched first. It
  reported `TASK_UNKNOWN: task PROJECT is not on the task board`.
- Worse, the same stale copy made `doc derive` a hidden **write** path: a
  command whose help lists `list|show|check|scaffold` appended a task row.
  Both copies are gone; `doc derive` now refuses.
- `search <query>` read its project root from the first positional, so
  `trellis search tenant` scanned a directory named `tenant` and found nothing.
  It takes the root from `--dir` or the current directory only.
- 324 `node:test` cases.

## [0.9.62] - 2026-12-14

### Fixed

- `task list` (the human output, no flags) crashed on every project: the card
  projection of 0.9.60 removed `scope`/`acceptance`/`verification`, and the
  printer still called `.join` on them. Only `--json` was covered by tests, so
  CI stayed green. The printer now follows the payload, and the human path has
  its own tests.
- 322 `node:test` cases.

## [0.9.61] - 2026-12-14

### Changed

- `record list` returns summaries: text and resolution truncated to 160
  characters with `textTruncated`, a 200-record page, and `total`/`truncated` in
  the envelope's `meta`. On a 315-record board: 524 KB → 146 KB. `--full` and
  `--limit 0` restore the old shape. `trellis_record_list` over MCP matches.
- Added the missing MCP `trellis_record_show`; `trellis_record_list` already
  pointed readers at it.
- 320 `node:test` cases.

## [0.9.60] - 2026-12-14

### Changed

- `task list` returns cards by default (id, milestone, title, role, status,
  priority, parent, source, children) instead of every field. On a 1,424-task
  board that is 6.19 MB → 210 KB. `--full` restores the old shape.
- `task list` pages at 200 tasks and reports `total` / `truncated`; `--limit 0`
  asks for everything. `trellis_task_list` over MCP behaves the same.
- 319 `node:test` cases, plus `.scratch/agent-collab-efficiency/acceptance.md`
  with the before/after measurements.

## [0.9.59] - 2026-12-14

### Added

- `test/mcp-wiring.test.mjs`: a static check that every MCP tool reads exactly
  the arguments its schema declares (catches a promised-but-ignored parameter
  and a read-but-undeclared one), plus a full write lifecycle driven only
  through MCP. Verified by planting a dead `ghost` property: the check goes red.
- 318 `node:test` cases.

## [0.9.58] - 2026-12-14

### Added

- `test/cli-wiring.test.mjs` drives every write command through the CLI in one
  lifecycle. It exists because the `task finish` bug (0.9.41-0.9.56) was pure
  wiring and every library-level test passed while the command could never
  succeed. Verified by reverting the fix: the test goes red.
- 316 `node:test` cases.

## [0.9.57] - 2026-12-14

### Fixed

- `task finish` never passed `--disposition`, `--gap` or `--decision` from the
  CLI to the library, so **every** command-line finish failed with
  `TASK_DISPOSITION_REQUIRED` since the requirement was introduced. The MCP tool
  `trellis_task_finish` had the same missing wiring and documented a `pending`
  state that no longer exists. Both are wired and covered by tests at the
  interface layer, which is where the gap was.

### Added

- `task finish --report <text>` / `--report-file <path>` archives the narrative
  report in the same call, removing one more round per task.
- 315 `node:test` cases.

## [0.9.56] - 2026-12-14

### Changed

- `status` computes gate changes once and passes the result to `runChecks` and
  `computeNext` instead of each recomputing them. Every `gateChanges` run
  re-reads each artifact a passed gate depends on, so one `status` used to read
  `ROADMAP` 24 times and `RESEARCH` 11 times. On a 4.4 MB board: 0.90 s → 0.46 s.
- 313 `node:test` cases.

## [0.9.55] - 2026-12-13

### Added

- `status` carries `health`: board bytes/rows/largest row plus `BOARD_LARGE` and
  `ROW_TOO_LARGE` warnings, and record counts with `fromTaskCoverage`. The
  warnings also surface in `attention`, so a board that has quietly grown is
  visible without running `board stats` by hand.
- The `--panel` view gained a board line and now shows the real open-record
  count (it printed 0 because `status` carried no record summary).
- 312 `node:test` cases.

## [0.9.54] - 2026-12-12

### Added

- `board stats` reports the board's bytes, rows, per-column cost and the largest
  row, with `BOARD_LARGE` / `ROW_TOO_LARGE` warnings (thresholds 1 MB / 8 MB and
  1 KB / 8 KB per row).
- `board strip --column <name>` removes one column and reports the bytes saved;
  `--dry-run` leaves the file byte-identical. On a real board an unvalidated
  prose column held 48.7% of the bytes, so one strip took 4.45 MB to 2.27 MB.
- 310 `node:test` cases.

## [0.9.53] - 2026-12-12

### Changed

- `parseTasks` caches on a sha256 of the board's bytes (never on mtime) and
  clones the cached value, so callers keep owning their objects. A `status` on a
  1,422-task / 4.4 MB board drops from 1.22 s to 0.90 s; the repeated-parse term
  is `2 + 10·N` per call.
- 307 `node:test` cases.

## [0.9.52] - 2026-12-12

### Added

- `--session <id>` (or `TRELLIS_SESSION`) stamps every audit and evidence entry
  with the agent session that produced it. Without it a ledger can record what
  happened but never answer "did this session redo the last one" — the question
  every coordination change has to be measured against.
- 305 `node:test` cases.

## [0.9.51] - 2026-12-12

### Changed

- `task claim` returns a work package: acceptance, verification, scope, the
  task's open records and settled conclusions, archived report count, and the
  exact `task finish` command. It used to return only the lease, so the executor
  spent the next turns fetching the same facts one at a time.
- `task finish` validates the disposition **before** spawning the verification
  command. It used to run the whole suite, write a log and record evidence, then
  refuse — the agent paid for a test run it had to repeat.
- 303 `node:test` cases.

## [0.9.50] - 2026-12-12

### Added

- `search <query>` (CLI + `trellis_search` over MCP): dependency-free bigram
  BM25 over records and task titles. It matches Chinese phrases that SQLite
  FTS5's unicode61 tokenizer misses, and needs no index file.
- 300 `node:test` cases.

## [0.9.49] - 2026-12-12

### Added

- `record show <R-NNN>` reads one record (it was documented by the skill but did
  not exist as a subcommand).
- `record list --related <T-NNN>` finds records that only name the task in their
  text: 292 of 309 records in a real board do that, while only 12 carry
  `fromTask`.
- `next` attaches `records.open` and `records.conclusions` to every ready task,
  so a session sees what was already settled without a second call; the human
  output prints them too.
- 299 `node:test` cases.

## [0.9.48] - 2026-12-12

### Fixed

- `trellis evidence show` and `trellis evidence derive` ran the **task**
  handlers: the copy-pasted blocks let `evidence derive` create a task as a
  side effect. They now refuse as unknown evidence subcommands.
- Subcommand lists in HELP and in "unknown subcommand" errors come from one
  table (`SUBCOMMANDS`), so they can no longer drift from the dispatcher.
- `SPEC.md` and `README.md` still described `task decide`, a command deleted in
  0.9.41; the task flow now documents `task finish` and its disposition.
- `task show` printed no records in its human output although the skill told
  agents to read conclusions with `task show --context`; it now prints them,
  plus a report count.

### Changed

- `status --json`: `taskGates` is a count summary (`total/passed/failed/pending`)
  instead of the full per-task map, which grew with every reviewed task (37% of
  the payload at 1,411 tasks). `attentionTotal` is included. On the mote board
  `status` drops from 39,384 to 18,942 bytes.
- MCP: tools carry `annotations`; three read-only tools (`record_list`,
  `task_reports`, `task_report_show`) moved out of the write set; a disabled
  tool returns `isError` instead of `-32601`; `initialize` no longer echoes the
  client's protocol version; responses add `structuredContent`.
- 296 `node:test` cases.

## [0.9.47] - 2026-12-02

### Fixed

- `task report --state done` on an already-done row no longer returns before the
  evidence gate: it re-verifies evidence, releases a stray lease and writes a
  `task.done` audit event. A hand-edited `done` can no longer be laundered.
- `task edit --scope` / `scope apply` refuse to rewrite a Scope cell that carries
  prose (`TASK_SCOPE_PROSE`) instead of silently deleting it; `--force` drops it.
  Non-path Scope entries are also reported by `check` as `TASK_SCOPE_PROSE`.
- `lease release` is idempotent: an already-released lease exits 0 with
  `alreadyReleased: true`, and the no-op is audited (`lease.release.noop`).
- `R-NNN` and `RP-NNN` are recognised as ids by the argument parser, so
  `record resolve R-NNN` no longer treats the id as a project directory.
- `RECORD_UNKNOWN` / `REPORT_UNKNOWN` name the ledger path they searched and
  suggest `--dir`; the record read path has no cache, so a stale index cannot
  make `record list` and `record resolve` disagree.
- Backticks around a Scope entry are stripped, so `` `bench/b.md` `` authorises
  `bench/b.md` instead of matching nothing.
- 292 `node:test` cases.

## [0.9.46] - 2026-11-27

### Added

- `task report-save --file <path>` imports an existing report, stores it under
  `.trellis/reports/<T>/`, and records its sha256; `--text` and `--file` are
  alternatives.
- `trellis skill sync [--force]` refreshes the project skill after a Trellis
  upgrade. It refuses to overwrite a locally edited skill unless forced.
- 285 `node:test` cases.

## [0.9.45] - 2026-11-27

### Added

- Task report archive: `task report-save`, `task reports`, `task report-show`
  with MCP equivalents. Reports live in `.trellis/reports/<T-NNN>/` and are
  indexed in `.trellis/reports/index.jsonl`; `task show` exposes the link.
- Skill: an agent must archive a narrative report before ending a task.
- 282 `node:test` cases.

## [0.9.44] - 2026-11-25

### Added

- `record list --status open|resolved` and `--severity high|medium|low`
  filters (CLI and MCP); `--open` remains shorthand for `--status open`.
- 278 `node:test` cases.

## [0.9.43] - 2026-11-25

### Changed

- Gap and decision lifecycles are now distinct. A task becoming `done`
  automatically resolves every open gap named in its `Source`. A decision
  resolves with `--follow-up required|none`; `required` with no task carrying
  `RECORD#R-NNN` in `Source` fails `G6` (`DECISION_UNFULFILLED`).
- 277 `node:test` cases.

## [0.9.42] - 2026-11-25

### Changed

- `Source` is now a comma-separated list; `RECORD#R-NNN` links a task to the
  decision that produced it. Only `ROADMAP#...` entries count for coverage.
- Skill: a resolved decision must be read and, when it implies work, turned into
  a task with `Source: RECORD#R-NNN,...`. Removed stale `blocked`/`needsUser`/
  `task decide` wording.
- 274 `node:test` cases.

## [0.9.41] - 2026-11-25

### Changed

- `pending`, `review` and `blocked` are retired. `in_progress → done` is direct,
  but `task finish` requires a disposition: `--disposition clear` or
  `--gap` / `--decision` records.
- New `.trellis/records.jsonl` ledger: `record add/list/resolve`; `task ask`
  creates a decision record and no longer blocks the task; `task answer`
  resolves it. Only humans resolve decisions.
- `status`/`report` surface `GAP_OPEN`/`DECISION_OPEN`; `G6` fails on an open
  decision or high-severity gap. `task show` lists records from the task.
- 271 `node:test` cases.

## [0.9.40] - 2026-11-20

### Changed

- `in_progress` can no longer go directly to `done`: `task finish` ends at
  `pending`, and only a human `task decide --decision accept` sets `done` after
  checking evidence.

## [0.9.39] - 2026-11-20

### Added

- `pending`: the single waiting state for a human decision. Enter with
  `task report --state pending --reason ...`; the lease is released. A human
  resolves it with `task decide --decision accept|rework|cancel`; `accept`
  requires passing evidence.
- `status` reports `TASK_PENDING`; `next` does not return pending work as a
  candidate; `task ask` now moves the task to pending.
- `review` and `blocked` are legacy: readable and migratable out, refused for
  new transitions with `TASK_STATE_LEGACY`.
- 271 `node:test` cases.

## [0.9.38] - 2026-11-18

### Added

- `task finish` / `task report done` warns `WORKTREE_REMAINS` when
  `.trellis/worktrees/<task>` still exists.
- The lane recipe now includes mandatory worktree cleanup (`git worktree
  remove`, `git worktree prune`, branch deletion after merge), and the skill
  repeats it.
- 267 `node:test` cases.

## [0.9.37] - 2026-11-18

### Added

- `init --empty-tasks`: no sample task, and a gated board that refuses `task add`
  before G2 (`TASK_BEFORE_PLAN`); a human may override with `--force`.
- Skill bootstrap contract: write one gate's artifact at a time, stop for the
  human gate, and create tasks only at G3 from ROADMAP exit criteria.
- 265 `node:test` cases.

## [0.9.36] - 2026-11-18

### Fixed

- Markdown table rows split on unescaped `|` only. `\|` is cell content, so an
  acceptance containing a pipe no longer shifts status/source columns.
- A row whose cell count differs from the header is `ROW_MISALIGNED` (fail) in
  `check`/`doctor` instead of a silently wrong status.
- `todo -> ready` is a valid transition.
- 263 `node:test` cases.

## [0.9.35] - 2026-11-18

### Changed

- `RESEARCH` is optional in every profile. G1 no longer passes on an empty
  research file: `gate G1 --approve` fails with `RESEARCH_REQUIRED_OR_WAIVE`,
  and a human records the decision with `gate G1 --waive --reason "..."`.
- 261 `node:test` cases.

## [0.9.34] - 2026-11-18

### Fixed

- Flags are scoped to the command that understands them. `task add --dry-run`
  now fails with `USAGE: trellis task add does not take --dry-run` and writes
  nothing; `task report --observe` is refused instead of running the transition.
  Global flags remain `--json`, `--help`, `--version`.
- 260 `node:test` cases.

## [0.9.33] - 2026-11-18

### Added

- `status --panel`: one boxed panel for stage, gates, task counts, checks,
  leases, attention and next. Width is measured in display columns (CJK counts
  as two), markdown decoration is stripped, and `--json` wins when both flags
  are present.
- `help status` now lists its options.
- 257 `node:test` cases.

## [0.9.32] - 2026-11-18

### Documentation

- The skill now states the delegation contract: a host with subagents spawns one
  child per `next.tasks` entry, the parent does not claim, and each child uses a
  unique actor.
- `examples/host-orchestrator.md`: prompt template, DSH mapping and failure
  handling for a delegating host. The `examples/` directory is packaged.

## [0.9.31] - 2026-11-16

### Added

- `task derive <from> --kind child|follow-up`: explicit boundary derivation; a
  child inherits the parent source, a follow-up does not.
- `doc list/show` report `legacyStatus` when an old front-matter `status:` is
  present (still ignored).
- 253 `node:test` cases.

## [0.9.30] - 2026-11-16

### Fixed

- G3 now fails `PLAN_UNCOVERED` for an `active` milestone with uncovered exit
  criteria (planned milestones warn).
- `claim` refuses a parent with open children (`PARENT_HAS_OPEN_CHILDREN`),
  closing the re-claim/lease deadlock.
- `doc list` reports every dependent gate, not just the first, so a stale G4 on
  ROADMAP is no longer hidden by a passed G3.
- `Source` names are validated against known artifacts, not only ROADMAP.
- ADR status transitions follow a matrix; superseded stays terminal.
- `milestone close` warns when exit criteria are still unchecked.
- `next` excludes tasks that conflict with a held lease and reports them under
  `excluded`; `task list` exposes `effectiveSource`.
- 251 `node:test` cases.

## [0.9.29] - 2026-11-16

### Changed

- A task created with `--parent` inherits the parent's `Source` when it has
  none; `--follow-up-of` does not inherit. Attaching an existing task to a
  sourced parent also inherits.
- Coverage resolves `Source` through the parent chain, so source-less children
  of a sourced parent are not orphans; `task show` exposes `effectiveSource`.
- `--source -` explicitly clears a source.
- 250 `node:test` cases.

## [0.9.28] - 2026-11-16

### Added

- Optional `Source` column (`ROADMAP#M2/exit-1`, `PROJECT#Acceptance`, ...),
  validated against the artifact, milestone and exit-criterion index.
- `plan coverage` maps ROADMAP exit criteria to Source tasks; a milestone-level
  source covers all criteria. `--strict` exits 3 on gaps.
- `status` reports `MILESTONE_UNCOVERED` and `TASK_SOURCE_MISSING`; `next` and
  `task show` carry `source`.
- 247 `node:test` cases.

## [0.9.27] - 2026-11-16

### Changed

- Artifacts no longer carry a `status` field; `doc list` projects the gate id,
  gate state and digest staleness instead. A handwritten `status` is ignored.
- Milestones have a declared `**Status:** planned|active|done` line, separate
  from the computed task-based status; `MILESTONE_READY` and
  `MILESTONE_MISMATCH` surface disagreement. `milestone close/reopen` writes the
  declared line and audits it.
- ADR `## Status` is parsed and transitionable: `adr list/status/accept/reject/
  supersede/set-status`; superseded is terminal.
- 247 `node:test` cases.

## [0.9.26] - 2026-11-16

### Added

- `task show <ID> --context`: the task plus its read set (TASKS, PROJECT,
  ROADMAP, VERIFICATION, ARCHITECTURE and the gate brief), milestone,
  parent/children, evidence, leases and claim command.
- `next --context`: the same read set and parent/openChildren fields on every
  candidate.
- MCP `trellis_task_show` and a `context` flag on `trellis_next`.
- 243 `node:test` cases.

## [0.9.25] - 2026-11-16

### Added

- Optional `Parent` column and containment semantics: a child must be inside
  the parent's scope, cannot hang off a `done`/`canceled` parent, depth is at
  most 2, and the parent must have released its lease before spawning.
- A parent cannot be done while an open child exists (`TASK_OPEN_CHILDREN`);
  canceled children warn (`CHILD_CANCELED`). `task cancel --cascade` cancels
  children first.
- `task list` exposes `parent`, `children` and `openChildren` and accepts
  `--children-of`; `next` carries the same fields; `status` reports
  `TASK_OPEN_CHILDREN` / `TASK_PARENT_READY`.
- Parent-child scope overlap is exempt from G4.
- `task add/edit --parent` and MCP `parent`/`cascade`.
- 240 `node:test` cases.

## [0.9.24] - 2026-11-16

### Added

- Optional `Created` date column. `next` treats a missing date as oldest, sorts
  equal-priority tasks by age and returns `ageDays`; `why` includes the age.
- `TRELLIS_MAX_OPEN` caps open tasks (`TASK_BACKLOG_FULL`); only a human may
  `--force`. `TRELLIS_STALE_DAYS` drives `TASK_BACKLOG_STALE`; `status` also
  reports `TASK_BACKLOG_LARGE`.
- An invalid priority is `TASK_PRIORITY_INVALID` and blocks `next` instead of
  being ranked as `medium`.
- The agent skill now states the selection contract: only `next.tasks` may be
  claimed, claim failures re-run `next`, and `task list` is diagnostic only.
- 234 `node:test` cases.

## [0.9.23] - 2026-11-14

### Added

- `doc list`, `doc show`, `doc check` and `doc scaffold`: per-artifact inspection,
  structural validation and template scaffolding (never overwriting).
- `adr new`: allocate the next ADR number, render the template with title/status
  and audit `adr.created`.
- MCP: `trellis_doc_list`, `trellis_doc_show`, `trellis_doc_check`,
  `trellis_adr_new`.
- 229 `node:test` cases.

## [0.9.22] - 2026-11-13

### Fixed

- A task leased by another actor can no longer be pushed into `blocked`; the
  guard is `TASK_LEASE_HELD_BY_OTHER`. The same actor, and `cancel`, still work.
- `task cancel` accepts a `done` task, so revoking a completed row no longer
  requires dropping it to `todo` first.
- `task claim --dry-run` validates role/dependencies/scope/lease conflicts
  without acquiring anything.
- A camelCase option gets a spelling suggestion (`--dependsOn` ->
  `--depends-on`) instead of a bare unknown-option error.
- Evidence whose commit is not HEAD no longer blocks `done`: it is reported as
  `EVIDENCE_STALE_TREE` and ignored; `EVIDENCE_STALE` is raised only when no
  current evidence remains.
- `evidence add --proves` is stored (the CLI accepted it but never passed it).
- 225 `node:test` cases.

## [0.9.21] - 2026-11-12

### Added

- `task report --dry-run`: validate a transition (including evidence and lease
  rules) without writing state, releasing a lease or appending audit.
- `evidence add --supersedes <EV,...>`: a passing replacement can retract stale
  records with an explicit link, instead of a bare manual retract. Restricted to
  human/reviewer/verifier and to the same task.

### Fixed

- `blocked` can return to `todo` or `ready`; it no longer requires a false
  `in_progress` claim to unblock a row.
- 219 `node:test` cases.

## [0.9.20] - 2026-11-10

### Added

- A table-driven help/parser audit: every option named in a usage string must be
  accepted, and every accepted option must be documented (globals excepted).
  It found and fixed the missing `--waive`, `--milestone`, `--follow-up-of`,
  `--id` and `--logs-keep` entries, with negative controls in both directions.
- 215 `node:test` cases.

## [0.9.19] - 2026-11-10

### Fixed

- `next` no longer puts a passed-but-stale plan gate ahead of claimable work:
  execution allowed by G4 returns the ready tasks with a `GATE_STALE`
  attention entry; the stale gate is returned only when no work is claimable.
- `task list --status` validates the closed set; an unknown or empty value is a
  USAGE error instead of an empty success.
- `task list` help names `--status/--role/--ready/--limit`, and `task recover`
  accepts its documented `--to`.
- `task list --json` also returns `items` as an alias for `tasks`.
- 212 `node:test` cases.

## [0.9.18] - 2026-11-05

### Fixed

- `evidence retract` no longer treats the evidence id as the project directory:
  the `evidence` branch resolves the dir from positional 1, and `dirOf` refuses
  id-shaped positionals (`EV-…`, `T-…`, `Q-…`). The documented default (cwd)
  now works without `--dir`.
- `EVIDENCE_UNKNOWN` reports `{ root, shards }` so a wrong directory is
  distinguishable from a missing record.
- 208 `node:test` cases.

## [0.9.17] - 2026-11-05

### Changed

- Reporting `done` now writes an explicit `lease.released` audit event with
  `reason: "task.done"` and `implicit: true` (the lease was already released).
- A regression test covers claim -> evidence -> done -> empty `lease status`.
- 206 `node:test` cases.

## [0.9.16] - 2026-11-05

### Fixed

- `lease status` with a held lease no longer throws `INTERNAL: state is not
  defined`; the loaded state is bound before the printer reads it.
- 205 `node:test` cases.

## [0.9.15] - 2026-11-05

### Fixed

- `next --batch` with fewer ready tasks returns what exists plus
  `batchRequested`/`batchShortfall`, and no longer replaces the active
  `in_progress` fallback with an empty batch.
- 204 `node:test` cases.

## [0.9.14] - 2026-11-05

### Added

- `next --batch <n> [--strategy priority|unblock|oldest]`: a deterministic,
  scope-disjoint batch with `why` per task. `next` remains read-only; the agent
  still claims each task explicitly.
- The agent skill tells agents to select work through `next --batch`, not by
  reading titles.
- 202 `node:test` cases.

## [0.9.13] - 2026-11-05

### Changed

- `done`/`review` can be reopened to `todo` as well as `in_progress`; moving
  `in_progress -> todo` requires that no lease is held.
- `lease` checks for protocol state first, so running it outside a project
  reports UNAVAILABLE instead of a misleading `LEASE_NOT_HELD`.
- 200 `node:test` cases.

## [0.9.12] - 2026-11-05

### Changed

- `lease reap` accepts a coordinator when the holder is an executor and no audit
  event followed the claim; the coordinator must pass `--reason`. `lease status`
  prints an idle time as well as the lease age.
- `EVIDENCE_TREE_DRIFT` only warns for `review`/`done`; HEAD moving under an
  active task in a shared tree is normal.
- The missing-column error says to append the column last, since Trellis reads
  by header name and appending keeps positional readers stable.
- 197 `node:test` cases.

## [0.9.11] - 2026-11-05

### Fixed

- `task edit --priority` on a board whose table has no `priority` column is now
  refused with a USAGE error instead of being audited and discarded. The same
  guard applies to `task add` with a non-default priority.
- 194 `node:test` cases.

## [0.9.10] - 2026-11-05

### Changed

- `done` and `review` can be reopened to `in_progress` by a human or coordinator
  with `--note <reason>`; the reopen is audited and clears the task's G5
  approval.
- Unsatisfied dependencies on a `done` task are a warning, not a refusal;
  dependencies gate `claim`, not closure.
- `next` includes a ready-task `candidate` (marked `blockedBy: <gate>`) while a
  gate is pending.
- 194 `node:test` cases.

## [0.9.9] - 2026-11-05

### Fixed

- Restore the missing 0.9.6–0.9.8 changelog entries. A test now fails when the
  current `package.json` version has no `CHANGELOG.md` section.

## [0.9.8] - 2026-11-05

### Fixed

- `task edit` validates the delta, not the whole board: a pre-existing conflict
  no longer disables the only repair command. Clearing dependencies and
  narrowing scope are always allowed; other edits are refused only when they
  introduce a new blocking check.
- `task edit` accepts `--scope` (CLI and MCP).

## [0.9.7] - 2026-11-05

### Fixed

- `trellis lease reap` now reaches the reaper; the help entry existed but the
  dispatcher had no branch.
- A source-level test fails when a `command:subcommand` help key has no
  dispatcher branch.

## [0.9.6] - 2026-11-05

### Fixed

- Gate digests hash tasks in id order, so moving a completed row between board
  sections no longer makes G3/G4 stale; earlier approvals still compare against
  arrival order and stay valid.
- A status cell may carry a note after the status word (`done — closed by lane`).
- Test cleanup retries Windows `EBUSY`/`EPERM` on temporary directories.

## [0.9.5] - 2026-11-05

### Fixed

- `task claim --paths <a,b>` leases only the named subset of the task scope, so
  one held file no longer blocks a claim that needs a different file.
- A board scope containing a glob or `?`/`[]` is refused at claim time with
  `TASK_SCOPE_INVALID` instead of being accepted and then refused by `guard`.
- `lease reap --older-than <hours> --by human:<name>` releases stale leases.
- The project lock waits 60s instead of 30s, so ten concurrent CLI writers do
  not exhaust the wait on Windows.

## [0.9.4] - 2026-11-05

### Added

- `task add --from <tasks.json>` imports up to 200 tasks through the normal
  validator; import is incremental and stops at the first invalid item.
- 178 tests.

## [0.9.3] - 2026-11-04

### Added

- `task edit` for title, acceptance, verification, dependencies and priority,
  with `task.edited` audit.
- `task list --status/--role/--ready/--limit`.
- `compact --logs-keep <days>` prunes unreferenced `task finish` logs.
- `trellis_task_edit` MCP tool.

### Fixed

- Unknown task statuses surface as `TASK_STATUS_INVALID` in `next` and `claim`.
- Gate digests split structure from content: prose edits warn as
  `GATE_CONTENT_DRIFT`, structural edits still go `GATE_STALE`.

## [0.9.2] - 2026-11-04

### Added

- Evidence records `commit`, `dirty` and `worktree`; `verify` warns with
  `EVIDENCE_TREE_DRIFT` after HEAD moves.
- `task finish --run "<command>"`: run, log under `.trellis/logs/`, record
  evidence, report done only on exit 0.
- `lease status` shows the agent and lease age.
- `trellis_task_finish` MCP tool.

### Fixed

- `finish` runs commands from a batch file on Windows (cmd.exe quote handling).
- The coverage gate runs once on Ubuntu/Node 22.

## [0.9.1] - 2026-11-04

### Added

- `trellis backup --out` / `trellis restore --from [--force]` with a manifest.
- `docs/security-model.md`: trust boundary, handled threats and non-goals.
- Fault-injection tests: corrupt state/leases, read-only `.trellis`, migration
  idempotence.

### Fixed

- Writes and appends fsync files and directories.
- The lock checks the owner PID before stealing a stale lock.
- Release notes carry the tarball sha256; CI adds macOS.

## [0.9.0] - 2026-11-04

### Changed

- **Breaking storage:** evidence moves to per-task shards
  `.trellis/evidence/T-*.jsonl` (schema 3). Older builds refuse schema 3; the
  v2 log migrates lazily on first read and is renamed `.migrated`.
- `compact` folds each shard and archives retracted records.
- Reading one task no longer scans the whole evidence log.

## [0.8.0] - 2026-11-04

### Added

- `a2a serve` HTTP endpoint with an agent card and `tasks/get|list|cancel`;
  `message/send` is refused by design.
- Evidence parsing cache for repeated A2A exports.

## [0.7.0] - 2026-11-04

### Added

- Terminal `canceled` task state via `task cancel`; it does not satisfy
  dependencies and G6 warns with `TASK_CANCELED`.
- Per-task evidence reads and a richer A2A export.

### Fixed

- CI serializes test files on Windows and surfaces the failure tail.

## [0.6.3] - 2026-11-04

### Added

- Per-actor lease cap (`TRELLIS_MAX_LEASES`) and `next --limit`.

## [0.6.2] - 2026-11-04

### Added

- Per-command help, `trellis doctor`, and contract tests for the JSON envelope,
  A2A, MCP and schemas.

## [0.6.1] - 2026-11-04

### Fixed

- `scope suggest` matches the task id as an exact token instead of a
  `git log --grep` substring, so `T-001` no longer picks up `T-0010`; the
  matched commits are shown before `--apply`.

### Added

- MCP now exposes `trellis_task_recover`, `proves` on `trellis_evidence_add`,
  and `archiveRetractedDays` on `trellis_compact`.

### Changed

- The agent skill names `evidence.jsonl` and `leases.archive.jsonl`, and lists
  `--proves`, `--paths` and `task recover`.
- Pushing a `v*` tag runs `release.yml`, which tests, builds the tarball,
  creates the Release when missing and uploads the asset.



### Fixed

- `task claim` checks the actor's role before returning an idempotent lease or
  taking over an orphaned claim; a wrong role is refused instead of receiving
  the existing lease.
- `task report --state done` rechecks dependencies, so a dependency added after
  the claim can no longer be skipped.
- A corrupt middle line in `evidence.jsonl` is reported as `EVIDENCE_CORRUPT`
  instead of being silently dropped; only a torn final line is ignored.
- `compact --dry-run` no longer migrates a legacy `evidence.json`.

### Changed

- State schema is 2. A schema-1 state is upgraded in memory and persisted on
  the next write; older builds refuse schema 2 instead of silently missing the
  JSONL evidence log.
- Text artifacts (including `TASKS.md`) are written through a temporary file and
  rename, matching the JSON ledgers.
- The ledger lock refreshes its timestamp while held, so a slow operation is not
  mistaken for a dead holder.
- 138 `node:test` cases.

## [0.6.0] - 2026-11-04

### Added

- `task claim` takes over an `in_progress` task whose lease no longer exists.
  The takeover keeps the status, passes the usual role and dependency checks,
  and records `task.taken_over`; `TRELLIS_NO_TAKEOVER=1` disables it.
- `task recover <T-NNN> --by human|coordinator --reason ...`: return an
  `in_progress` task with no lease to `ready` or `todo`; refuses while a lease
  is held and records `task.recovered`.
- 131 `node:test` cases.

## [0.5.1] - 2026-11-04

### Added

- `docs/scope-and-parallelism.md` records the decision that scope is the only
  concurrency primitive: no `parallel_ok` declaration; narrow the scope or add a
  dependency for real ordering.
- `scope suggest --apply --by <role>:<name>` writes the suggested file-level
  scope back to the board; it only narrows and records `task.scope.narrowed`.
- 121 `node:test` cases.

## [0.5.0] - 2026-11-04

### Added

- `guard commit --paths <a,b>` checks an explicit path set, so parallel lanes
  sharing one git index no longer block each other.
- `next` returns `alsoReady` when it stops at a gate but execution is still
  possible, instead of hiding the claimable tasks.
- `evidence add --proves "<acceptance clause>"`: optional field naming what the
  evidence is meant to prove.
- `scope suggest --task T-NNN`: proposes a file-level write scope from
  `git log --grep`, without editing the board.
- The missing-state error names the project root and suggests `--dir`,
  `TRELLIS_DIR`, `reindex` and `init`.
- 119 `node:test` cases.

## [0.4.0] - 2026-11-03

### Added

- A `Priority` column (`high`/`medium`/`low`, default `medium`) on the task
  board; `next` orders ready tasks by priority, then id. Old nine-column boards
  keep working and parse as `medium`.
- 116 `node:test` cases.

## [0.3.2] - 2026-11-03

### Fixed

- `--json` output is no longer truncated when stdout is a pipe: the CLI sets
  `process.exitCode` instead of calling `process.exit()`, so Node drains stdout
  before exiting. A 100 KB `task list --json | jq` now parses.
- 113 `node:test` cases.

## [0.3.1] - 2026-11-03

### Fixed

- Two stale plan gates that share artifacts (G3 and G4) no longer deadlock each
  other: only an earlier stale gate blocks a re-approval, so they can be
  re-approved in order. `G5` is ordered after `G4`.
- 112 `node:test` cases.

## [0.3.0] - 2026-11-03

### Added

- `scripts/release-tarball.mjs` and `docs/release.md`: build a pinned tarball and
  install it from a GitHub Release URL while the npm registry is unavailable.
- `export --a2a`: read-only A2A task view with the Trellis fields kept under
  `metadata.trellis`.
- `compact --archive-retracted <days>`: move retracted evidence older than the
  cutoff to `evidence.archive.jsonl`; pass/fail evidence is never archived.
- Chinese `CONTRIBUTING.zh.md`, a Chinese `SPEC.zh.md` reference translation and
  `docs/v0.3.0-plan.md`.

### Fixed

- Windows CI flake: renames retry on `EPERM`/`EBUSY`/`EACCES` and the ledger lock
  waits 30 s (stale after 20 s) instead of 10 s.

### Changed

- Document installing from GitHub (`npm install -g github:amsonix/trellis`,
  `npx github:amsonix/trellis`) until the npm registry publish is possible.

## [0.2.1] - 2026-11-03

### Added

- `compact [--dry-run]`: fold the evidence event log into one `add` line per
  record (retraction state included) and rotate `audit.jsonl` past 5 MB.
- Package renamed to `@amsonix/trellis` for npm publishing (the npm name
  `trellis` is taken).
- 106 `node:test` cases.

## [0.2.0] - 2026-11-03

### Added

- `TRELLIS_AGENT` stamps leases, evidence and audit entries with a worker id for
  attribution (it is not a credential).
- `examples/spec-kit/sync.mjs`: capture a Spec Kit `tasks.md` checklist into the
  task board, idempotently and in order.
- CI now runs on Windows as well as Linux, for Node 20, 22 and 24.
- Evidence is an append-only `evidence.jsonl` event log: `add` appends without
  reading the history, `retract` appends an event, and readers fold by id.
- `leases.json` holds only active leases; released leases move to
  `leases.archive.jsonl`, so the active file stays small.
- Legacy `evidence.json` and oversized `leases.json` are migrated on first read
  (`evidence.json` is renamed to `evidence.json.migrated`).
- 103 `node:test` cases.

## [0.1.1] - 2026-11-03

### Added

- `report [--json]`: gate and task counts plus the gaps — blocking checks, the
  pending gate, blocked tasks, tasks marked done without passing evidence, and
  leases older than 24 hours — with the next command.
- `report` derives per-milestone progress (done / in_progress / todo / empty)
  from the task board without writing status back into `ROADMAP.md`.
- `task add`: validate and append a task row from a requirement or a bug report,
  including the write-scope overlap check, and record `task.added` with the actor.
- Controlled follow-ups (`task add --follow-up-of T-NNN`): same milestone, inside
  the parent scope, at most three children and two levels; they keep G3/G4
  approved so a runtime can continue inside the plan.
- `task ask` / `task answer`: a question blocks the task, is recorded with its
  previous status, and surfaces as `needsUser`; only a human can answer it.
- `next` reports `needsUser` and a `reason`, so a runtime can run every ready
  batch unattended and stop only where a decision is required.
- `evidence retract <EV-id> --reason ...`: a human, reviewer or verifier can
  retire a failed record without deleting it, so a bug can go from a failing
  reproduction to a passing fix.
- Gate digests: a passed gate goes stale when the artifacts it approved change;
  `check` reports `GATE_STALE` and re-approval is the only way to clear it.
- A per-project write lock (`.trellis/.lock`) and atomic JSON writes, so parallel
  claims or evidence records are serialized instead of losing updates.
- Audit entries append to `.trellis/audit.jsonl`; `state.json` keeps the last 200
  so it does not grow with history.
- `TRELLIS_STRICT=1` makes `task claim` refuse before `G4` instead of warning.
- 97 `node:test` cases, including negative controls for every blocking rule.

### Changed

- `G5` now requires `G4`, so a task review cannot precede the plan.
- Gate digests hash normalized content (whitespace-only edits no longer stale a
  gate) and G2 covers `docs/adr/*.md`.
- `check` warns with `TASK_BEFORE_PLAN` when work starts before `G4`.

### Fixed

- Concurrent `task claim` and `evidence add` calls no longer lose updates.

### Not yet

- Measurement guard (shared target / renderer identity).
- File-level write enforcement; the guard is commit-time only.
- DSH / Super-agent integration.
- SQLite, HTTP and multi-host.

## [0.1.0] - 2026-11-03

### Added

- A dependency-free Node.js protocol and CLI for agent-facing project building.
- A fixed `<project>/.trellis/` management directory; `init` can run on
  an existing project and never overwrites existing files.
- An agent skill at `.agents/skills/trellis/SKILL.md`: `init` writes it
  once, and a runtime that reads `.agents/skills/` loads it automatically
  for that project.
- `generic` profile (the default); `--profile` and `--name` are optional.
- Profiles: `web-app`, `library`, `cli`.
- Stages and gates `G0`–`G7`, including the per-task `G5` review.
- Artifact contracts for `PROJECT`, `RESEARCH`, `ARCHITECTURE`, `ROADMAP`,
  `TASKS`, `VERIFICATION`, `OPERATIONS`, `GLOSSARY`, `INVARIANTS` and `ADR`.
- Task table parsing, dependency-cycle detection and write-scope overlap checks.
- Evidence ledger with `pass` / `fail` / `inconclusive`; `done` requires a pass.
- Leases acquired by `task claim`; `guard commit --staged` with `--observe`.
- `lease release <T-NNN> --by <role>:<name>` frees a held lease when a task is
  abandoned, blocked or crashed; the record keeps `releasedAt` and `releasedBy`.
- `status`, `check`, `next`, `gate`, `task`, `evidence`, `verify`, `lease`,
  `guard`, `reindex`, `profile`, `--json` and stable exit codes.
- `brief [--role <role>]`: the current gate, the read/write set, the role's
  prohibitions and the next commands, from the profile, the stage and the role.
- A CI-enforced coverage gate (`npm run coverage`); the thresholds are a floor,
  not a target.
- `SECURITY.md` and issue templates for bug reports and feature requests.
- An MCP server (`bin/trellis-mcp.mjs`): read tools by default, write tools with
  `TRELLIS_MCP_WRITE=1`, no gate approval.

### Fixed

- `examples/agent-brief.md` now points at `trellis brief` instead of describing
  a brief the CLI did not print.

### Not yet

- Measurement guard (shared target / renderer identity).
- File-level write enforcement; the guard is commit-time only.
- DSH / Super-agent integration.
- SQLite, HTTP and multi-host.

[0.1.1]: https://github.com/amsonix/trellis/releases/tag/v0.1.1
[0.1.0]: https://github.com/amsonix/trellis/releases/tag/v0.1.0
[0.3.0]: https://github.com/amsonix/trellis/releases/tag/v0.3.0
[0.3.1]: https://github.com/amsonix/trellis/releases/tag/v0.3.1
[0.3.2]: https://github.com/amsonix/trellis/releases/tag/v0.3.2
[0.4.0]: https://github.com/amsonix/trellis/releases/tag/v0.4.0
[0.5.0]: https://github.com/amsonix/trellis/releases/tag/v0.5.0
[0.5.1]: https://github.com/amsonix/trellis/releases/tag/v0.5.1
[0.6.0]: https://github.com/amsonix/trellis/releases/tag/v0.6.0
[0.6.1]: https://github.com/amsonix/trellis/releases/tag/v0.6.1
[0.6.2]: https://github.com/amsonix/trellis/releases/tag/v0.6.2
[0.6.3]: https://github.com/amsonix/trellis/releases/tag/v0.6.3
[0.7.0]: https://github.com/amsonix/trellis/releases/tag/v0.7.0
[0.8.0]: https://github.com/amsonix/trellis/releases/tag/v0.8.0
[0.9.0]: https://github.com/amsonix/trellis/releases/tag/v0.9.0
[0.9.1]: https://github.com/amsonix/trellis/releases/tag/v0.9.1
[0.9.2]: https://github.com/amsonix/trellis/releases/tag/v0.9.2
[0.9.3]: https://github.com/amsonix/trellis/releases/tag/v0.9.3
[0.9.4]: https://github.com/amsonix/trellis/releases/tag/v0.9.4
[0.9.5]: https://github.com/amsonix/trellis/releases/tag/v0.9.5
[0.9.6]: https://github.com/amsonix/trellis/releases/tag/v0.9.6
[0.9.7]: https://github.com/amsonix/trellis/releases/tag/v0.9.7
[0.9.8]: https://github.com/amsonix/trellis/releases/tag/v0.9.8
[0.9.9]: https://github.com/amsonix/trellis/releases/tag/v0.9.9
[0.9.10]: https://github.com/amsonix/trellis/releases/tag/v0.9.10
[0.9.11]: https://github.com/amsonix/trellis/releases/tag/v0.9.11
[0.9.12]: https://github.com/amsonix/trellis/releases/tag/v0.9.12
[0.9.13]: https://github.com/amsonix/trellis/releases/tag/v0.9.13
[0.9.14]: https://github.com/amsonix/trellis/releases/tag/v0.9.14
[0.9.15]: https://github.com/amsonix/trellis/releases/tag/v0.9.15
[0.9.16]: https://github.com/amsonix/trellis/releases/tag/v0.9.16
[0.9.17]: https://github.com/amsonix/trellis/releases/tag/v0.9.17
[0.9.18]: https://github.com/amsonix/trellis/releases/tag/v0.9.18
[0.9.19]: https://github.com/amsonix/trellis/releases/tag/v0.9.19
[0.9.20]: https://github.com/amsonix/trellis/releases/tag/v0.9.20
[0.9.21]: https://github.com/amsonix/trellis/releases/tag/v0.9.21
[0.9.22]: https://github.com/amsonix/trellis/releases/tag/v0.9.22
[0.9.23]: https://github.com/amsonix/trellis/releases/tag/v0.9.23
[0.9.24]: https://github.com/amsonix/trellis/releases/tag/v0.9.24
[0.9.25]: https://github.com/amsonix/trellis/releases/tag/v0.9.25
[0.9.26]: https://github.com/amsonix/trellis/releases/tag/v0.9.26
[0.9.27]: https://github.com/amsonix/trellis/releases/tag/v0.9.27
[0.9.28]: https://github.com/amsonix/trellis/releases/tag/v0.9.28
[0.9.29]: https://github.com/amsonix/trellis/releases/tag/v0.9.29
[0.9.30]: https://github.com/amsonix/trellis/releases/tag/v0.9.30
[0.9.31]: https://github.com/amsonix/trellis/releases/tag/v0.9.31
[0.9.33]: https://github.com/amsonix/trellis/releases/tag/v0.9.33
[0.9.34]: https://github.com/amsonix/trellis/releases/tag/v0.9.34
[0.9.35]: https://github.com/amsonix/trellis/releases/tag/v0.9.35
[0.9.36]: https://github.com/amsonix/trellis/releases/tag/v0.9.36
[0.9.37]: https://github.com/amsonix/trellis/releases/tag/v0.9.37
[0.9.38]: https://github.com/amsonix/trellis/releases/tag/v0.9.38
[0.9.39]: https://github.com/amsonix/trellis/releases/tag/v0.9.39
[0.9.40]: https://github.com/amsonix/trellis/releases/tag/v0.9.40
[0.9.41]: https://github.com/amsonix/trellis/releases/tag/v0.9.41
[0.9.42]: https://github.com/amsonix/trellis/releases/tag/v0.9.42
[0.9.43]: https://github.com/amsonix/trellis/releases/tag/v0.9.43
[0.9.44]: https://github.com/amsonix/trellis/releases/tag/v0.9.44
[0.9.45]: https://github.com/amsonix/trellis/releases/tag/v0.9.45
[0.9.46]: https://github.com/amsonix/trellis/releases/tag/v0.9.46
[0.9.47]: https://github.com/amsonix/trellis/releases/tag/v0.9.47
[0.9.48]: https://github.com/amsonix/trellis/releases/tag/v0.9.48
[0.9.49]: https://github.com/amsonix/trellis/releases/tag/v0.9.49
[0.9.50]: https://github.com/amsonix/trellis/releases/tag/v0.9.50
[0.9.51]: https://github.com/amsonix/trellis/releases/tag/v0.9.51
[0.9.52]: https://github.com/amsonix/trellis/releases/tag/v0.9.52
[0.9.53]: https://github.com/amsonix/trellis/releases/tag/v0.9.53
[0.9.54]: https://github.com/amsonix/trellis/releases/tag/v0.9.54
[0.9.55]: https://github.com/amsonix/trellis/releases/tag/v0.9.55
[0.9.56]: https://github.com/amsonix/trellis/releases/tag/v0.9.56
[0.9.57]: https://github.com/amsonix/trellis/releases/tag/v0.9.57
[0.9.58]: https://github.com/amsonix/trellis/releases/tag/v0.9.58
[0.9.59]: https://github.com/amsonix/trellis/releases/tag/v0.9.59
[0.9.60]: https://github.com/amsonix/trellis/releases/tag/v0.9.60
[0.9.61]: https://github.com/amsonix/trellis/releases/tag/v0.9.61
[0.9.62]: https://github.com/amsonix/trellis/releases/tag/v0.9.62
[0.9.63]: https://github.com/amsonix/trellis/releases/tag/v0.9.63
[0.9.64]: https://github.com/amsonix/trellis/releases/tag/v0.9.64
[0.9.65]: https://github.com/amsonix/trellis/releases/tag/v0.9.65
[0.9.66]: https://github.com/amsonix/trellis/releases/tag/v0.9.66
[0.9.67]: https://github.com/amsonix/trellis/releases/tag/v0.9.67
[0.9.68]: https://github.com/amsonix/trellis/releases/tag/v0.9.68
[0.9.69]: https://github.com/amsonix/trellis/releases/tag/v0.9.69
[0.9.70]: https://github.com/amsonix/trellis/releases/tag/v0.9.70
[0.9.71]: https://github.com/amsonix/trellis/releases/tag/v0.9.71
[0.9.72]: https://github.com/amsonix/trellis/releases/tag/v0.9.72
[0.9.73]: https://github.com/amsonix/trellis/releases/tag/v0.9.73
[0.9.74]: https://github.com/amsonix/trellis/releases/tag/v0.9.74
[0.9.75]: https://github.com/amsonix/trellis/releases/tag/v0.9.75
[0.9.76]: https://github.com/amsonix/trellis/releases/tag/v0.9.76
[0.9.77]: https://github.com/amsonix/trellis/releases/tag/v0.9.77
[0.9.78]: https://github.com/amsonix/trellis/releases/tag/v0.9.78
[0.9.79]: https://github.com/amsonix/trellis/releases/tag/v0.9.79
[0.9.80]: https://github.com/amsonix/trellis/releases/tag/v0.9.80
[0.9.81]: https://github.com/amsonix/trellis/releases/tag/v0.9.81
[0.9.82]: https://github.com/amsonix/trellis/releases/tag/v0.9.82
[0.9.83]: https://github.com/amsonix/trellis/releases/tag/v0.9.83
[0.9.84]: https://github.com/amsonix/trellis/releases/tag/v0.9.84
[0.9.85]: https://github.com/amsonix/trellis/releases/tag/v0.9.85
[0.9.86]: https://github.com/amsonix/trellis/releases/tag/v0.9.86
[0.9.87]: https://github.com/amsonix/trellis/releases/tag/v0.9.87
[0.9.88]: https://github.com/amsonix/trellis/releases/tag/v0.9.88
[0.9.89]: https://github.com/amsonix/trellis/releases/tag/v0.9.89
[0.9.90]: https://github.com/amsonix/trellis/releases/tag/v0.9.90
[0.9.91]: https://github.com/amsonix/trellis/releases/tag/v0.9.91
[0.9.92]: https://github.com/amsonix/trellis/releases/tag/v0.9.92
[0.9.93]: https://github.com/amsonix/trellis/releases/tag/v0.9.93
[0.9.94]: https://github.com/amsonix/trellis/releases/tag/v0.9.94
[0.9.95]: https://github.com/amsonix/trellis/releases/tag/v0.9.95
[0.9.96]: https://github.com/amsonix/trellis/releases/tag/v0.9.96
[0.9.97]: https://github.com/amsonix/trellis/releases/tag/v0.9.97
[0.9.98]: https://github.com/amsonix/trellis/releases/tag/v0.9.98
[0.9.99]: https://github.com/amsonix/trellis/releases/tag/v0.9.99
[0.10.0]: https://github.com/amsonix/trellis/releases/tag/v0.10.0
[0.11.0]: https://github.com/amsonix/trellis/releases/tag/v0.11.0
[0.12.0]: https://github.com/amsonix/trellis/releases/tag/v0.12.0
[0.12.1]: https://github.com/amsonix/trellis/releases/tag/v0.12.1
[0.12.2]: https://github.com/amsonix/trellis/releases/tag/v0.12.2
[0.13.0]: https://github.com/amsonix/trellis/releases/tag/v0.13.0
[0.14.0]: https://github.com/amsonix/trellis/releases/tag/v0.14.0
[0.15.0]: https://github.com/amsonix/trellis/releases/tag/v0.15.0
[0.16.0]: https://github.com/amsonix/trellis/releases/tag/v0.16.0
[0.17.0]: https://github.com/amsonix/trellis/releases/tag/v0.17.0
[0.18.0]: https://github.com/amsonix/trellis/releases/tag/v0.18.0
[0.19.0]: https://github.com/amsonix/trellis/releases/tag/v0.19.0
[0.20.0]: https://github.com/amsonix/trellis/releases/tag/v0.20.0
[0.21.0]: https://github.com/amsonix/trellis/releases/tag/v0.21.0
[0.22.0]: https://github.com/amsonix/trellis/releases/tag/v0.22.0
[0.23.0]: https://github.com/amsonix/trellis/releases/tag/v0.23.0
[0.24.0]: https://github.com/amsonix/trellis/releases/tag/v0.24.0
[0.25.0]: https://github.com/amsonix/trellis/releases/tag/v0.25.0
[0.26.0]: https://github.com/amsonix/trellis/releases/tag/v0.26.0
[0.27.0]: https://github.com/amsonix/trellis/releases/tag/v0.27.0
[0.28.0]: https://github.com/amsonix/trellis/releases/tag/v0.28.0
[0.29.0]: https://github.com/amsonix/trellis/releases/tag/v0.29.0
[0.30.0]: https://github.com/amsonix/trellis/releases/tag/v0.30.0
[0.31.0]: https://github.com/amsonix/trellis/releases/tag/v0.31.0
[0.32.0]: https://github.com/amsonix/trellis/releases/tag/v0.32.0
[0.33.0]: https://github.com/amsonix/trellis/releases/tag/v0.33.0
