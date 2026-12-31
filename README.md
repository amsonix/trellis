# Trellis

**English** | [中文](README.zh.md)

[![CI](https://github.com/amsonix/trellis/actions/workflows/ci.yml/badge.svg)](https://github.com/amsonix/trellis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

**An agent-facing protocol for building projects.**

It does not teach an agent how to write code. It tells an agent, at every step:

1. **Which stage is this project in?**
2. **Which artifact must exist now?**
3. **What does "done" mean, and what evidence proves it?**
4. **Which paths may this role write?**
5. **What is the next action, and who must approve it?**

The protocol is a small, dependency-free Node.js library and CLI. It stores
everything in one fixed directory inside the project:

```text
<project>/.trellis/
```

The Markdown artifacts there are the source of truth; `state.json`,
`evidence/T-*.jsonl` (an append-only shard per task), `leases.json` (active
leases only) and `leases.archive.jsonl` (released leases) are the ledger. `init` can run on an existing
project: it creates `.trellis/` and, once, the agent skill at
`.agents/skills/trellis/SKILL.md`. It never overwrites an existing file.

```text
intake → discovery → architecture → plan → ready → executing → integrating → releasing → maintained
```

---

## Quickstart

Requires Node.js 20 or newer. There are no runtime dependencies.

```bash
git clone https://github.com/amsonix/trellis.git
cd trellis
npm test

# Create the management directory of a project (new or existing)
node bin/trellis.mjs init /tmp/demo

# Optional: choose a profile or a display name
node bin/trellis.mjs init /tmp/demo --profile web-app --name demo

# Top-down bootstrap: no sample task; task add is refused until G2 is approved
node bin/trellis.mjs init /tmp/demo --empty-tasks

# Lighter first pass: required artifacts and the entry skill only
node bin/trellis.mjs init /tmp/demo --minimal

# Inspect it
node bin/trellis.mjs status --dir /tmp/demo
node bin/trellis.mjs check --dir /tmp/demo
node bin/trellis.mjs next --dir /tmp/demo --role architect

# Approve the first gate (a human does this, not the executor)
node bin/trellis.mjs gate G0 --approve --by human:alice --dir /tmp/demo
```

Or install the CLI from the repository — no npm registry needed:

```bash
npm install -g github:amsonix/trellis
trellis --help

# or run it once
npx github:amsonix/trellis --help

# or from a local clone
npm link
```

The package is not on the npm registry yet; `@amsonix/trellis` is reserved for
a future publish. A pushed `v*` tag now builds and attaches the tarball
automatically (see [`docs/release.md`](docs/release.md)):

```bash
npm install -g https://github.com/amsonix/trellis/releases/download/vX.Y.Z/amsonix-trellis-X.Y.Z.tgz
```

---

## Trellis Console and local handoff

From a checkout containing these changes, try an empty project in a POSIX shell.
For an existing board, skip initialization and point both commands at its main directory.

```sh
node bin/trellis.mjs ui --help
node bin/trellis.mjs run --help
demo=$(mktemp -d)
node bin/trellis.mjs init "$demo" --empty-tasks --name console-demo
node bin/trellis.mjs run --dir "$demo" --json
node bin/trellis.mjs ui --dir "$demo" --port 0
```

Open the printed `http://127.0.0.1` URL with its assigned port. The foreground
tab polls the board every two seconds. Check the stage and next action, follow an
Inbox task, then search by ID or filter by status to inspect its lease, criteria,
evidence and reports. An empty board has no tasks to dispatch.

The Runtime control section can preview and start a local assignment, then pause
dispatch or cancel the active run. Enter assignments in the CLI form
`T-001:codex:model-id` or `T-001:dsh:configured`. Preview creates a short-lived
one-use authorization bound to the current `next` candidates, task scopes,
host/model choices and run limits. Start uses that same authorization path as
`trellis run --assign ... --authorize ...`. Each accepted or refused control
action is recorded in the project audit ledger as `operator:local`, with task
IDs, write domains, a redacted plan digest and outcome. It does not record the
OS account or arbitrary request input. Pause blocks later dispatch and
leaves already running hosts in flight. Cancel signals the active process tree
and reports completion only after process exit is observed. Inspect leases and
evidence after an unconfirmed stop. The Console remains bound to IPv4 loopback,
and does not provide remote workers or multi-user access.

Stop with Ctrl-C. Restart on the same port to reconnect the open page.

`trellis run` previews fresh executor candidates. Supplying `--assign` alone still
launches nothing. Only repeat with `--authorize` after reviewing the plan, data
access and possible charges. Codex takes a requested model. DSH takes only
`configured`. The adapters report `verified: false` for model identity.

**Third authorized trial (2026-12-29).** An independent review (RP-026) confirmed
the handoff and matched five Codex responses to `gpt-6.3-astra` and the final step
of each of two DSH turns to `hy4-flash`. Routes for the other 27 steps remain unknown.
The upstream host turns overlapped by 27.634 seconds. This does not establish
simultaneous model inference. The downstream result was `(19 + 4) × 6 = 138`.
Changing either input invalidated that answer. Gate approvals are separate.

See the [local Runtime control walkthrough](examples/local-runtime-control.md),
the [offline handoff walkthrough](examples/agent-handoff.md), [host setup and limits](examples/host-orchestrator.md) and [security model](docs/security-model.md).

## What it creates

```text
<project>/.trellis/
  PROJECT.md                   problem, users, scope, non-goals, constraints, acceptance
  README.md                    quickstart for the protocol root
  docs/RESEARCH.md             questions, prior art, unknowns, risks
  docs/ARCHITECTURE.md         context, containers, components, data, interfaces, failure,
                               security, deployment, observability, open questions
  docs/ROADMAP.md              milestones, each with exit criteria
  docs/TASKS.md                task table: scope, dependencies, acceptance, verification
  docs/VERIFICATION.md         strategy, oracle, fixtures, evidence
  docs/OPERATIONS.md           deploy, rollback, monitoring, runbook
  docs/GLOSSARY.md             terms
  docs/INVARIANTS.md           things that must never break
  docs/adr/0001-....md         the first architecture decision
  state.json                   gate ledger and audit
  evidence/T-*.jsonl            per-task evidence shards (append-only)
  evidence/archive/T-*.jsonl    compacted-away retracted records
  leases.json                  active write leases (the execution constraint)
  leases.archive.jsonl         released leases (append-only)
  changes.jsonl                change-level work (append-only)
```

A profile selects which artifacts are required. It is **optional**; the default
is `generic`.

It also writes `.agents/skills/trellis/SKILL.md` once, outside `.trellis/`: the
agent skill that tells a runtime how to operate this project (see
[Agent skill](#agent-skill)). The same skill directory carries the method guides
`.agents/skills/trellis/references/g0-project.md` … `g7-release.md`, and five
companion method skills under `.agents/skills/trellis-{research,inquiry,domain,review,debug}/`.

| Profile | Use | Required artifacts |
|---|---|---|
| `generic` | any project (default) | `PROJECT`, `ARCHITECTURE`, `ROADMAP`, `TASKS`, `VERIFICATION` |
| `web-app` | user-facing application | all of the above plus `OPERATIONS` and `RESEARCH` |
| `library` | reusable package / SDK | core five plus `RESEARCH`; `OPERATIONS` optional |
| `cli` | command-line tool | core five plus `RESEARCH`; `OPERATIONS` optional |
| `solo` | solo agent project (active gates G0, G3, G6, G7) | `PROJECT`, `ROADMAP`, `TASKS`, `VERIFICATION`; architecture/research optional |

`--name` is also optional; it defaults to the project directory name. Profiles
also choose the **active gates**: `solo` skips G1, G2, G4 and G5, and inactive
gates are refused for approval/waiver (`GATE_NOT_IN_PROFILE`) and shown as
skipped.

`--minimal` keeps the profile's requirements but writes only the artifacts it
requires, plus `README.md`, the entry skill and the `AGENTS.md` pointer. Optional
artifacts, the starter ADR, the gate guides and the companion skills are
deferred: `check` reports them as warnings, and a gate that needs one (G1 needs
`RESEARCH`) still refuses until it is written or waived. Install the deferred
skill files with `trellis skill sync --force`, and scaffold a document with
`trellis doc scaffold <ID> --by <role>:<name>`.

---

## Agent skill

`init` writes the skill at `.agents/skills/trellis/SKILL.md`. Runtimes that read
the `.agents/skills/` convention — DSH among them — load it automatically when
the project is opened, so the agent starts from `status` and `next` instead of
guessing the stage.

The skill carries the rules that matter: claim a task before writing its scope,
record passing evidence before a `done` report, record a decision request without changing the task,
and never approve a gate for work you produced. The same brief is available from
the CLI: `trellis brief --role <role>`.

`init` stores the skill's version and sha256 in `state.json`; `doctor` reports
`SKILL_OK`, `SKILL_DRIFT`, `SKILL_MISSING` or `SKILL_UNTRACKED`. `init` and
`skill sync` create a small managed pointer between `<!-- trellis:begin -->` and
`<!-- trellis:end -->` in `AGENTS.md` when that file is absent. An existing
`AGENTS.md` is left untouched by default; pass `init --agents-md` (or
`skill sync --agents-md`) to add or refresh the pointer in it without touching
other text or duplicating the block.

Each gate has a native **method guide** shipped as a skill reference:
`g0-project.md` through `g7-release.md`. They cover the questions a good artifact
answers, evidence/source rules, anti-patterns and a reviewer checklist. They are
advisory: `doc check` still validates only structure, because content quality
cannot be reliably decided by a rule. The guides also carry the method
discipline borrowed from research/decision/interview/review workflows, but every
result is written into an existing Trellis artifact or ledger rather than a
second document. Read one with:

```bash
trellis guide G1          # or: trellis guide RESEARCH
trellis guide            # list every guide
```

`brief` also returns a `guide` object for the current stage and, when the
reference is installed, includes its path in `read`; `next --context` carries it
through. The guide is the single method source: companion skills and the main
skill only route to it. `state.skill.files` tracks every installed guide and
companion skill by sha256; `doctor` reports `SKILL_FILE_OK`, `SKILL_FILE_DRIFT`,
`SKILL_FILE_MISSING` or `SKILL_FILE_UNTRACKED`.

Five model-invoked companion skills are installed beside the main skill. Each
uses host tools and writes its results only into existing Trellis artifacts or
ledgers:

| Companion skill | Use | Writes into |
|---|---|---|
| `trellis-research` | G1 external research from primary sources | `RESEARCH.md` |
| `trellis-inquiry` | human decision tree/frontier rounds | target artifact + global `record` |
| `trellis-domain` | sharpen terms, invariants, ADRs | `GLOSSARY.md`, `INVARIANTS.md`, `ARCHITECTURE.md`, ADRs |
| `trellis-review` | G5/G6 two-axis Standards/Spec review | evidence, records, task reports |
| `trellis-debug` | red-capable loop for a bug-fix task | evidence ledger, task report, records |

They are thin routers: each triggers the right use, points at its gate guide,
names the existing output and the no-self-approval rule; the detailed method is
in the guide. They rely on the host's own web/search/fetch, file and subagent
tools; Trellis core remains offline and contains no LLM. After upgrading Trellis,
run `trellis skill sync --force` to refresh all skills and guides in an existing
project.

To make it available in every project, install it at the user level:

```bash
mkdir -p ~/.agents/skills
cp -R skills/trellis ~/.agents/skills/trellis
```

---

## MCP server

`bin/trellis-mcp.mjs` is a dependency-free MCP server over stdio. By default it
exposes the core day-to-day loop: 15 read tools — `trellis_status`,
`trellis_check`, `trellis_next`, `trellis_brief`, `trellis_context`, `trellis_guide`,
`trellis_report`, `trellis_task_list`, `trellis_task_show`,
`trellis_evidence_list`, `trellis_record_list`, `trellis_record_show`,
`trellis_verify`, `trellis_lease_status` and `trellis_search`.

With `TRELLIS_MCP_WRITE=1` it adds the 11 core writes: `trellis_task_add`,
`trellis_task_edit`, `trellis_task_claim`, `trellis_task_finish`,
`trellis_task_report`, `trellis_task_ask`, `trellis_task_answer`,
`trellis_evidence_add`, `trellis_record_add`, `trellis_record_resolve` and
`trellis_lease_release`.

Set `TRELLIS_MCP_TOOLSET=full` for the complete 43-tool surface: the remaining
reads (`trellis_doc_list`, `trellis_doc_show`, `trellis_doc_check`,
`trellis_plan_coverage`, `trellis_task_reports`, `trellis_task_report_show`,
`trellis_profile_list`, `trellis_export_a2a`) and the remaining writes
(`trellis_init`, `trellis_adr_new`, `trellis_task_start`, `trellis_task_report_save`,
`trellis_task_cancel`, `trellis_task_recover`, `trellis_evidence_retract`,
`trellis_reindex`, `trellis_compact`).

For a confirmed proposal, `trellis_task_add` accepts `change: "new"` to open a
change and register the tasks together. Pass an existing ID as `change` to link
an open change. Use `trellis change add` to create a standalone change.

Gate approval is deliberately **not** exposed: a gate approver must not be the
role that produced the work, so that decision stays in the CLI.

DSH configuration:

```yaml
- id: mcp-trellis
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: trellis
    transport: stdio
    command: node
    args: ['/absolute/path/to/trellis/bin/trellis-mcp.mjs']
    env:
      TRELLIS_MCP_WRITE: '1'
```

The project directory comes from the tool argument, then `TRELLIS_DIR`, then the
current directory.

---

## The loop

`trellis next` is the loop contract. It returns either work the agent may run
without asking, or a stop with a reason:

```json
{ "kind": "tasks", "tasks": [ ... ], "needsUser": false, "reason": null }
{ "kind": "gate",  "gate": { ... }, "needsUser": true,  "reason": "gate G3 (Plan) needs approval" }
```

A runtime loops: run the `tasks` batch, claim each task, record evidence, report
`done`, then call `next` again. It stops only when `needsUser` is true — a gate,
a task review, a stale approval, a blocked task or a failing check. Ready work
never waits for a person; decisions do.

`status` is a compact snapshot, not another candidate-selection API. Its
`next` field contains only the kind, reason/command and total ready-task count;
it does not embed task cards. Call `next` to fetch the actionable candidates.
This keeps the dashboard and the selection contract separate and avoids
repeating the task payload. In JSON, `status.next.tasks` is no longer returned;
clients that need task cards must call `next`.

`trellis context` is the single read entry for "where am I and what may I do
now". It projects the stage and gate, the `next` candidate set with each task's
read set, in-progress tasks with their leases and open records, open records,
held leases, blocking checks and one concrete next command. It is built from
the same state as `status`, `next`, `brief` and `task show --context`, and it
never writes the ledger. On a terminal it renders a compact panel by default;
`--panel` forces it and `--json` always wins.

Writes are serialized through `.trellis/.lock`: two agents claiming, recording
evidence or asking questions at the same time queue behind each other instead of
overwriting one another. A lock older than twenty seconds is treated as stale and
stolen; a held lock refreshes its timestamp every five seconds.

Audit entries are appended to `.trellis/audit.jsonl`; `state.json` keeps only the
most recent 200. Set `TRELLIS_STRICT=1` to make `task claim` refuse before `G4`
instead of only warning. Set `TRELLIS_AGENT` to stamp leases, evidence and audit
entries with a worker id (attribution, not authentication). Set
`TRELLIS_MAX_LEASES=2` to cap how many leases one actor may hold; `next --limit N`
returns at most N tasks in a batch. `TRELLIS_MAX_OPEN=40` caps open tasks: at the
cap `task add` refuses unless a human passes `--force`. `TRELLIS_STALE_DAYS=14`
sets when an open task is reported as backlog-stale. `next` orders equal-priority
tasks by the optional `Created` column (older first) and returns `ageDays`.

`TRELLIS_DIR` supplies the default project directory (an explicit `--dir` or a
positional directory wins), and `TRELLIS_ACTOR` fills a missing `--by`.
`TRELLIS_SESSION` names the agent session. The `--session` flag overrides it
for one invocation and its verification command. These
are input defaults, not permissions: role checks, human-only operations and
approval independence still run on the resolved value, and the JSON envelope
reports directory and actor defaults under `meta.defaults`.

`task start` also binds its task to the session when one is set:
`task show`, `lease heartbeat` and `task finish` may then omit the task id for
the actor that started it. The binding is a projection re-validated against the
board and the lease, never a second task record: it is ignored after the task is
finished, canceled or recovered, after its lease is released or taken over,
after the session expires (`TRELLIS_SESSION_TTL_MINUTES`, default 720), or in
another project root. A second task in one session is refused
(`SESSION_ACTIVE_TASK`), not guessed; parallel lanes use different sessions.

`trellis scope suggest` reads commits mentioning a task (`git log --grep`) and
proposes a file-level write scope. By default it only reads; `--apply --by
<role>:<name>` writes the suggestion back, and only narrowing is allowed.

`check` reports `GATE_CONTENT_DRIFT` (a warning) when only prose in an approved
artifact changed; structural edits still make the gate stale and require
re-approval.

`task edit` changes a field through the board validator and records
`task.edited`; a dependency edit makes plan gates stale, a prose edit shows as
content drift. `task list` filters by status, role, ready work and a limit. `task add --from`
imports a JSON array (the same fields as `task add`); it validates and appends
in order and stops at the first invalid item, leaving earlier imports in place.
`trellis compact --logs-keep 30` prunes `task finish` logs older than 30 days
that no evidence record references.

`trellis compact` folds the evidence event log into one record per id and
rotates `audit.jsonl` when it exceeds 5 MB; `--dry-run` reports the sizes.
`--archive-retracted <days>` moves retracted records older than that to
`evidence/archive/T-*.jsonl`; passing or failing evidence is never archived, because
verification still needs it. `--board-only` limits the command to compacting task
board rows and leaves evidence, audit rotation and logs untouched; it implies
`--board` and cannot be combined with `--archive-retracted` or `--logs-keep`.

### A2A endpoint

`trellis a2a serve [dir] [--port 8787] [--no-cancel]` starts a dependency-free
HTTP endpoint:

- `GET /.well-known/agent-card.json` — the agent card
- `POST /` JSON-RPC: `tasks/get`, `tasks/list`, `tasks/cancel`
- `tasks/cancel` maps to `task cancel` as `coordinator:a2a`; disable it with
  `--no-cancel`
- `message/send` is deliberately unsupported: work is created through the plan
  gates, not by an arbitrary A2A message

Before an upgrade, copy the ledger with `trellis backup --out <dir>`; restore
it with `trellis restore --from <dir> [--force]`. The trust boundary and the
threats Trellis does not handle are in
[`docs/security-model.md`](docs/security-model.md).

The lane model that inspired `--paths`, `lease reap` and the evidence tree
fields is documented in [`docs/lane-model.md`](docs/lane-model.md), including
the worktree recipe Trellis does not wrap. Host-side delegation to subagents is
specified in [`examples/host-orchestrator.md`](examples/host-orchestrator.md):
Trellis returns the batch, the host spawns one child per task.

Spec Kit users can capture a `tasks.md` checklist through
[`examples/spec-kit/`](examples/spec-kit/): Spec Kit keeps the spec and the plan,
Trellis records who is doing the work and what proves it.

---

## A2A export

`trellis export --a2a --json` projects the task board onto the A2A task
lifecycle for runtimes that speak it:

| Trellis | A2A |
|---|---|
| `todo`, `ready` | `submitted` |
| `in_progress` | `working` |
| `pending` (legacy) | `input-required` |
| `review`, `blocked` (legacy) | migrate to `todo` or `in_progress` |
| `done` | `completed` |

The full Trellis status, role, scope, dependencies, acceptance and verification
stay under `metadata.trellis`; the export is read-only. It also carries a
derived `context` summary (stage, next gate, task counts, open records, held
leases), per-task `commands` (`show`, `start`, `claim`, `finish`) and any held
lease, so an A2A runtime can act without rebuilding them. These fields are
computed on every call, never stored.

---

## The lifecycle

| Gate | Stage | Approver | What it means |
|---|---|---|---|
| **G0 Scope** | intake | human | Problem, users, scope, non-goals, constraints and acceptance are explicit |
| **G1 Research** | discovery | architect, human | Prior art, unknowns and risks are written down and owned |
| **G2 Architecture** | architecture | architect, human | Context, containers, components, data, interfaces, failure, security, deployment, observability |
| **G3 Plan** | plan | human | Every milestone has an exit criterion; every task has acceptance and verification |
| **G4 Ready** | ready | coordinator, human | The task graph is acyclic; scope overlap warns and is enforced by claim leases |
| **G5 Task review** | executing | reviewer | A task is done only when passing evidence backs its acceptance |
| **G6 Integration** | integrating | verifier, human | All tasks are done and verified |
| **G7 Release** | releasing | human, operator | Deploy, rollback, monitoring and runbook are written down |

A gate can be **waived** only by a human, with a reason, and the waiver is
recorded in the audit log.

An approval records a content and structure digest of the artifacts it depends
on. If the structure changes — `PROJECT.md`, `ROADMAP.md`, the task graph, an
ADR — the gate becomes **stale**: `check` fails with `GATE_STALE`, later gates
are refused, and `status` marks it `STALE`. Request re-approval in gate order.
A human may explicitly waive the affected gate with a reason. Task status
changes, whitespace-only edits, prose-only edits (`GATE_CONTENT_DRIFT` warn) and
change tasks preserve G3/G4. G3 checks board presence. Coordinator or human
additions and valid follow-ups refresh only a current, unsigned G4. Changes
to a signed graph and ordinary executor additions require G4 reapproval.
A new ADR stales G2.

After G6, new tasks that stale integration go through execution and review
before G6 reapproval. Canceled tasks are excluded. An expired G5 waiver on a
remaining task blocks G6 and G7. For failed review checks, run the suggested
`trellis verify <task>`. Use `trellis context --role executor:alice` to resume
Alice's session or other held work and see decisions linked through Source.

---

## Commands

```text
trellis init [project-dir] [--profile <generic|web-app|library|cli|solo>] [--name <name>] [--empty-tasks] [--minimal] [--agents-md] [--task-id-mode seq|hash]
trellis status [dir] [--panel] [--json]
trellis check [dir] [--stage <stage>] [--json]
trellis next [dir] [--role <role>] [--limit <n>] [--json]
trellis brief [dir] [--role <role>] [--json]
trellis context [dir] [--role <role>] [--inbox [--limit <n>] | --approval [--limit <n>] | --from-proposal <file|-> (--edits <json> | --reconcile [--edits <json>]) [--decision <R-NNN>] [--milestone <M0>] [--limit <n>] | --requirement <text> [--scope <paths>] [--milestone <M0>] [--limit <n>] [--proposal [--draft-tasks <json> | [--exit <n>] [--acceptance <a>] [--verification <v>]]]] [--panel] [--json]
trellis report [dir] [--json]

trellis gate <G0..G7> --approve --by <role>:<name> [--task <T-NNN>] [--note <text>]
trellis gate <G0..G7> --waive   --by human:<name> --reason <text> [--task <T-NNN>] [--until <ISO date> | --permanent] [--check <CODE>]

trellis change list [dir] [--status open|archived] [--json]
trellis change add --title <text> --scope <paths> --acceptance <text> [--spec <text>] --by <role>:<name>
trellis change show <C-NNN> [--json]
trellis change archive <C-NNN> --by <role>:<name> [--note <text>]

trellis task list [dir] [--json]
trellis record add --from-proposal <file|-> --by <role>:<name>
trellis proposal show <R-NNN> [--json]
trellis proposal status <R-NNN|T-NNN|C-NNN|M0> [--json]
trellis proposal impact <R-NNN|T-NNN|C-NNN|M0> --requirement "<change>" [--scope <paths>] [--json]
trellis proposal diff <R-NNN> <R-NNN> [--json]
trellis proposal extend <R-NNN> --requirement "<change>" [--edits <json>] [--draft-tasks <json>] [--milestone <M0>] [--json]
trellis proposal revise <R-NNN> (--edits <json> | --reconcile [--edits <json>]) [--milestone <M0>] [--limit <n>] [--json]
trellis task add --from-decision <R-NNN> --change <new|C-NNN> --by <role>:<name>
trellis task add --from-proposal <file|-> --decision <R-NNN> --change <new|C-NNN> --by <role>:<name>
trellis task add --title <text> --scope <paths> --acceptance <text> --verification <text> \
                   [--role <role>] [--milestone <M0>] [--depends-on <T-NNN>] \
                   [--priority <high|medium|low>] [--follow-up-of <T-NNN>] [--change <C-NNN>] \
                   --by <role>:<name>
trellis task claim <T-NNN> --by <role>:<name> [--paths <a,b>] [--dir <dir>]
trellis task start <T-NNN> --by <role>:<name> [--paths <a,b>] [--dir <dir>]
trellis task ask <T-NNN> --question <text> --by <role>:<name>
trellis task answer <R-NNN> --decision <text> --follow-up required|none --by human:<name>
trellis task recover <T-NNN> --by human:<name> --reason <text> [--to ready|todo]
trellis task cancel <T-NNN> --by human:<name> --reason <text>
trellis task finish [T-NNN] --run <command> [--proves <A1,A2>] (--clear | --disposition clear | --gap <text> | --decision <text>) --by <role>:<name>   # ends at done
trellis task edit <T-NNN> [--acceptance <a>] [--depends-on <list>] [--parent <T-NNN>] --by <role>:<name>
trellis task add --from <tasks.json> --by <role>:<name>
trellis guide [G0..G7|ARTIFACT] [--json]
trellis doc list [dir] [--json]
trellis doc show <ID> [dir] [--json]
trellis doc check <ID> [dir] [--json]
trellis doc scaffold <ID> --by <role>:<name> [dir]
trellis adr new --title <decision> [--status proposed|accepted|superseded] --by <role>:<name>
trellis adr list [dir] [--json]
trellis adr accept <number|file> --by <role>:<name>
trellis milestone list [dir] [--json]
trellis milestone close <M0> --by <role>:<name> [--note <text>]
trellis plan coverage [dir] [--strict] [--json]
trellis plan trace [dir] [--strict] [--json]
trellis task show [T-NNN] [dir] [--context] [--json]
trellis task list [dir] [--status <s>] [--role <r>] [--ready] [--limit <n>]
trellis task report <T-NNN> --state <todo|ready|in_progress|done> [--reason <text>] [--note <text>] [--by <role>:<name>]
trellis record list [--open] [--status open|resolved] [--kind gap|decision] [--severity high|medium|low] [--from <T-NNN>]
trellis record add --kind gap|decision --text <text> (--from <T-NNN> | --global) --by <role>:<name>
trellis record resolve <R-NNN> --resolution <text> --by human:<name>

trellis evidence add --task <T-NNN> --kind <kind> --uri <file|url|commit> \
                              --verdict <pass|fail|inconclusive> [--proves <text|A1,A2>] \
                              [--verification-level asserted|machine|independent] \
                              [--command <cmd> --exit-code <n>] --by <role>:<name>
trellis evidence retract <EV-id> --by <role>:<name> --reason <text>
trellis evidence list [--task <T-NNN>] [--json]
trellis verify <T-NNN> [--json]

trellis lease status [--json]
trellis lease release <T-NNN> --by <role>:<name>
trellis lease heartbeat [T-NNN] --by <role>:<name>
trellis lease reap --older-than <hours> --by human:<name> [--observe]
trellis integration open --target <ref> [--task <T-NNN>] [--commit <sha>] --by <role>:<name>
trellis integration list [dir] [--open] [--target <ref>] [--json]
trellis integration close <I-NNN> --by <role>:<name> [--outcome merged|abandoned]
trellis trust add --role <role> --key <public-key.pem> --by human:<name>
trellis trust list [dir] [--json]
trellis guard commit --task <T-NNN> (--staged | --paths <a,b>) [--observe] [--dir <dir>]
trellis reindex [dir] [--json]
trellis compact [dir] [--dry-run] [--archive-retracted <days>] [--logs-keep <days>] [--board] [--board-only] [--json]
trellis skill sync [dir] [--force] [--agents-md]
trellis export --a2a [dir] [--json]
trellis scope suggest --task <T-NNN> [dir] [--apply --by <role>:<name>] [--json]
trellis profile list [--json]
trellis doctor [dir] [--json]
trellis help [command] [subcommand]
trellis completion <bash|zsh|fish> [--json]
```

Shell completion is generated from the same command table: `source
<(trellis completion bash)`, `source <(trellis completion zsh)` (after
`compinit`), or `trellis completion fish | source`.

`trellis report` answers "where is this project and what is blocking it": gate
and task counts, per-milestone progress derived from the task board, blocking
checks, blocked tasks, tasks marked done without passing evidence, and leases
older than 24 hours. `metrics` summarises the audit log: gate approvals per 100
added task rows, waiver ratio, stale gates, stale gate approval ages, digest
refreshes and G5 review coverage.

Task IDs are sequential `T-001` by default. `trellis init --task-id-mode hash`
stores `state.taskIdMode = "hash"` and allocates `T-<8 lowercase hex>` IDs (for
example `T-1a2b3c4d`) for new tasks so two copied boards cannot allocate the same
ID; older sequential IDs remain readable and accepted by every command.

Approvals, waivers and evidence records can be signed with an Ed25519 key. Set
`TRELLIS_SIGNING_KEY` to the private key PEM (or a path to it); a gate record
gets a `proof` and `identity.mode = "signed"`, and an evidence record gets a
`proof`. A human registers trusted public keys with `trellis trust add --role
<role> --key <public-key.pem> --by human:<name>` (`.trellis/trust.json`);
`check` and `doctor` report `SIGNATURE_OK`, `SIGNATURE_UNTRUSTED`,
`SIGNATURE_INVALID` or `TRUST_CORRUPT` instead of silently trusting them.
Unsigned approvals and evidence keep the asserted model.

New approvals and waivers keep the declared `principal` but set `osUser` to
`null`. `init` still returns absolute paths to the caller; its audit entry uses
`.` and `.trellis`. New Git evidence uses a project-relative `worktree`.
Existing records are not automatically scrubbed or re-signed. Before
sharing a board, review its history, explicit agent/session labels and
verification logs for sensitive data.

Run `trellis context --inbox` to see the current gate, human decisions, required
follow-ups, open gaps, failing checks and lease conflicts. Each group shows up to
five entries. Use `--limit 0` for all entries or `--json` for `data.inbox`.
MCP clients can call `trellis_context` with `{"inbox":true}`.

Use `trellis context --approval` to review the gate selected by `next`. Keep
`--role` consistent with the inbox. The request lists the files to read, changes
since approval, eligible roles, blocking checks and inspection commands. G5 and
G6 show the evidence checked. G7 shows the earlier G6 decision. Use `--limit 0`
for all entries. Hosts can read `data.approval` with `--json` or call
`trellis_context` with `{"approval":true}`. A null request means the current step
has no gate. Refresh before an independent approver uses a CLI template.

Open a decision with `trellis record show R-001` to read the full text and see
both human response templates. When a response requires work, the decision stays
in the inbox until a task cites `RECORD#R-001` in Source. If all linked tasks are
canceled, the inbox flags the decision for review.

For a new request, clarify scope and acceptance, then preview related work:

```bash
trellis context --requirement "Export reports in bulk" --scope src/export --milestone M1 --limit 3
```

Start with just `--requirement` if scope or milestone is still open. The read-only
view shows matches across task states, sources, dependencies, records, changes,
milestone exits, overlapping leases and possible gate effects. Check the reasons
for each match before deciding whether to reuse a task. Use `--limit 0` for all
matches or `--json` for `data.intake.assessment`.

Add `--proposal` to print a review draft. Start with the request alone and fill
in open questions as you go. The opening summary (`intake.proposal.diff` in JSON)
shows new work, paths that could be written in parallel, prerequisites and the
projected number of exits linked by Source. Check that each selected exit is
open and that the proposed acceptance actually addresses it.

```bash
trellis context --requirement "Export reports in bulk" --proposal \
  --scope src/export --milestone M1 --exit 1 \
  --acceptance "One CSV per selected report" --verification "node --test"
```

For several tasks, pass `--draft-tasks '[{"title":"API"},{"title":"UI","dependsOn":["P1"]}]'`.
MCP `trellis_context` accepts `proposal: true` and `draftTasks` as an array.
Review `intake.proposal.text` alongside the structured draft (`--json` on the CLI).
Append `--json > draft.json` to the complete example above for submission.
You can also pipe `--json` directly to `trellis record add --from-proposal - --by coordinator:kim`.

For new scope after G4, check the proposal and substitute the returned IDs below.

```bash
trellis record add --from-proposal draft.json --by coordinator:kim
trellis proposal show R-001
# The human runs this if the proposed split is accepted as written.
trellis record resolve R-001 --resolution "Accept this split" --follow-up required --by human:alice
# The coordinator checks the resolution and registers the work.
trellis task add --from-decision R-001 --change new --by coordinator:kim
```

`task show` previews multiline decisions alongside the resolution. Use
`proposal show R-001` to resume with the full proposal, history and resolution
once the draft file is gone. For older text-only decisions, use `record show`
and register with `--from-proposal draft.json --decision R-001`. If the original
file is missing, submit a fresh draft for human review.
Complete each title, scope, acceptance, verification and open exit before review.
`--change new` derives a change from the reviewed requirement, paths and criteria.
Use `--change C-001` if an open change already covers all paths. Registration maps
`P1` etc. to real IDs and links the decision, exit and change in Source. JSON
includes `change`, `changeCreated`, `ids` and `nextCommand`. Run the suggested
`trellis next --role executor --json` to check which tasks are ready to start.

Use `trellis proposal status R-001` to follow a request across revisions, changes,
tasks and G5 reviews. Start from a task, change or milestone with the same command,
for example `trellis proposal status M1 --json`. Each linked proposal has its own
task counts, current evidence, numbered criteria coverage and next step. MCP
accepts the same ID in `trellis_status` as `{"proposal":"M1"}`.

When a registered request changes, preview the work that needs review.

```bash
trellis proposal impact R-001 --requirement "Keep CSV and add Excel" --scope src/export
```

MCP `trellis_status` accepts `{"proposal":"R-001","impact":"Keep CSV and add Excel","scope":"src/export"}`.
Omit scope to start from every linked task except canceled work. Review downstream
dependencies, parent and child tasks, exit criteria, current evidence and conditional
gate effects. Confirm any new scope with the developer before registering it.

For completed tasks, `tasks[].review` recommends keeping the acceptance baseline,
rechecking evidence, testing downstream behavior or checking parent/child scope.
Run the task's `verification` to retest. `trellis verify T-002` checks the recorded
evidence. If the original CSV contract was broken, inspect `review.reopenPreview`
with your coordinator name and reason. A new encoding policy or Excel support
belongs in an increment.
The JSON `reviewPlan` groups these decisions for developer review and repeats
the draft command. It does not register tasks or approve a gate.

Suppose `R-001` registered CSV export `T-002` and download page `T-003`, and
exit 1 is still open. Keep CSV, update the download page and propose Excel
in one new decision for the developer to review.

```bash
trellis proposal extend R-001 --requirement "Keep CSV and add Excel" \
  --edits '{"T-003":{"acceptance":"ZIP with CSV and XLSX","dependsOn":["T-002","P1"]}}' \
  --draft-tasks '[{"title":"Excel","scope":"src/export/excel","exit":1,"acceptance":"XLSX","verification":"npm test","dependsOn":["T-002"]}]' \
  --json | trellis record add --from-proposal - --by coordinator:kim
```

Omit `--draft-tasks` for edits alone or `--edits` for additions alone. MCP
`trellis_context` takes `extend: "R-001"`, `requirement`, `edits` and `draftTasks`.
Edit acceptance, verification or dependencies on directly linked, unleased
`todo` or `ready` change tasks. `dependsOn` replaces the complete list.
If the new decision is `R-002`, check `trellis proposal diff R-001 R-002`.
After the developer resolves it with `--follow-up required`, run
`trellis task add --from-decision R-002 --change new --by coordinator:kim`.
Inspect `updated` for the edits and `ids` for the real ID of `P1`.

To narrow the scope before registration, submit a revision for developer review.

```bash
trellis proposal revise R-001 --edits '{"P1":{"scope":"src/export/csv"}}' --json | \
  trellis record add --from-proposal - --by coordinator:kim
trellis proposal diff R-001 R-002
```

For multiple tasks, `{"P2":null}` removes P2. Update dependencies using the
original keys. Check `intake.proposal.revision` for changed fields and renumbering,
then `diff` for current exit coverage. Use the new decision ID
in the confirmation and registration steps above. A human resolution requiring
follow-up on the revision supersedes the linked base for batch registration.
`proposal diff` follows renumbered tasks between a draft and its direct revision.
Other pairs are compared by displayed draft key.

If two confirmed revisions need the same outstanding decision, registration
returns `PROPOSAL_CONFLICT`. Inspect both with `trellis context --inbox` and
`trellis proposal diff R-002 R-003`. To select R-002, run the following command.

```bash
trellis proposal revise R-002 --reconcile --json | \
  trellis record add --from-proposal - --by coordinator:kim
```

This keeps only the selected tasks. Use optional `--edits` to adjust them.
Have the developer check every alternative's follow-up and confirm the new
draft. Register with the new decision ID.

With MCP, pass the `proposal` object and `by` to `trellis_record_add`. Use
`trellis_record_show` with `record` and `proposal: true` to resume or `compareTo`
to compare. Revise with `trellis_context` using `fromDecision` and `edits` or
`reconcile: true`. After human confirmation, pass `fromDecision`, `change`
(`"new"` or an open change ID) and `by` to `trellis_task_add`. Use `--follow-up none` to close a decision without work. In-scope
details can use `--parent` or `--follow-up-of`.

`trellis task add` validates the milestone, role, acceptance, verification and
write scope (relative paths only, no `..`, `*` or absolute prefixes) before
appending the row to `.trellis/docs/TASKS.md` and recording the audit event.
Use `--depends-on` for prerequisites.

`trellis task start <T-NNN> --by <role>:<name>` is the controlled entry into
execution: it refuses with `TASK_NOT_IN_NEXT` unless `next` names that task for
the role, then performs the ordinary `task claim` (same lease, scope and
dependency checks) and returns the work package. With a session, it
stores a task pointer in `.trellis/sessions.json` to let you omit the task id.

Failed evidence can be retracted by a human, reviewer or verifier with a reason:
`evidence retract <EV-id> --reason "..."`. The record stays in its task shard
marked `retracted` and stops blocking `done`, so the bug flow is real: record the
failing reproduction, fix it, retract the failure, add the passing evidence. The
producing role cannot retract its own failure.

Work discovered during execution can keep the loop running: `task add
--follow-up-of T-NNN` inherits the parent's milestone, must sit inside the
parent's scope and depends on it. The G4 refresh rules above apply. It is capped at
three follow-ups per task and two levels deep.

Project-level acceptance uses stable IDs in `PROJECT.md`, and a task's `Source`
names the upstream items it serves (G0 acceptance, G1 findings, G2 ADRs, G3
roadmap exits) plus ledger objects. [SPEC.md](SPEC.md) §7 defines the exact
ref grammar and its validation; `plan coverage --strict` checks the
gate-blocking links, and `task show --context` loads what a task cites. This is
distinct from task-local `A1/A2` acceptance, which `evidence --proves` verifies.
Legacy unnumbered project acceptance stays readable and is reported as
untracked until migrated.

`trellis plan trace` is the read-only whole-chain check: it walks
`PROJECT` acceptance → `RESEARCH` question/finding → ADR → `ROADMAP` exit →
task → evidence, and reports dangling references, uncited research or ADRs,
and exits that cannot be traced back to a project acceptance. `--strict` exits
`3` when it finds a break. It proves references are reachable, not that a task
semantically implements a criterion; that stays with review and evidence.

`trellis plan coverage --strict` is the G3 preflight: it exits `3` on the same
gaps G3 blocks on (uncovered PROJECT acceptance, invalid or duplicate links,
and uncovered exits of **active** milestones). Exits in planned milestones stay
advisory, exactly as at the gate; the non-strict output still lists them.

New work after the plan is approved uses a **change**: `trellis change add
--title ... --scope ... --acceptance ... --by ...` opens `C-NNN`; `task add
--change C-NNN` links tasks to it, and those tasks are excluded from the G3/G4
plan digests, so the plan does not need to be approved again. `change archive`
refuses while a linked task is open. The change log is `.trellis/changes.jsonl`.

Acceptance may be numbered (`A1: build passes; A2: tests pass`). Then `done`
requires passing evidence for each criterion, and `evidence add --proves A1`
names the criterion; `task show` prints the per-criterion coverage. Evidence can
be `asserted` (the default), `machine` (with `--command` and `--exit-code`, as
recorded by `task finish`) or `independent` (reviewer/verifier/human). A gate
waiver may carry `--until <ISO date>` and `--check <CODE>`; an expired waiver
shows `GATE_WAIVER_EXPIRED` and must be decided again.

The board has one owner: the **main checkout**. A linked git worktree that has
its own copied `.trellis` refuses mutations with `BOARD_NOT_CANONICAL`; run
with `--dir <main>` or make its `.trellis` a symlink to the main board.

Decisions travel as records: `task ask` records a `decision` without changing
the task's status, `next`/`report` surface it as an open record, and only a
human can resolve it with `task answer`. A resolved decision that requires work
must name a follow-up task with `RECORD#R-NNN` in its Source.

Approving `G6` or `G7` also stores a `provenance` pointer on the gate record:
the approved commit, task and evidence counts, and the recent integration
intents; `G7` names the `G6` approval it releases. `status` prints the short
commit next to the gate, so a release can be traced back to the tree it
approved while the board and evidence shards at that commit remain the detail.

Lease liveness: `lease heartbeat` refreshes the holder's heartbeat; `lease reap`
measures age from it and `--observe` reports would-be reaps without changing a
lease. `integration open/list/close` records who is landing on a branch; one
open intent per target, and closing requires a human/coordinator/operator/verifier.

A waiver without `--until` defaults to 30 days (`TRELLIS_WAIVER_DEFAULT_DAYS`
overrides; set `0` for no default expiry). `--permanent` is the explicit
no-expiry choice and is recorded on the waiver; `--until` and `--permanent`
cannot be combined.

New records must link a task (`--from T-NNN`); a project-level record is
explicit with `--global`. `compact --board` keeps every task row and graph field
but moves the prose of `done` rows (and unknown columns such as provenance) to
`.trellis/reports/board/T-NNN.md` (indexed in
`.trellis/reports/board/index.jsonl`), leaving a pointer in those cells and
truncating titles longer than 120 characters; the full title stays in the
archive.

Exit codes are part of the contract:

| Code | Meaning |
|---|---|
| `0` | success; checks pass; gate approved |
| `2` | usage error |
| `3` | refused; checks fail; gate blocked; evidence missing |
| `4` | unavailable; state missing, artifact unreadable, git failure |

`--json` returns a stable envelope:

```json
{ "ok": true, "command": "check", "data": { "checks": [], "summary": {} } }
{ "ok": false, "command": "gate", "error": { "code": "GATE_BLOCKED", "message": "...", "details": {} } }
```

### Canonical entry points

Two related paths share one ledger; use the first unless you need the second:

| Use | When |
|---|---|
| `task ask` | the question belongs to one task |
| `record add --kind decision --global` | the decision is project-level |
| `compact --board-only` | routine board cleanup |
| `board strip --column` (expert) | you must remove a whole column; it is destructive and supports `--dry-run` |

`task derive` and `task report --state done` have been removed;
`task add --parent/--follow-up-of` and `task finish` replace them.

---

## Design principles

1. **The fixed `.trellis/` directory is the source of truth.** Its artifacts are committed Markdown; the
   JSON ledger is an index and an audit trail. `reindex` can rebuild it.
2. **No LLM in the core.** The protocol validates structure, roles, tasks and
   evidence. The model writes the content; the protocol checks it.
3. **Evidence over claims.** `task finish` refuses to close a task unless there is
   passing evidence. `inconclusive` is not a pass.
4. **No self-approval.** A gate's approver role cannot be the role that produced
   the work.
5. **Write domains are explicit.** `task claim` acquires a lease over the task's
   scope; `guard commit --staged` refuses paths outside the scope or leased by
   another task. `--observe` records what it would block without blocking.
6. **Local operation.** The optional Console reads project state and sends
   protected local Runtime controls. The foreground Runtime dispatches approved
   assignments. Both use the existing file ledger.
7. **A gate must be able to fail.** Every check has a negative control in
   `test/`; a check that cannot fail is not a check.
8. **One board, one owner.** A linked worktree shares refs but not files; only
   the main checkout owns `.trellis` unless the worktree links to it.
   New work after the plan is a change, not a reason to re-approve the plan.

---

## What this is not

- Not a project manager or a Gantt chart.
- No background scheduler or distributed DAG execution.
- Not a model or a prompt library.
- Not a multi-user server (the ledger is local; use a shared store only after
  the single-writer design is tested).
- Not a replacement for code review, CI, or a human product decision.

---

## Development

```bash
npm test              # node:test, no dependencies
node --test test/     # same
npm run coverage      # test + the coverage gate CI enforces
```

Layout:

```text
src/core/     pure domain: artifacts, tasks, gates, evidence, leases, store
src/index.mjs public library surface (import this, not a deep path)
src/cli.mjs   argument parsing, human output, JSON envelope
src/mcp/      MCP server over stdio
templates/    the files `init` writes
skills/       the agent skill `init` writes into a project
schema/       JSON Schemas for the state, task, evidence and profile
test/         node:test suites and fixtures
```

See [`SPEC.md`](SPEC.md) for the normative protocol and [`AGENTS.md`](AGENTS.md)
for the rules an agent working on this repository follows. 中文参考：
[`SPEC.zh.md`](SPEC.zh.md) · [`CONTRIBUTING.zh.md`](CONTRIBUTING.zh.md) ·
[`docs/v0.3.0-plan.md`](docs/v0.3.0-plan.md).

Contributions are welcome; see [`CONTRIBUTING.md`](CONTRIBUTING.md). Issues and
pull requests live at <https://github.com/amsonix/trellis>. Report security
issues privately, as described in [`SECURITY.md`](SECURITY.md).

---

## Acknowledgments

The stage and gate model in Trellis is informed by DeepSeek's Super Agent. This
is an independent implementation: the repository contains no code from that
project, and nothing here depends on it at runtime.

---

## License

MIT. See [`LICENSE`](LICENSE).

## Desktop client

Trellis includes an unsigned Electron desktop client for opening an existing local project center. See [the desktop client guide](docs/desktop-client.md) for development and Windows/macOS build commands. The initial desktop delivery does not include code signing, public distribution or automatic updates.
