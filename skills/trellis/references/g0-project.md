# G0 Project guide

Use this before writing `.trellis/PROJECT.md`. G0 is a human decision: is this
problem real, bounded, and worth doing? The structure check only proves the
document has the required headings; this guide is how a writer and approver
judge the content.

## Decision served

State the project's reason to exist in one paragraph: who is hurt by the
current situation, what outcome would change that, and what the first useful
deliverable is. If this cannot be said without naming a solution, keep the
problem and the proposed solution separate.

## What good looks like

- **Problem**: observable evidence of the problem (a report, a user story, a
  failing workflow), not a preferred implementation.
- **Users**: named roles or segments and what they do today. "Everyone" is not
  a user.
- **Scope**: the first deliverable, its boundary, and the interface to the
  outside world. Prefer a vertical slice over a layer.
- **Non-goals**: things a reasonable reader might expect but this project
  deliberately excludes, each with a short reason.
- **Constraints**: fixed deadlines, platforms, compatibility, budget, legal,
  privacy, security, and dependencies you cannot choose.
- **Acceptance**: numbered, checkable project outcomes (`AC-1: ...; AC-2: ...`)
  with a person, command, test, or review record that can decide each one. These
  IDs are stable upstream references (for example `PROJECT#AC-1`); task-local
  acceptance uses its own `A1`, `A2` IDs. An acceptance item that cannot fail is
  not an acceptance item.

## Method

1. Write the problem statement before any solution words; rewrite it if it
   already contains the solution.
2. Identify the user and a concrete before/after scenario.
3. Choose the smallest deliverable that proves value; list what is excluded.
4. Turn each success claim into a checkable project acceptance criterion with a
   stable `AC-N` ID.
5. Write assumptions and risks openly; if an assumption needs research, mark
   it as an open question for G1 instead of hiding it in prose.

## Eliciting scope decisions

When the scope or acceptance is still fuzzy, run the human decision loop:

The installed `trellis-inquiry` companion skill runs this loop when available.

- List which choices are actually open (scope boundary, non-goals, acceptance,
  constraints) and what each one depends on.
- Ask only the questions whose prerequisites are already settled. Number them,
  give each a recommended answer and why, then wait for the human's answers
  before the next round. Do not ask a wall of questions in prose.
- Record an unanswered scope decision with
  `trellis record add --kind decision --global --text "..." --owner human:<name>
  --by architect:<name>`; only a human resolves it.
- Write the answer into `PROJECT.md` (scope, non-goals, acceptance), not into a
  separate interview transcript. Stop when those sections are explicit.

## Approver checklist

- Can two readers describe the same scope from this document?
- Is there evidence of the problem, not only an idea?
- Is every acceptance criterion observable and assigned to a check or review?
- Are non-goals and hard constraints explicit?
- Are remaining unknowns named?

## Anti-patterns

- A solution pitch disguised as a problem statement.
- Unbounded scope ("build the platform") with no first slice.
- Acceptance criteria that only say "works" or "is fast" without a threshold.
- Silently excluding the hard constraint (platform, security, legal, budget).

## Next

Run `trellis doc check PROJECT`. Ask a human to approve G0 with
`trellis gate G0 --approve --by human:<name>`; do not self-approve.
