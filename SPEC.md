# Trellis — Specification

**Status:** draft, version 0.1.0.
**Scope:** a normative protocol for an agent (or a team of agents and humans) to
build a project: stages, artifacts, gates, roles, tasks and evidence.

中文参考译本：[`SPEC.zh.md`](SPEC.zh.md)（英文版为唯一权威）。

This document is the contract. The reference implementation is in `src/`; the
JSON Schemas in `schema/` are the machine-readable subset. Where the code and
this document disagree, this document is the intent and the code is a bug —
unless the section **Implementation status** says a rule is not implemented yet.

---

## 1. Purpose

An agent can write code. The hard part is knowing **what to build, in which
order, with what proof, and when to stop and ask a person**. The protocol makes
those questions explicit and checkable.

It answers five questions at every moment:

| Question | Answer |
|---|---|
| Where am I? | `Project.stage` |
| What must exist now? | `Profile.requiredArtifacts[stage]` |
| What does done mean? | `Acceptance` + `Verification` + `Evidence` + `Gate` |
| What may I write? | `Role` + `Task.scope` + `Mandate` |
| What next, and who approves? | `project next` + `Gate.approvers` |

## 2. Non-goals

- Replacing code review, CI or a human product decision.
- Scheduling arbitrary DAGs across machines.
- Generating architecture content or prose. The protocol checks structure; a
  model or a person writes the content.
- Being a security boundary. A local file can be edited by hand; the guards make
  the default path safe, not impossible to bypass.

## 3. Source of truth

1. **The fixed management directory `<project>/.trellis/` holds the
   artifacts.** `PROJECT.md`, `docs/*.md` and `docs/adr/*.md` inside it are the
   source of truth and are committed with the project.

   A board belongs to the **main checkout** of a repository. A linked git
   worktree that has its own copy of a tracked `.trellis` is not a second
   board: mutating commands refuse with `BOARD_NOT_CANONICAL` unless the
   worktree's `.trellis` is a symlink to the main board. Run with
   `--dir <main>` (or link the directory) so task ids, leases and gate
   approvals have one owner.
2. **The same directory holds the ledger.** `state.json`, `evidence/T-*.jsonl`, `leases.json`, `leases.archive.jsonl` and
   `audit.jsonl` record gates, evidence, active leases, released leases and
   history. The ledger can be
   rebuilt with `reindex` when the artifacts are intact.
3. **A task is a row in `.trellis/docs/TASKS.md`.** A lease is a
   separate record that names the task, the actor and the write domains.
4. **A gate is an approval event**, not a file. It is recorded in the state
   ledger with the approver, time and note. `G6` and `G7` also record a
   `provenance` pointer: the approved commit, task/evidence counts and the
   ids of the recent integration intents (G7 also names the `G6` approval it releases).
   The task board and evidence shards at that commit remain the durable detail;
   `status` exposes the pointer, not a second copy of the ledger.
5. **`init` may run on an existing project.** It creates `.trellis/` and,
   when absent, the agent skill `.agents/skills/trellis/SKILL.md`. It never
   overwrites an existing file — including `README.md`, `TASKS.md` and
   `docs/` — and refuses a non-empty `.trellis/`.

## 4. Stages

```text
intake → discovery → architecture → plan → ready → executing → integrating → releasing → maintained
```

The stage is derived, not stored as an independent field:

- `G7` satisfied → `maintained`
- `G6` satisfied → `releasing`
- `G4` satisfied and every task is `done` → `integrating`
- `G4` satisfied → `executing`
- otherwise the stage of the first unsatisfied gate in `G0..G4`

`G5` is a per-task gate and does not define a project stage.

## 5. Gates

| Gate | Stage | Approvers | Required artifacts | Blocking conditions |
|---|---|---|---|---|
| `G0` Scope | intake | human | `PROJECT` | missing/empty required sections; no acceptance item |
| `G1` Research | discovery | architect, human | `RESEARCH` | missing/empty required sections |
| `G2` Architecture | architecture | architect, human | `ARCHITECTURE` | missing/empty sections; no containers table with `Container`, `Responsibility`, `Interface` |
| `G3` Plan | plan | human | `ROADMAP`, `TASKS`, `VERIFICATION` | missing milestone exit criteria; no task table; missing verification sections |
| `G4` Ready | ready | coordinator, human | — | empty task table; invalid role/status/scope/acceptance/verification; unknown dependency; cycle; concurrent tasks sharing a write domain |
| `G5` Task review | executing | reviewer | — | task not `done`; no passing evidence; failing evidence; inconclusive evidence is not a pass |
| `G6` Integration | integrating | verifier, human | `VERIFICATION` | any task not `done`; any task without passing evidence |
| `G7` Release | releasing | human, operator | `OPERATIONS` (when the profile requires it) | missing/empty deploy/rollback/monitoring/runbook sections |

Rules:

1. A project gate cannot be approved before its predecessor in
   `G0, G1, G2, G3, G4, G6, G7`. `G5` is per task: it is not part of the
   project chain, but it requires `G4`.
2. The approver's role must be in the gate's `approvers`.
3. A gate with a blocking check is refused; the checks are returned in the
   error details.
4. Only a human may **waive** a gate, with a written reason. A waiver is
   recorded and is visible in `status`.
