---
name: trellis
version: 1.0.0
description: "Use when a project contains a .trellis/ directory, when the user mentions Trellis, stages, gates, tasks, leases or evidence, or when you are asked to plan, review, verify or release a project that uses this protocol. Reads the protocol state before writing, claims tasks, records evidence and never self-approves. 中文：项目里有 .trellis/，或用户提到 Trellis、阶段、gate、任务、租约、证据时使用。"
whenToUse: "Any change to a project that has .trellis/, or any request to plan, review, verify or release such a project."
---

# Trellis

`.trellis/` is authoritative. Its ledger includes `state.json`, `evidence/T-*.jsonl`,
`leases.json` and `leases.archive.jsonl`. Read CLI `--json` envelopes.
If `trellis` is off `PATH`, use `node <repo>/bin/trellis.mjs`.

Before writing an artifact, read the stage guide for the current gate:
`trellis guide <G0..G7>` (or an artifact name such as `RESEARCH`). `brief` also
returns a `guide` object and, when installed, puts its path in `read`. The guide
is the method and review checklist; it is advisory. `doc check` remains the
structural contract, and a human/architect still approves content.

Companion skills installed beside this one are thin routers: `trellis-research`
(G1), `trellis-inquiry` (human decisions), `trellis-domain` (terms/ADRs),
`trellis-review` (G5/G6), `trellis-debug` (bug loop). Each reads its gate guide
and writes only into existing artifacts or ledgers, never a parallel document.
They do not replace gate approval.

## Bootstrapping a new project

When the user describes a new project or feature, do not start from the task
board and do not create every artifact at once. Work top-down, one gate at a
time:

1. `trellis init . --name <name> --empty-tasks`. The empty board refuses
   `task add` until G2 is approved, which is deliberate.
   `--minimal` writes only the profile's required artifacts plus the entry
   skill and AGENTS pointer; deferred guides return with `skill sync --force`.
2. Write only the current gate's artifact:
   - G0: `PROJECT.md`
   - G1: `RESEARCH.md` (use the `trellis-research` skill when available; or ask
     the human to waive G1 when research is not needed)
   - G2: `ARCHITECTURE.md` + ADRs
3. After each layer, run `trellis doc check <ARTIFACT>` and **stop**. Ask the
   human to approve the gate (`trellis gate G0 --approve --by human:<name>`).
   Do not write the next layer until that gate is passed or waived.
4. At G3, write `ROADMAP.md` and `VERIFICATION.md` first. Then add tasks from
   the ROADMAP exit criteria, with `--milestone` and `--source`, and run
   `trellis plan coverage --strict`. Only then ask for G3.
5. After G4, use `next` for execution. For new requests follow **Capturing new
   work** below. A coordinator or human adding a task
   inside an approved milestone or a valid follow-up refreshes only a current,
   unsigned G4. Reapprove G4 after signed graph changes or ordinary executor
   additions. Change tasks are excluded from the plan digests. If new work
   stales G6, complete execution and G5 first. For blocked G5, run the suggested
   `trellis verify <task>` and resolve the evidence issue before requesting review.
   Scope overlap is a warning, and the claim lease (`LEASE_CONFLICT`) is
   the hard check. Before G3 work belongs in PROJECT/ROADMAP, not TASKS. A
   numbered `Acceptance` (`A1: ...; A2: ...`) needs a passing evidence item per
   criterion (`--proves A1`); `task show` prints coverage.

If G1 is not needed (the domain is already understood), ask the human to run
`trellis gate G1 --waive --by human:<name> --reason "..."`; do not create an
empty `RESEARCH.md` and do not approve the gate yourself.

If the project already exists, skip `init` and start at `brief`/`next`.

## Before any write

0. If a task's scope is a directory, run `trellis scope suggest --task T-NNN`
   before claiming it. Narrow with `trellis scope suggest --task T-NNN --apply
   --by <coordinator>:<name>` when the suggestion is a file inside the current
   scope. Do not add a dependency just because two tasks share a directory.
1. `trellis brief --role <your-role> --json` — the current gate, what to read,
   what to write, and what you must not do.
2. `trellis status --json` — where the project is.
3. `trellis next --batch <n> --role <your-role> --json` — the only allowed
   candidate set.
4. Read the artifacts named by `brief` before touching anything.

