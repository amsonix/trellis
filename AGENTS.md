# AGENTS.md — working on Trellis

This repository is the reference implementation of the protocol in
[`SPEC.md`](SPEC.md). Read the spec before changing a rule.

## The one rule that matters

**A rule that cannot fail is not a rule.** Every blocking check in `src/core/`
needs a negative control in `test/`: a fixture that makes it fail. If you add a
check, add the case that proves it can be red.

## Layout

```text
src/core/       pure domain; no network, no clock, no process.exit
src/cli.mjs     argument parsing, human output, JSON envelope
src/mcp/        MCP server over stdio
templates/      the files `init` writes into a new project
skills/         the agent skill `init` writes into a project
schema/         JSON Schemas for the state, task, evidence and profile
test/           node:test suites and fixtures
```

- Keep `src/core/` free of filesystem and terminal concerns where possible.
  `util.mjs` is now the only core module that imports `node:fs`; everything else
  goes through its helpers. `store.mjs` owns the state file. `npm run health`
  prints the current list and fails when it grows.
- Do not add a runtime dependency without a written reason; the project is
  intentionally dependency-free.
- `node --test` must pass before a change is called done.

## Commands

```bash
npm test
node bin/trellis.mjs --help
node bin/trellis.mjs init /tmp/pp-check
node bin/trellis.mjs status --dir /tmp/pp-check
node bin/trellis.mjs guide G1
```

## Protocol discipline for agents

The management directory is fixed at `<project>/.trellis/`. `init` may
run on an existing project; it must never overwrite `README.md`, `TASKS.md`,
`docs/` or any other existing file.

When you use this protocol on a real project:

1. **Read `status` and `next` before writing.** Do not guess the stage.
2. **Do not approve a gate for work you produced.** The approver role is part
   of the protocol; a self-approval is a bug in the process.
3. **A `done` report needs passing evidence.** Add the evidence first; a report
   without it is refused. If `Acceptance` is numbered (`A1: ...; A2: ...`),
   every criterion needs a passing item and `--proves` names the criterion.
4. **Claim a task before writing its scope.** `task claim` creates the lease;
   `guard commit` uses it.
4b. **One board, one owner.** Work in the main checkout or pass `--dir <main>`;
   a linked worktree with its own `.trellis` copy is refused (`BOARD_NOT_CANONICAL`).
   New work after the plan is a **change** (`change add`), not a new plan gate.
4c. **Read the stage guide before filling an artifact.** `trellis guide <G0..G7>`
   (or `brief.guide`) names the method and approver checklist. Guides are
   advisory; `doc check` is structural. A question that needs a human decision
   at G1 uses a global `record`, not a task (the board is gated before G3).
4d. **Use companion skills for their method, and write into existing artifacts.**
   `trellis-research` (G1 host web research → `RESEARCH.md`), `trellis-inquiry`
   (human decision rounds → target artifact/global records), `trellis-domain`
   (terms/invariants/ADRs), `trellis-review` (G5/G6 two-axis review → evidence,
   records, task reports), `trellis-debug` (red loop → evidence ledger/task
   report). Never create a second research/review/domain document, resolve a
   human decision, or approve your own gate.
5. **Ask one concrete question when blocked.** Use `task ask`, which records the
   question as a decision record without changing the task's status; only a
   human answers it.
6. **Use `--observe` before enforcing a guard.** Record what it would block;
   review the audit; then make it block. A waiver may carry `--until`; an
   expired waiver is a failing check and must be decided again.
7. **Do not edit `.trellis/evidence.json` by hand.** Use
   `evidence add`; the record needs an id, a producer and a verdict.

## What is intentionally missing

- Measurement guard (shared target / renderer identity).
- File-level write enforcement; the guard is commit-time only.
- DSH-specific plugin; the MCP server (`bin/trellis-mcp.mjs`) is the generic
  tool surface.
- SQLite / HTTP / multi-host.

Those are roadmap items, not invariants of the current version. Do not describe
them as implemented in `README.md` or `SPEC.md` without also adding the code and
the negative control.