5. A gate cannot be approved twice.
6. An approval records a digest of the artifacts the gate depends on: `PROJECT`
   for G0, `RESEARCH` for G1, `ARCHITECTURE` and `docs/adr/*.md` for G2,
   `ROADMAP`, `TASKS` and `VERIFICATION` for G3, `ROADMAP` and `TASKS` for G4,
   `TASKS` and `VERIFICATION` for G6, `OPERATIONS` for G7.
7. If those artifacts change after approval, the gate is **stale**: `check`
   reports `GATE_STALE`, and any later gate is refused until the stale gate is
   re-approved. Re-approval happens in gate order: an earlier stale gate blocks
   later ones, never the reverse. Re-approval is the only way to clear it; a waiver is explicit and
   no longer goes stale itself, but it can expire. The digest hashes normalized
   content, so line-ending and trailing-whitespace edits do not stale a gate.
8. Table rows split on unescaped `|` only; `\|` is cell content (GFM), so
   acceptance or title text may contain a pipe. A row whose cell count differs
   from the header is `ROW_MISALIGNED` (fail) rather than a silently shifted
   status; `todo -> ready` is a valid transition.
9. Every approval stores a content digest and a structure digest. For `TASKS`
   the structure is the graph fields: id, milestone, role, scope, dependencies,
   parent and source. A change to prose only (title, acceptance, verification)
   is reported as `GATE_CONTENT_DRIFT` (warn) and does not stale the gate;
   claiming or finishing a task does not either. Adding or reshaping a task
   does, except as stated in rule 10.
10. A task whose `Source` includes `CHANGE#C-NNN` belongs to a reviewed change
    and is excluded from the G3/G4 plan digests. New work inside an approved
    change does not require the plan gates to be approved again; G6 still
    covers every task. Changes live in `.trellis/changes.jsonl` (`change add`,
    `change list`, `change show`, `change archive`). Archiving a change requires
    its linked tasks to be done or canceled. G3's TASKS digest is shape-only
    (`TASKS` present); ROADMAP/VERIFICATION changes still stale G3. G4's digest
    still covers the graph fields of non-change tasks, but a coordinator or
    human `task add` refreshes it (`gate.digest.refreshed`).
11. A waiver is an object: the gate, an optional check code, the digest at
    waiver time, the granting identity, a reason, and an `until` date. A waiver
    without `--until` defaults to `TRELLIS_WAIVER_DEFAULT_DAYS` (default 30)
    from now and records `defaulted: true`; `--permanent` is the explicit
    no-expiry choice (`permanent: true`). Once `until` passes the gate stops
    being satisfied, `status` shows `expired`, `check` reports
    `GATE_WAIVER_EXPIRED` (fail), later gates are refused and the gate must be
    approved or waived again.

## 6. Artifacts

Every artifact starts with YAML front-matter:

```yaml
---
id: ARCHITECTURE
project: my-project
stage: architecture
owners: [architect]
version: 1
created: 2026-11-03
---
```

Artifacts have no independent `status` field. Whether an artifact is approved is
projected from its gate: `doc list` reports the gate id, its state and whether its
digest is stale. A hand-written `status:` is ignored.

A milestone's declared state is a line inside its ROADMAP section:

```markdown
## M2 Conversion

**Status:** planned | active | done (date, actor) — note
```

`report` computes `computed` (empty/todo/in_progress/done from tasks) and reads
`declared`; they are never merged. `MILESTONE_READY` (computed done, not declared)
and `MILESTONE_MISMATCH` (declared done, tasks open) are attention items.
`milestone close` requires all tasks closed, writes the declared line and audits
`milestone.closed`; only a human or coordinator may do it.

Then a Markdown body with level-2 sections. The required sections are:

| Artifact | Path | Required sections |
|---|---|---|
| `PROJECT` | `.trellis/PROJECT.md` | Problem, Users, Scope, Non-goals, Constraints, Acceptance |
| `RESEARCH` | `.trellis/docs/RESEARCH.md` | Questions, Prior art, Unknowns, Risks |
| `ARCHITECTURE` | `.trellis/docs/ARCHITECTURE.md` | Context, Containers, Components, Data model, Interfaces, Failure modes, Security, Deployment, Observability, Open questions |
| `ROADMAP` | `.trellis/docs/ROADMAP.md` | at least one `## M...` milestone, each with `Exit criteria` |
| `TASKS` | `.trellis/docs/TASKS.md` | a task table (see §7) |
| `VERIFICATION` | `.trellis/docs/VERIFICATION.md` | Strategy, Oracle, Fixtures, Evidence |
| `OPERATIONS` | `.trellis/docs/OPERATIONS.md` | Deploy, Rollback, Monitoring, Runbook |
| `GLOSSARY` | `.trellis/docs/GLOSSARY.md` | Terms |
| `INVARIANTS` | `.trellis/docs/INVARIANTS.md` | Invariants |

Special checks:

- `PROJECT.Acceptance` contains at least one list item.
- Project acceptance items use stable `AC-N` identifiers when they must be
  traced into the plan. Legacy unnumbered items remain readable and surface as
  a G3 warning until migrated.
- `ARCHITECTURE.Context` contains at least one Mermaid block (warning if not).
- `ARCHITECTURE.Containers` contains a Markdown table with `Container`,
  `Responsibility` and `Interface` columns.
- `.trellis/docs/adr/` contains at least one ADR (warning if not).

### Method guides