`trellis context --role <your-role> --json` is the same picture in one read-only
call. `trellis task start <T-NNN> --by <role>:<name>` claims a `next` candidate
and refuses `TASK_NOT_IN_NEXT` otherwise. With `--session` or `TRELLIS_SESSION`
it saves a shortcut in `.trellis/sessions.json`. The lease controls ownership.
Use `trellis context --inbox` for pending work. Read `record show` before acting.

Flags are command-scoped: do not assume `--dry-run` or `--force` exists on a
new command; an unknown combination is a USAGE error.

Never leave a gap or a decision unrecorded. `task finish` requires a
disposition: `--disposition clear` (`--clear` on the CLI), or `--gap <text>` /
`--decision <text>`.
Use `task ask` to record a decision; it does not block the task. The human
resolves it with `task answer --follow-up required|none` (or `record resolve`):
`required` means a follow-up task is expected and `G6` fails until one carries
`RECORD#R-NNN` in `Source`; `none` closes it. A **gap** is the reverse: create
the task first, and when it is `done` the gap resolves automatically. `pending`, `review` and
`blocked` are legacy: never enter them. `status` and `report` surface open
records; `G6` fails while a decision is open.

After a human resolves a decision, read the record and act on it:

```bash
trellis task show T-NNN --context     # this task's records, printed
trellis record show R-NNN             # one record
trellis record list --related T-NNN   # records that name this task
trellis record list --json            # all records, including resolutions
trellis search "<words>"              # Chinese-friendly text search
```

`next` already carries each ready task's open records and settled conclusions
(`records.open`, `records.conclusions`), so read those before reopening a
question a previous session already settled.

For in-scope work required by a decision, link the task back in `Source`:

```bash
trellis task add --title "<follow-up from the decision>" \
  --scope "<paths>" --acceptance "<a>" --verification "<v>" \
  --milestone M2 --source "RECORD#R-NNN,ROADMAP#M2/exit-1" --by coordinator:<you>
```

`RECORD#R-NNN` is traceability only; only `ROADMAP#...` entries count for
`plan coverage`. Do not leave a resolved decision that implies work with no
task: the decision ledger is durable but nothing will act on it by itself.

If `next` and the user's request disagree, say so and ask. Do not silently
switch stages or skip a gate.

When the user asks where the project stands, run `trellis status --panel` for a
one-screen view, or `trellis report` for the detailed gaps. Use `--json` for
machine decisions; `--json` wins if both are given.

Refresh `trellis context --approval` (MCP `trellis_context` with `approval: true`)
for changes, evidence and blockers. Only an independent approver acts via CLI.

Archive a handoff before the task ends:

```bash
trellis task report-save <T-NNN> \
  --text "<what you did, found, and left open>" \
  --title "<short title>" --by <actor>
```

Find reports via `trellis task show <T-NNN> --context`
(`data.reports`) or `trellis task reports <T-NNN>`. Read via `trellis task report-show <RP-NNN>`.
Correct via `--supersedes <RP-NNN>`. Evidence and `done` reporting remain required.

## Capturing new work

Clarify scope and acceptance. Run `trellis context --requirement "<request>" --json`
or pass `requirement` to `trellis_context`. Review `intake.assessment` for sources,
dependencies, exit coverage, lease overlaps and gate impact (`--limit 0` for all).
Judge reuse across all states. Check ROADMAP even on a miss. Cross-check with
`task list --json`, `record list --json`, `search` and `plan coverage --strict`.
Before planning, capture needs in PROJECT or ROADMAP. At G3, use `plan trace`.

**Out-of-plan after G4**: add `--proposal` (MCP `proposal: true`). Split via
`--draft-tasks` (`draftTasks`). Check `intake.proposal.text` and `diff` for overlaps,
dependencies and exit links. Fill gaps and explain ROADMAP edits.

1. Pipe `--json` to `trellis record add --from-proposal - --by <role>:<name>`
   (MCP `trellis_record_add` with `proposal`). Resume via `proposal show R-NNN`.
2. Wait for human `record resolve R-NNN --resolution "<decision>"
   --follow-up required --by human:<name>`. Stop on `none`.
3. Apply plan edits, seek stale gate re-approvals. Register the confirmed split:
   `task add --from-decision R-NNN --change new --by <role>:<name>`.
   MCP `trellis_task_add` takes `fromDecision`, `change` (new or open ID), `by`.
