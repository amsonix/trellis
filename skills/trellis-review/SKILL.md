---
name: trellis-review
description: "Prepare a Trellis G5 task review or G6 integration review on two independent axes, Standards and Spec, and route findings into evidence, records and tasks instead of a separate review file. 中文：Trellis 的 G5/G6 评审时使用；按 Standards 与 Spec 两轴检查，结果写回证据/记录/任务。"
---

# Trellis Review

Use this for a Trellis G5 per-task review or a G6 integration review. It
prepares findings; the authorized reviewer/verifier or human still owns the gate
decision and must not review work they produced.

## Start

- Run `trellis brief --role reviewer --json` (or `verifier` for G6), `trellis
  guide G5` (read `G6` for integration), and `trellis check --stage executing`
  (use `--stage integrating` at G6).
- Read the task context (`trellis task show <T-NNN> --context` for G5), the
  `Acceptance` criteria, `Source` references, diff/commit, and existing
  evidence. Use `trellis verify <T-NNN>`.

## Two axes, kept separate

Review the change on two axes. When the host supports subagents, give each axis
its own fresh-context reviewer so one axis does not mask the other.

- **Standards**: written project rules (AGENTS.md, docs, style). Cite the rule.
  Judgement-based smells are labelled as judgement calls, not hard violations.
  Skip anything tooling already enforces.
- **Spec**: the task's Acceptance and Source (ROADMAP/parent/change) and the
  originating requirement. Report missing or partial requirements, scope
  creep, and behavior that looks implemented but is wrong. Quote the
  requirement.

Keep the reports side by side; do not merge them into one score. A change can
pass Standards and fail Spec, or the reverse.

## Put findings into Trellis

- A concrete gap → `trellis record add --kind gap --from <T-NNN> --text "..."
  --severity ... --by reviewer:<name>` (or a follow-up task/change for work).
- A decision needing a human → a global decision record; do not resolve it
  yourself.
- Missing or stale evidence → ask the executor to add it; do not rewrite
  evidence by hand. A review that itself verifies an acceptance item can be
  recorded with `trellis evidence add --kind review --task <T-NNN> --uri
  <review-ref> --verdict pass|fail --proves ...`.
- Put the narrative summary in `trellis task report-save`; do not create a
  standalone review file.
- At G5 the reviewer role may decide the gate after the evidence is correct; at
  G6 a verifier or human does. Never approve a gate for work you produced.

Stop after reporting findings/evidence and any required gate decision. Do not
silently change product code in a review.