Every gate has a shipped reference guide under
`skills/trellis/references/g0-project.md` … `g7-release.md`, installed next to
the skill in `.agents/skills/trellis/references/`. Guides are advisory: they
give the professional questions, source rules, stop conditions, anti-patterns
and approver checklists for the artifact; they do not add blocking content
checks. `trellis guide <G0..G7|artifact>` prints one, `trellis brief` names the
guide for the current stage and adds the installed path to `read` when present.
Guides are the single method source; the main skill and companion skills only
route to them. `state.skill.files` records every installed guide and companion
skill by sha256; `doctor` reports `SKILL_FILE_OK`, `SKILL_FILE_DRIFT`,
`SKILL_FILE_MISSING` or `SKILL_FILE_UNTRACKED`. The researcher at G1 can use the
guide's question map (`Q#`), findings (`F#`) and source register (`S#`);
questions that need a human decision use a global record, not a task (the board
is gated before G3).

Five companion skills are installed beside the main skill, each writing its
results only into existing artifacts or ledgers:

- `trellis-research` (G1) uses the host's web/search/fetch and subagent tools,
  lets one fresh-context background agent answer each independent `desk`
  question without re-invoking research, and writes cited results only into
  `.trellis/docs/RESEARCH.md`; the main session is the single writer. Human
  decisions use global records and only a human resolves them; G1 approval
  remains with the architect or human.
- `trellis-inquiry` runs design-tree/frontier rounds with a human and writes
  resolved choices into the target artifact, leaving unresolved ones as global
  decision records.
- `trellis-domain` sharpens terms and invariants against concrete scenarios and
  the code, writing `GLOSSARY.md`, `INVARIANTS.md`, `ARCHITECTURE.md` and ADRs.
- `trellis-review` reviews G5/G6 on separate Standards and Spec axes and routes
  findings to evidence, records and task reports; it never creates a separate
  review file.
- `trellis-debug` finds a red-capable feedback loop before changing code, uses
  the evidence ledger (including reviewer/verifier retraction) and records the
  root cause in a task report.

They are model-invoked, thin routers that point at the gate guides, and rely on
host tools; Trellis core has no network or LLM. They are tracked in
`state.skill.files` with the guides.
- A rendered diagram or a link that does not resolve is a warning, not a
  failure, until a renderer/link checker is wired in.

## 7. Tasks

`.trellis/docs/TASKS.md` contains exactly one task table with this header:

```text
| ID | Milestone | Title | Role | Scope | Depends on | Acceptance | Verification | Status | Priority |
```

Rules:

1. `ID` is unique. The default sequential mode uses `T-001`; a project
   initialized with `trellis init --task-id-mode hash` allocates
   `T-<8 lowercase hex>` instead (for example `T-1a2b3c4d`). Both forms are
   accepted on existing rows and by every command; hash mode is meant to avoid
   merge collisions between copied boards. `state.taskIdMode` records the
   mode (`seq` default, `hash`).
2. `Milestone` must match a `## M...` section in `ROADMAP.md`.
3. `Role` is one of `human`, `coordinator`, `architect`, `executor`, `reviewer`,
   `verifier`, `operator`.
4. `Status` is one of `todo`, `ready`, `in_progress`, `done`, `canceled`.
   `pending`, `review` and `blocked` are **legacy**: old rows stay readable, but
   no transition may enter them (`TASK_STATE_LEGACY`). They may only move out.
5. `Scope` is a comma-separated list of path prefixes. Backticks around an entry
   are stripped (the board is Markdown), so `` `bench/b.md` `` is the path
   `bench/b.md` and authorises it. An entry that is not a path — it contains
   whitespace or a `#` comment — is reported as `TASK_SCOPE_PROSE` (warn): it
   authorises no file. Rewriting a Scope cell that contains such text is
   refused (`TASK_SCOPE_PROSE`) unless `--force` is given, so `task edit
   --scope` cannot silently delete it. A path is in scope when
   it equals a prefix or starts with `prefix/`. `-` is not allowed. A prefix
   must be relative: `..`, `*`, a leading `/` and backslashes are rejected.
6. `Depends on` is a comma-separated list of task IDs, or `-`.
7. `Acceptance` says what must be true. `Verification` says how it is checked.
8. The dependency graph must be acyclic.
9. Two tasks that may run concurrently (`todo`, `ready` or `in_progress`) that
   share a write domain without a dependency produce `TASK_SCOPE_OVERLAP` as a
   **warning**. Overlap is prevented at claim time by the lease (`LEASE_CONFLICT`,
   and `--paths` narrows a lease); G4 no longer blocks on it. Dependencies stay
   for real ordering. A coordinator (or human) adding a task inside an approved
   plan refreshes the G3/G4 digests; G3 itself is shape-only, so adding rows to
   an existing milestone does not require the plan to be approved again. If an
   executor adds a row, G4 is stale until re-approved.
10. `Priority` is `high`, `medium` or `low`; a missing column or cell means
    `medium`. An unknown value is `TASK_PRIORITY_INVALID`: `next` refuses to
    rank the board instead of silently treating it as `medium`.
11. `Created` is an optional date column (`YYYY-MM-DD`). `next` sorts ready
    tasks by priority, then by age (older first; a missing date is treated as
    the oldest), then by id, and returns `ageDays`. `TRELLIS_STALE_DAYS`
    (default 14) drives `TASK_BACKLOG_STALE`.
12. `TRELLIS_MAX_OPEN` (default 0 = unlimited) caps open tasks
    (`todo/ready/in_progress`). At the cap, `task add` refuses
    with `TASK_BACKLOG_FULL`; only a human may pass `--force`.
