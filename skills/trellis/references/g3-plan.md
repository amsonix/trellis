# G3 Plan guide

Use this before writing `ROADMAP.md`, `VERIFICATION.md`, and `TASKS.md`. G3 is
approved by a human; it makes the delivery shape checkable. The plan is a
contract, not a calendar.

## ROADMAP.md

- Each milestone has a name, a status, a goal phrased as an outcome, and
  checkable **Exit criteria**.
- The first milestone is the smallest result that proves the project; later
  milestones build on it.
- Milestones describe end states, not a list of activities. A milestone with no
  observable outcome is a phase, not a milestone.
- Keep the ordering and dependencies honest; parallel work must not depend on
  incomplete work.

## VERIFICATION.md

- **Strategy**: which level (unit, integration, end-to-end, manual, review)
  verifies which kind of claim; what is deliberately not checked.
- **Oracle**: what tells a correct result from an incorrect one; what the
  oracle cannot see.
- **Fixtures**: inputs, golden outputs, seeds, environment, how they are
  refreshed, and how a no-op fixture is rejected.
- **Evidence**: how each acceptance criterion maps to an evidence kind. Include
  negative controls for checks that are supposed to fail, and say how a
  changing tree invalidates evidence.

## TASKS.md

- One task is a unit of work with one role, a bounded scope, a testable
  acceptance statement, a verification command or review, dependencies, and a
  source (`ROADMAP#M0/exit-1`, or `CHANGE#C-001` for later change work). When a
  task implements a G0 project acceptance, include its stable `PROJECT#AC-N`
  reference too. When it depends on G1 research, cite the finding as
  `RESEARCH#F1` (or its open question as `RESEARCH#Q1`); when it relies on a G2
  architecture decision, cite the ADR as `ADR#0001`.
- Break work down until one executor can finish and verify it. Avoid tasks like
  "implement everything"; avoid one-line tasks that only move a file.
- Scope overlap is a warning, not a substitute for a dependency; claim-time
  leases and `guard commit` enforce write ownership. Use `task claim` before
  writing.
- Normal work inside an approved milestone should not reopen G3. Work after the
  plan that is a new proposal is a **change**, not a new plan gate. G4 checks
  the task graph; G5 is the per-task review gate.

## Vertical slices and blocking edges

When a plan trade-off needs a person, use `trellis-inquiry` to run a human
decision round rather than guessing.

Create tracer-bullet tasks: each slice is a narrow, complete path through the
layers, demoable or verifiable in one fresh context, not a horizontal layer
("build the API", then "build the UI"). Put prefactoring before the slice it
unblocks. If a wide mechanical refactor cannot stay green in one slice, plan it
as expand -> migrate in batches -> contract, with each batch a task that keeps
the build green.

Declare real blockers as `Depends on`; a task with no blockers can start
immediately. Do not add a dependency just because two tasks touch the same
directory: that is a scope-overlap warning and is enforced by claim leases.
Each task's `Source` names the ROADMAP exit criterion it serves (later, a
`CHANGE#C-NNN`) and, when applicable, the G0 acceptance it implements
(`PROJECT#AC-N`) and G1 finding/question it depends on (`RESEARCH#F-N` or
`RESEARCH#Q-N`) and G2 decision it relies on (`ADR#NNNN`); a task without a
source is an orphan. `plan coverage --strict` checks these references and that
PROJECT acceptance links to tasks. Do not publish a second ticket list or spec
file: project intent remains in the upstream artifacts, the task row is its
execution contract, and `TASKS.md` is the action board.

## Before asking for G3

Run `trellis plan coverage --strict` (it exits `3` on the same gaps G3 blocks
on) and close uncovered PROJECT acceptance, invalid links and uncovered exits of
active milestones; review the full output for planned milestones too. Run
`trellis doc check ROADMAP` and `trellis doc check VERIFICATION`. Check that
each active task has a source and a verification step.

Then run `trellis plan trace` to walk the chain from PROJECT acceptance through
RESEARCH/ADR references to ROADMAP exits, tasks and evidence. It reports
dangling references, uncited research/ADRs and exits with no upstream PROJECT
link; `--strict` exits `3` on a break. It checks reachability only: a green
trace is not proof that a task implements a criterion correctly.

## Approver checklist

- Can a person tell when each milestone is done without asking the author?
- Do exit criteria map to tasks and evidence?
- Is the oracle independent of the implementation, with failure cases named?
- Are scopes narrow enough for one owner and disjoint enough to run in parallel?
- Is research needed for a task actually available, and are dependencies real?

## Anti-patterns

- Milestones that are dates or activity lists.
- Acceptance criteria that repeat the task title.
- "We will test it" with no command, oracle, or negative control.
- Tasks whose scope is the whole repository to avoid planning.