4. Trace via `proposal status <R-NNN|T-NNN|C-NNN|M0>` (MCP `trellis_status` with `proposal`).
   Run `proposal impact R-NNN --requirement "<change>"` (MCP `impact`).
   For done tasks use `review`. Retest affected criteria. Reopen only for confirmed
   original failures. Draft new scope separately via `proposal extend R-NNN
   --requirement "<change>"` with `--edits` (task IDs), `--draft-tasks` or both.
   Repeat 1–3 for human confirmation.

Before registration: `proposal revise R-NNN --edits '{"P3":null}' --json`.
On `PROPOSAL_CONFLICT` compare `--inbox` alternatives with `proposal diff R-002 R-003`.
Use `proposal revise R-002 --reconcile --json` for the chosen version.
Check follow-ups. Repeat 1–3.

For in-scope detail, use `--parent` (containment, inherits Source) or
`--follow-up-of` (ordering, supply Source) directly. Use `--depends-on` for
real prerequisites. Only a human may exceed `TRELLIS_MAX_OPEN` with `--force`.

Record bugs with `--verdict fail`. After fixing, have an independent reviewer
or verifier retract with a reason, then add passing evidence. Retractions stay logged.

## Running a batch

Call `trellis next --batch <n> --role <your-role> --context --json`; the
`read` array names the files to inspect before working. The returned
`tasks` array is the **only** candidate set: priority/age ordered,
scope-disjoint, each with a `why`.

The selection contract:

1. Claim only tasks from `next.tasks`; default to the first claimable one.
2. One claim at a time unless you are running parallel lanes; `--batch` is a
   candidate set, not a reservation.
3. If a claim fails, do **not** open the board and pick another task:
   - `LEASE_CONFLICT` / `TASK_LEASE_HELD_BY_OTHER` → try the next candidate in
     the same batch; if all fail, stop and report.
   - `TASK_BLOCKED_BY_DEPENDENCY` / `TASK_ROLE` / `LEASE_LIMIT` → re-run `next`
     with the right role or after releasing; do not guess.
   - `TASK_STATUS_INVALID` / `TASK_PRIORITY_INVALID` → stop; the board is broken.
4. Before writing, read the task's `read` set (`task show <ID> --context` when
   you need the full task, parent/children, evidence and leases). The task row
   is a pointer, not the whole specification.
5. After each `task finish`, call `next` again. Never
   reuse an old candidate list.
6. `kind: "gate"` or `kind: "waiting"` → stop and surface `reason`; do not
   bypass with `task list`. `candidate` is a preview, not permission.
7. `task list` is for diagnosis and backlog review only. It is never a
   selection input.

If `batchShortfall > 0`, work with what is available; do not fill the gap from
the board.

### Delegating a batch

When `next --batch` returns more than one task and the host supports subagents,
delegate one task per child (unique `--by executor:lane-<id>`, same project
dir, its `read` list); the parent does not claim. Never report a child's task
done or edit the board to retry; on failure leave state as-is and re-run `next`.
The full template is in `examples/host-orchestrator.md`.

Run worktree commands with `--dir <main>` (or link `.trellis` to the main
board): a worktree with its own copied `.trellis` is refused
(`BOARD_NOT_CANONICAL`). Remove a worktree after the work lands:

```bash
git worktree remove .trellis/worktrees/<T-NNN>
git worktree prune
```

Never remove a tree with uncommitted work, and delete the branch only after it
is merged. `task finish` warns `WORKTREE_REMAINS` for the conventional path.

See `examples/host-orchestrator.md` for the full prompt template and DSH
mapping. Trellis itself has no execution engine and never spawns an agent.

While doing a task you may discover work that is *part of* it: add it with
`--parent <T-NNN>`. Containment means the parent cannot be marked done until
the child is done or canceled, and the child must stay inside the parent's
scope. The parent must have released its lease before spawning. Use
`--follow-up-of` only for ordering (child waits for parent), and never use
either for unrelated work.

Before reporting a parent `done`, check `openChildren` from `task list` or
`next`; `TASK_OPEN_CHILDREN` is a refusal, not a warning. While a child is open
the parent cannot be claimed either (`PARENT_HAS_OPEN_CHILDREN`). To abandon a parent
and its children together, a human uses `task cancel --cascade`.