13. `Parent` is an optional containment link, distinct from `dependsOn`. A
    child must be inside its parent's scope, may not be parented to a
    `done`/`canceled` task, may not create a cycle, and the chain is at most 2
    deep. A parent holding a lease must release it before spawning a child
    (`PARENT_LEASE_HELD`). A parent cannot be marked `done` while an open child
    exists (`TASK_OPEN_CHILDREN`); canceled children are a warning
    (`CHILD_CANCELED`). Parent-child scope overlap is exempt from the G4 check.
    `task cancel --cascade` cancels open children first.
14. `done` requires at least one `pass` evidence item for the task and no
    `fail` evidence. `inconclusive` is not a pass. Reporting `done` on a row
    that is already `done` re-runs the same evidence gate and writes a
    `task.done` audit event (`idempotent: true`); it never returns silently, so
    a hand-edited row cannot acquire a `done` with no proof and no trace. This
    is also the supported way to backfill the audit trail for an old row that
    already has passing evidence (library surface: the CLI and MCP refuse
    `done` and use `task finish`).
15. New work — a requirement, a bug report, test feedback — is added with
    `task add`, which validates rules 1–9 before appending the row and records
    `task.added` with the actor. Overlapping scope without a dependency is
    refused, so the caller must declare the dependency rather than widen the
    domain.
14. A **follow-up** (`task add --follow-up-of T-NNN`) is execution-time work
    discovered while doing a task: it inherits the parent's milestone, its scope
    must be covered by the parent's scope, it depends on the parent, and it is
    limited to three children per task and two levels deep. A follow-up does not
    make G3/G4 stale — their digests are refreshed and the change is audited as
    `task.followUp` — so a runtime can keep the loop running inside the approved
    plan. Anything else is a normal `task add` and stales the plan gates.
15. A **decision** (`task ask`) records a `decision` record and leaves the task
    status unchanged. Only a human may answer it (`task answer R-NNN
    --follow-up required|none`); the answer is stored on the record. Open
    decisions surface in `status`, `report` and `G6`, and never block a claim.
16. **Records** are the persistent place for gaps and decisions that must not
    be forgotten after a task completes. They live in `.trellis/records.jsonl`
    as an append-only log of `add`/`resolve` events. `task finish` refuses
    without a disposition: `--disposition clear`, or `--gap <text>` /
    `--decision <text>` (which create records). `task ask` creates a `decision`
    record and leaves the task status unchanged; `task answer` resolves it.
    A resolved decision that implies work must create a task whose `Source`
    includes `RECORD#R-NNN`; see rule 20.
20. **Task reports** are narrative accounts archived in
    `.trellis/reports/<T-NNN>/` with an append-only index at
    `.trellis/reports/index.jsonl`. `task report-save <T> --text ...` creates an
    `RP-NNN` report linked to the task; `--file <path>` imports an existing
    Markdown report and records its sha256; `task reports <T>` lists them and
    `task report-show <RP-NNN>` reads one. `skill sync [--force]` refreshes
    `.agents/skills/trellis/SKILL.md` in an existing project; a local edit is
    preserved unless `--force` is given. `--supersedes` replaces a corrected
    report. Reports are human-facing and never count as evidence.
21. `Source` is a comma-separated list of provenance refs. `ROADMAP#Mx/exit-N`
    counts for roadmap `plan coverage`; `PROJECT#AC-N` links a task to a
    numbered G0 acceptance item. G3 and `plan coverage --strict` require every
    numbered project acceptance item to name at least one task Source. A task
    that implements both an acceptance item and a roadmap exit should name both
    refs. `RESEARCH#F-N` links to a G1 finding and `RESEARCH#Q-N` to its question;
    these refs are validated when present, but not every research finding must
    produce a task. `task show --context` includes RESEARCH when the task cites
    it. `ADR#NNNN` links to an existing G2 decision and `task show --context`
    includes that ADR file. `RECORD#R-NNN` is traceability only and never covers
    an exit criterion. `CHANGE#C-NNN` links a task to a change (rule 10). Other
    prefixes name artifacts. Malformed refs are `TASK_SOURCE_INVALID`.
    `plan coverage --strict` exits `3` on the same conditions `G3` blocks on;
    uncovered exits in a `planned` milestone stay advisory, as at the gate.
    Only a human may resolve a decision. `status` raises `GAP_OPEN` /
    `DECISION_OPEN`; `report` lists them as gaps; `G6` fails while a decision is
    open or a high-severity gap is unresolved.
22. Task `Acceptance` may stay free text, or be a list of numbered criteria:
    `A1: build passes; A2: tests pass`. When numbered, `done` requires at least
    one passing evidence (on the current tree) for each criterion and
    `evidence add --proves A1` must name only criteria of that task. A task
    without numbered criteria keeps the old "one passing evidence" rule. The
    CLI prints per-criterion coverage in `task show`.
16. `scope suggest` reads commits whose message contains the task id as an
    exact token and proposes file-level paths inside its current scope. It only edits the board with `--apply --by
    <role>:<name>`, and only to narrow.

Allowed status transitions:

```text
todo        → in_progress | ready
ready       → in_progress
in_progress → done | todo
done        → in_progress | todo        (audited reopen)
```

`task report --state pending|review|blocked` is refused with
`TASK_STATE_LEGACY`. `task finish` is the route to `done`.

