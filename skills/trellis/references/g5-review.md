# G5 Task review guide

Use this while executing a task and before its G5 review. G5 is per-task and is
approved by a reviewer (not the producer). A task is not integrated until its
evidence and review are accepted.

## Evidence first

- Acceptance criteria that are numbered (`A1: ...; A2: ...`) must each be
  covered by a passing evidence record; use `--proves A1,A2` on the evidence.
- Prefer evidence a reader can reproduce: a command, a test, a log, a review
  record, or a document. Include a commit or file hash where the command
  creates one.
- `asserted` is a claim; `machine` carries a command and exit code (Trellis
  checks their consistency, not the truth of the command's output);
  `independent` is produced by a human, reviewer, or verifier.
- A failing or inconclusive record is not a pass. A reviewer/verifier can
  retract a bad record; the record stays in the ledger and the retraction is
  audited. Do not edit evidence by hand.

## Reviewer checklist

- Does every acceptance criterion have a passing item, and do `--proves` IDs
  match the criteria?
- Is the evidence from the right scope and commit, and would it fail if the
  change were broken or missing?
- Are the verification command and exit code consistent with the verdict?
- Are known limits, flaky tests, or manual steps stated honestly?
- Would approving this task require approving work you produced? If so, ask a
  different reviewer.

## Method

1. Run `trellis check --stage executing`, `trellis verify <T-NNN>`, and inspect
   the task context (`trellis task show <T-NNN> --context`).
2. If a delivery claim is unsupported, add a failure record or ask the executor
   for evidence; do not rewrite the task to make it pass.
3. Approve G5 with `trellis gate G5 --approve --task <T-NNN> --by reviewer:<name>`.
4. Open gaps/decisions belong in `record`; do not hide them in a review note.

## Two review axes

The installed `trellis-review` companion skill runs this review; `trellis-debug`
runs the bug-fix loop below. Keep the reports separate, preferably with parallel
fresh-context reviewers when the host supports them:

- **Standards**: written project rules (AGENTS.md, docs, style) plus
  judgement-based smells. Cite the rule; mark a smell as a judgement call, not
  a hard violation.
- **Spec**: the task's Acceptance and `Source` (ROADMAP, parent/change) and the
  originating requirement. Report missing/partial requirements, scope creep,
  and places that look implemented but do the wrong thing.

Do not merge the two axes into one score or let one hide the other. Findings
become `record`s, follow-up tasks or evidence requests. The reviewer role
decides G5; an agent cannot approve work it produced.

## Bug fixes: loop first

For a bug task, first build a feedback loop that goes red on this bug and
asserts the user-visible symptom. Minimize the reproduction after it is red;
only then rank 3-5 falsifiable hypotheses and instrument/fix. Record the
failing reproduction as evidence, apply the fix, have a reviewer/verifier retract
the failed record (the producer cannot), add passing evidence on the current
tree, and close with a task report. If the diagnosis changes an architectural
decision, write an ADR; do not start with an untested theory.

## Anti-patterns

- "Tests pass" with no command, output, or scope.
- Marking a task done to close a milestone while evidence is missing.
- Self-review by the executor or a role that produced the work.
- Using a later gate to excuse an incomplete per-task review.