Milestones are not closed by task completion. When `status` shows
`MILESTONE_READY`, a human or coordinator checks the exit criteria and runs
`trellis milestone close M2 --by ... --note "..."`. Do not mark a milestone done
because its task count reached zero. A document's approval comes from its gate:
use `trellis doc list` (gate state), not a `status:` line in the file.

## The rules

1. **A stage is not a suggestion.** Write only the artifacts the current stage
   requires; `trellis check` names the ones that fail.
2. **Claim before you write.** `trellis task claim T-00N --by <role>:<name>`
   creates the lease; `trellis guard commit --task T-00N --staged` enforces it.
3. **Done needs evidence.** `task finish` will not close a task without a
   passing evidence record; `task report` cannot set `done`. `inconclusive` is
   not a pass.
4. **Never approve your own work.** Provide evidence and ask an eligible independent approver.
5. **A decision is a record, not a status.** Use `trellis task ask T-NNN
   --question "..."` to record a decision needed from a human. It does not block
   the task. The human resolves it with `trellis task answer R-NNN
   --decision "..." --follow-up required|none --by human:<name>`. Never answer your own question.
6. **Do not edit the ledger by hand.** Use `evidence add`, `task report`,
   `gate` and `reindex`. The JSON files are an index and an audit trail.
7. **Request re-approval** for `GATE_STALE` in gate order. Only a human can
   explicitly waive a gate with a reason.

## Commands

The main loop:

```text
trellis status [dir] [--json]
trellis brief [dir] [--role <role>] [--json]
trellis next [dir] [--role <role>] [--batch <n>] [--context] [--json]
trellis context [dir] [--role <role>] [--inbox | --approval | --requirement <text> [--scope <paths>] [--milestone <M0>] [--proposal]] [--panel] [--json]
trellis guide [G0..G7|ARTIFACT] [--json]

trellis task claim <T-NNN> --by <role>:<name>
trellis task start <T-NNN> --by <role>:<name>
trellis evidence add --task <T-NNN> --kind <kind> --uri <file|url|commit> --verdict <pass|fail|inconclusive> --by <role>:<name>
trellis task finish <T-NNN> --run <command> [--proves <A1,A2>] (--clear | --disposition clear | --gap <text> | --decision <text>) --by <role>:<name>
trellis task report <T-NNN> --state <todo|ready|in_progress|done> --by <role>:<name>
trellis gate <G0..G7> --approve --by <role>:<name> [--task <T-NNN>]
trellis gate <G0..G7> --waive --by human:<name> --reason <text> [--until <ISO date>|--permanent]

trellis change add --title <text> --scope <paths> --acceptance <text> --by <role>:<name>
trellis record add --kind gap|decision --text <text> (--from <T-NNN> | --global) --by <role>:<name>
trellis task report-save <T-NNN> --text <text> --by <role>:<name>
trellis lease heartbeat <T-NNN> --by <role>:<name>
trellis guard commit --task <T-NNN> --staged
trellis skill sync [--force]
trellis doctor [dir] [--json]
trellis help [command] [subcommand]
```

Run `trellis help <command>` for exact flags.
Exit codes: `0` success · `2` usage · `3` refused, checks fail or gate blocked ·
`4` unavailable. Envelope: `{ ok, command, data }` or
`{ ok: false, command, error: { code, message, details } }`.

Heartbeat a held lease for long work; `lease reap --observe` reports stale
leases without mutating. Open an `integration` intent before landing and close it
after. New records link a task with `--from`; `--global` is the explicit
project-level exception.

## Roles and stages

Roles: `human`, `coordinator`, `architect`, `executor`, `reviewer`,
`verifier`, `operator`. Act as exactly one and pass it to `--by role:name`.

Stages and gates:

| Gate | Stage | Approver |
|---|---|---|
| G0 | intake | human |
| G1 | discovery | architect, human |
| G2 | architecture | architect, human |
| G3 | plan | human |
| G4 | ready | coordinator, human |
| G5 | executing (per task) | reviewer |
| G6 | integrating | verifier, human |
| G7 | releasing | human, operator |

## If the project has no .trellis/

Run `trellis init <dir>` first. It works on an existing project, creates
`.trellis/` and never overwrites an existing file. Then start at G0.