`task claim` sets `in_progress` and acquires a lease over the task's scope.
`task start <T-NNN> --by <role>:<name>` is the controlled entry into execution:
it refuses with `TASK_NOT_IN_NEXT` unless `next` names the task for that role,
then performs the same `task claim` (role, dependency, scope and lease checks
unchanged). It adds no active-task field to the task or state ledger; when a
session is set, a convenience pointer is stored in `.trellis/sessions.json` so
that session can omit the repeated task id. The lease is still the lock.
`task finish` runs the verification command, records passing evidence and moves
the task to `done`. It requires a disposition — `--disposition clear`,
`--gap <text>` or `--decision <text>` — so a task cannot close silently without
saying whether it left anything behind. On the CLI `--clear` is an alias for
`--disposition clear` and cannot be combined with `--gap` or `--decision`.
`task report` cannot set `done`; the CLI and MCP refuse it and point at
`task finish` (the public library operation keeps the lower-level path for an
already-`done` audit backfill).

`task cancel <T-NNN> --by human|coordinator --reason ...` closes work that is no
longer needed: it releases the lease, records `task.canceled` and moves the task
to the terminal `canceled` state. A canceled task does not satisfy dependencies,
is never claimable again, and G6 lists it as a warning instead of requiring
evidence.

An `in_progress` task without a lease is reclaimable: `task claim` takes it
over (`task.taken_over`) without rewriting the status, and
`task recover --by human|coordinator --reason ...` returns it to `ready` or
`todo` (`task.recovered`). `TRELLIS_NO_TAKEOVER=1` disables the takeover.

## 8. Evidence

```json
{
  "id": "EV-...",
  "taskId": "T-001",
  "kind": "test | benchmark | review | approval | log | screenshot | doc",
  "uri": "relative/path | https://... | commit-sha",
  "sha256": "optional, computed for an existing local file",
  "verdict": "pass | fail | inconclusive",
  "producedBy": "verifier:ci",
  "producedAt": "2026-11-03T...",
  "note": "optional",
  "proves": "A1,A2 (acceptance criterion ids when the task numbers them)",
  "verificationLevel": "asserted | machine | independent",
  "command": "optional re-runnable command for machine evidence",
  "exitCode": 0,
  "proof": "optional Ed25519 signature when TRELLIS_SIGNING_KEY is set"
}
```

Rules:

- `verificationLevel` defaults to `asserted` (the executor's claim).
  `machine` evidence carries a `command` and `exitCode`; a zero exit must be
  `pass` and a non-zero exit must be `fail`. `independent` evidence must come
  from a reviewer, verifier or human. `task finish` records its verification
  run as `machine` evidence with the command and exit code.
- Evidence is stored in `.trellis/evidence/T-*.jsonl`, one append-only shard per
  task. The legacy single `evidence.jsonl` is migrated on first read:
  `add` and `retract` events are folded by evidence id when read. A corrupt
  line in the middle of the log is an error; only a final line without a
  trailing newline may be ignored as a torn write. An optional
  `proves` field names the acceptance clause the evidence is meant to prove.
  A `uri` that names a local file must stay inside the project; use a URL or a
  commit for external evidence. An evidence record also carries `commit`,
  `dirty` and `worktree` when the project is a git repository. Evidence whose
  recorded commit is not HEAD describes another tree: it is kept and reported
  (`EVIDENCE_STALE_TREE`) but neither proves nor blocks the current tree;
  `EVIDENCE_STALE` is raised when no current evidence remains. `verify` warns
  with `EVIDENCE_TREE_DRIFT` only for a task in `review`/`done`; HEAD moving
  under an active task is normal in a shared tree.
- A local file URI gets a sha256 at add time; a changed file needs new evidence.
- A task cannot be `done` without a `pass` and with any `fail`.
- A gate cannot be approved on a task whose evidence does not verify.
- Evidence is not a claim in a report; it is a checkable record.
- A record can be **retracted** by a human, reviewer or verifier with a written
  reason. The record stays in the ledger marked `retracted` and no longer counts
  toward verification; the producing role cannot retract its own failure. This
  is how a bug goes from a failing reproduction to a passing fix.

## 9. Roles

| Role | May write | May approve | May not |
|---|---|---|---|
| Human | constitution, scope, gates | `G0`, `G1`, `G2`, `G3`, `G4`, `G6`, `G7`, waivers | — |
| Coordinator | project state, task graph | `G4` | product code |
| Architect | architecture, ADRs, roadmap | `G1`, `G2` | product code |
| Executor | code/tests inside a task's scope | — | approve its own gate; edit architecture |
| Reviewer | review comments | `G5` | change the code under review |
| Verifier | evidence | `G5`, `G6` | change the code under test |
| Operator | operations, deploy | `G7` | change product code |

The `--by role:name` string is self-declared. `TRELLIS_AGENT` adds process
attribution to leases, evidence and audit entries; it is not a credential and
grants no access.

`TRELLIS_ACTOR` supplies a default when `--by` is missing. The value is still
self-declared and is validated by the same role checks as an explicit `--by`;
the environment cannot grant a role.

The reference implementation enforces:

- gate approver roles;
- task claim role;
- task status transitions;
- write scope at `task claim` and `guard commit`.

It does **not** yet enforce file-level writes on disk. The guard is a
commit-time check; a writer can still edit a file by hand. That is a known
boundary, not a claim of sandboxing.

### Signed approvals, waivers and evidence

Set `TRELLIS_SIGNING_KEY` to an Ed25519 private key (PEM text or a path to a
PEM file) to sign every gate approval, waiver and evidence record. A gate
record gains `proof: {alg: 'ed25519', keyId, value}` and `identity.mode` is
`signed`; evidence gains `proof`. Without the variable records remain
`asserted` and unsigned. Trusted public keys live in
`.trellis/trust.json` and are added by a human:

```text
trellis trust add --role <role> --key <public-key.pem> --by human:<name>
trellis trust list [dir] [--json]
```

`check` and `doctor` verify the `proof` against a key trusted for the record's
role. To keep read commands cheap, `check` reads evidence signatures only when
at least one trusted key exists; `doctor` always verifies evidence: `SIGNATURE_OK` (pass), `SIGNATURE_UNTRUSTED` (warn; signature present,
key not trusted), `SIGNATURE_INVALID` (fail; tampered or wrong key) and
`TRUST_CORRUPT` (fail; unreadable trust store). Unsigned approvals remain valid
under the asserted model. Only a human may trust a key; the key registry does
not by itself authenticate an actor unless the private key is held separately
from the agent.

## 10. Commands and exit codes

The CLI is the reference integration surface. The JSON envelope is:

```json
{ "ok": true, "command": "status", "data": {} }
{ "ok": false, "command": "gate", "error": { "code": "...", "message": "...", "details": {} } }
```

Exit codes:

| Code | Meaning |
|---|---|
| `0` | success; checks pass; gate approved |
| `2` | usage error |
| `3` | refused; checks fail; gate blocked; evidence missing |
| `4` | unavailable; state missing, unreadable artifact, git failure |

`status`, `context` and `check` never write. `gate`, `task`, `evidence`,
`lease` and `reindex` write the ledger and append an audit entry.

`context` is the single read entry: it projects the stage and gate, the `next`
candidate set with each task's read set, in-progress tasks with their leases and
open records, open records, held leases, blocking checks and one next command.
It is built from the same state as `status`, `next`, `brief` and
`task show --context`; it adds no ledger of its own. `--panel` renders a compact
terminal panel (the default when stdout is a TTY), and `--json` wins over it.

`TRELLIS_DIR` supplies the default project directory when no explicit argument
is given, `TRELLIS_ACTOR` fills a missing `--by`, and `TRELLIS_SESSION` (or
`--session`) names the agent session. These are input defaults, not
permissions: every role, human-only and approval-independence check still runs
on the resolved value, and the JSON envelope reports the defaults used in
`meta.defaults`.

A session may carry one active task. `task start` records it in
`.trellis/sessions.json` when a session is set; `task show`, `lease heartbeat`
and `task finish` then accept an omitted task id for the actor that started it.
The pointer is a projection re-validated against the task board and the lease on
every read: it is ignored after the task is finished, canceled or recovered,
after its lease is released or taken over, after the session expires
(`TRELLIS_SESSION_TTL_MINUTES`, default 720), or under another project root. A
second task in one session is refused (`SESSION_ACTIVE_TASK`), never guessed;
parallel lanes use different sessions. The shortcut only supplies an argument:
claim, scope, lease, role, evidence and approval checks still run.

Every mutating command holds `.trellis/.lock` for the duration of its
read-modify-write, so concurrent processes serialize instead of losing updates;
JSON ledgers are written through a temporary file and renamed. A lock older than
twenty seconds is treated as stale.

Audit entries are appended to `.trellis/audit.jsonl`; `state.json` keeps the most
recent 200 so it does not grow with history. `compact` folds the evidence log into
one record per id, can archive retracted records older than a cutoff, and
rotates the audit stream past 5 MB. `compact --board-only` compacts only the task
board and leaves evidence, audit rotation and logs untouched; it implies
`--board` and rejects `--archive-retracted`/`--logs-keep`. `TRELLIS_STRICT=1` makes `task claim`
refuse before `G4` instead of only warning.

Retired entry points: `task derive` (use `task add --parent <T-NNN>` or
`--follow-up-of <T-NNN>`) and `task report --state done` (use `task finish`)
are no longer CLI or MCP commands. `board strip` remains an expert, destructive
command for removing a whole column and returns `meta.expert`;
`compact --board-only` is the routine board-cleanup path.

`doctor` reports the node version, git availability, state, task table, evidence
log, lease file, lock and write permission (plus skill/guide hashes) without
throwing on a broken project. `guide [G0..G7|ARTIFACT]` reads a shipped method
and review guide; `help <command> [subcommand]` prints per-command usage, and
`completion <bash|zsh|fish>` prints a shell completion script generated from
the same command table (the JSON envelope carries it as `data.script`).

`a2a serve` exposes an HTTP endpoint with an agent card, `tasks/get`,
`tasks/list` and `tasks/cancel` (the last maps to `task cancel`); `message/send`
is not supported because work comes from the plan gates.

`export --a2a` is a read-only projection of the task board onto the A2A task
lifecycle; the Trellis status and fields stay under `metadata.trellis`, and each
task's evidence is projected as A2A `artifacts`. The export also carries a
derived `context` summary (stage, next gate, task counts, open records, held
leases), per-task `commands` (`show`, `start`, `claim`, `finish`) and any held
lease. These are computed on every call, never stored, and the detail stays in
Trellis.

`next` is the loop contract: it returns `kind: "tasks"` with `needsUser: false`
when a batch is ready to run, or `needsUser: true` with a `reason` when a gate,
a task review, a stale approval, a blocked task or a failing check needs a
decision. A runtime may run every `tasks` batch unattended and must stop on
`needsUser: true`.

The `tasks` array is the only candidate set for a runtime. It must not select a
task by reading the board or by recency: claim only from `next.tasks`, and on a
claim failure re-run `next` rather than switching to `task list`. `task list`
is a diagnostic and backlog view, never a selection input. `--batch` is a
candidate set, not a reservation; `claim` is the lock.

`status.next` is only a compact summary (`kind`, `needsUser`, `reason`, command,
gate metadata and total ready-task count); it does not contain task cards and is
not a candidate set. A runtime that needs to act must call `next`.

The array is bounded: `next` returns at most 10 tasks by default (`--limit`
raises it) and reports `tasksTotal` and `truncated` alongside it. A truncated
batch is still the candidate set; re-run `next` after claiming to see the
rest.

## 11. Checks and severity

Every check returns one of:

- `pass` — the rule holds;
- `warn` — the rule is useful but not blocking for this gate;
- `fail` — the gate/command is refused;
- `unavailable` — the state could not be read; **never** treated as a pass.

A check that cannot fail is not a check. The test suite includes negative
controls for each blocking rule.

## 12. Leases (execution constraint)

A lease is a held claim over write domains. Active leases are recorded in
`.trellis/leases.json`; released leases move to `.trellis/leases.archive.jsonl`.

- `task claim` acquires a lease over the task's scope; a conflicting lease
  refuses the claim. `TRELLIS_MAX_LEASES` caps the number of leases one actor
  may hold (`LEASE_LIMIT`).
- `task finish` releases the lease; closing a task always releases it.
- `lease heartbeat <T-NNN> --by <role>:<name>` refreshes the holder's
  `heartbeatAt` (the holder must match the lease actor; wrong holder is
  `LEASE_NOT_HOLDER`). `lease reap` measures age from `heartbeatAt ?? createdAt`;
  `lease reap --observe` reports `wouldRelease` without releasing.
  `TRELLIS_LEASE_TTL_MINUTES` (default 60) only marks `lease status` entries
  `STALE` for display; it never auto-releases a lease.
- `lease release <T-NNN> --by <role>:<name>` releases a held lease without
  completing the task — the recovery path when a task is abandoned or blocked.
  The record keeps `releasedAt` and `releasedBy`. Releasing a lease nobody
  holds is a success (`alreadyReleased: true`) because it is the requested end
  state, and the no-op is audited as `lease.release.noop` so a refused or
  repeated release stays provable.
- `guard commit --task <id> --staged` reads `git diff --cached --name-only` and
  refuses a staged path that is outside the task's scope or covered by another
  task's held lease.
- `--observe` reports `WOULD-BLOCK` and exits 0; use it before turning the guard
  into a real block.
- The lease is advisory to writers who do not run the guard. It is not a kernel
  lock and not a security boundary.
- `integration open --target <ref> --by <role>:<name> [--task <T-NNN>]
  [--commit <sha>] [--note <text>]` records `.trellis/integrations.jsonl`. Only
  one open intent per target is allowed (`INTEGRATION_CONFLICT`); `integration
  list [--open] [--target <ref>]` and `integration close <I-NNN> --by <role>:<name>
  --outcome merged|abandoned [--commit <sha>]` manage it. Closing requires
  human, coordinator, operator or verifier. It makes landing collisions visible
  but performs no merge.

The measurement guard (shared `target/`, renderer identity) is **not**
implemented in this version. It is the next execution-constraint module.

## 13. Profiles

A profile selects required/optional artifacts and the gates that apply.

`--profile` is optional; the default is `generic`.

`init --minimal` writes only the artifacts the profile requires, plus
`README.md`, the entry skill and the `AGENTS.md` pointer. Optional artifacts,
the starter ADR, the gate guides and the companion skills are deferred. It does
not change the profile or its active gates: a deferred optional artifact is a
warning, and a gate that needs one (G1 needs `RESEARCH`) still refuses until it
is written or waived. `skill sync --force` installs the deferred skill files and
`doc scaffold <ID>` the deferred documents.

`init --empty-tasks` writes no sample task and marks the board `gated`: before
the active gate immediately preceding G3 is passed (G2 in the normal profiles,
G0 in `solo`), `task add` is refused with `TASK_BEFORE_PLAN` (a human may override
with `--force`). This is the top-down bootstrap: projects are written one gate at
a time, and tasks are created at G3 from the approved ROADMAP.

`RESEARCH` is optional in every profile: not every project needs discovery.
`gate G1 --approve` still fails when `RESEARCH.md` is missing
(`RESEARCH_REQUIRED_OR_WAIVE`); a human either writes it or records an explicit
decision with `gate G1 --waive --reason "..."`. A waiver satisfies G1 for stage
progression but does not create research content.

| Profile | Required artifacts | Optional |
|---|---|---|
| `generic` | `PROJECT`, `ARCHITECTURE`, `ROADMAP`, `TASKS`, `VERIFICATION` | `RESEARCH`, `OPERATIONS`, `GLOSSARY`, `INVARIANTS` |
| `web-app` | `PROJECT`, `ARCHITECTURE`, `ROADMAP`, `TASKS`, `VERIFICATION`, `OPERATIONS` | `RESEARCH`, `GLOSSARY`, `INVARIANTS` |
| `library` | `PROJECT`, `ARCHITECTURE`, `ROADMAP`, `TASKS`, `VERIFICATION` | `RESEARCH`, `OPERATIONS`, `GLOSSARY`, `INVARIANTS` |
| `cli` | same as `library` | `RESEARCH`, `OPERATIONS`, `GLOSSARY`, `INVARIANTS` |
| `solo` | `PROJECT`, `ROADMAP`, `TASKS`, `VERIFICATION` | `RESEARCH`, `ARCHITECTURE`, `OPERATIONS`, `GLOSSARY`, `INVARIANTS` |

Each profile also names its active `gates`. `generic`, `web-app`, `library` and
`cli` use G0–G7; `solo` uses **G0, G3, G6 and G7** only (research, architecture,
ready and per-task review are skipped). A gate not in `profile.gates` reports
`skipped` in `status`, cannot be approved or waived (`GATE_NOT_IN_PROFILE`), and
its stage is skipped. `RESEARCH` and `ARCHITECTURE` remain optional artifacts.

A profile is data, not code. Add a profile by adding an entry in
`src/core/profiles.mjs`; add a template only when the profile needs a new
artifact.

## 14. Invariants

1. Files are the source of truth; the ledger is an index.
2. No task is `done` without passing evidence.
3. No gate is approved by a role that produced the work.
4. No two concurrent claims hold the same write domain: the lease, not the task
   graph check, enforces this at claim time.
5. A gate cannot be approved out of order.
6. `unavailable` is never a pass.
7. Every write command appends an audit entry.
8. `check` and `status` do not mutate the project.

## 15. Implementation status

Implemented through `0.2.x`:

- `init` on a new or existing project; it creates a fixed
  `<project>/.trellis/`, writes the agent skill once, and never overwrites
  existing files;
- `generic` (default), `web-app`, `library`, `cli` and `solo` profiles, including active `profile.gates`;
- artifact existence, front-matter, required-section and special checks;
- task table parsing, graph validation, scope-overlap check, status transitions,
  `task add` with the same validation, controlled follow-ups (same milestone,
  inside the parent scope, ≤3 children, ≤2 levels), and questions that only a
  human can answer;
- a warning (`TASK_BEFORE_PLAN`) when work is already in progress before `G4`;
- gates `G0`–`G7`, approver roles, order, waivers, per-task `G5`, and digests
  that make a passed gate stale when its artifacts change;
- evidence ledger as per-task append-only shards (`evidence/T-*.jsonl`), with
  passing/failing/inconclusive verification, retraction, and `compact` to fold it;
- leases on task claim, release, conflict detection, `guard commit --staged`
  with `--observe`, and released leases archived to `leases.archive.jsonl`;
- `status`, `check`, `next`, `brief`, `context`, `report`, `compact`, `reindex`,
  `doctor`, `help`, an A2A export, JSON envelope and exit codes; `--clear` as
  the CLI alias for `--disposition clear`, and `TRELLIS_DIR` / `TRELLIS_ACTOR`
  input defaults reported in `meta.defaults`;
- a per-project write lock and atomic JSON writes;
- optional hash task IDs (`--task-id-mode hash`) and Ed25519-signed approvals;
- `trust add/list` with `.trellis/trust.json` and signature checks in `check`/`doctor`;
- change-level loop (`changes.jsonl`), numbered acceptance criteria and
  evidence verification levels, waiver objects with expiry, canonical board
  root refusal for copied worktree boards, board compaction (`compact --board`,
  `compact --board-only`),
  lease heartbeats and `lease reap --observe`, integration intents
  (`integrations.jsonl`), record task links with `--global`;
- skill hash tracking in `state.json` and `doctor`, optional managed
  `AGENTS.md` pointer (`--agents-md`), native G0–G7 reference guides with
  `trellis guide`, `brief.guide`, five model-invoked companion skills
  (`trellis-research`, `trellis-inquiry`, `trellis-domain`, `trellis-review`,
  `trellis-debug`) that route to the guides, one `state.skill.files` manifest
  for all 13 installed guide/companion files, and the default `core` MCP
  toolset including `trellis_guide`;
- `TRELLIS_AGENT` attribution and `TRELLIS_STRICT=1`;
- an MCP server (`bin/trellis-mcp.mjs`): the core day-to-day toolset is the
  default (15 reads, including `trellis_context`; 11 writes behind
  `TRELLIS_MCP_WRITE=1`);
  `TRELLIS_MCP_TOOLSET=full` (alias `all`) exposes the complete 43-tool
  surface; gate approval is never exposed. Every tool carries
  `annotations`, so a client can tell a read from a write instead of assuming
  the spec default (`destructiveHint: true`). A disabled tool answers as a tool
  error (`isError: true`) rather than an unknown method, so the model reads the
  reason instead of retrying another name. `initialize` replies with the version
  this server speaks, never an echo of the client's.
- a `node:test` suite covering the CLI and the core (`npm test` prints the current count).

Not yet:

- measurement guard (shared target / renderer identity);
- file-level write enforcement (only commit-time guard);
- DSH-specific plugin (the MCP server is the generic tool surface);
- SQLite store, HTTP server, multi-user/multi-host;
- policy versioning and revalidation of live leases;
- diagram rendering and link checking;
- automatic task generation from a roadmap.

## 16. Versioning

- `PROTOCOL_VERSION` in `src/core/constants.mjs`.
- `SCHEMA_VERSION` in the state ledger; a newer schema refuses to load.
- `--json` output is a contract; additive fields are allowed in a minor version,
  removals/renames need a major version.
- Templates are versioned with the package; a project keeps its own copies, so
  upgrading the package does not rewrite a project.
