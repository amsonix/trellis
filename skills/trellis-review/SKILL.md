---
name: trellis-review
description: "Prepare a Trellis G5 task review or G6 integration review on two independent axes, Standards and Spec, and route findings into evidence, records and tasks instead of a separate review file. 中文：Trellis 的 G5/G6 评审时使用；按 Standards 与 Spec 两轴检查，结果写回证据/记录/任务。"
---

# Trellis Review

Route a G5/G6 review into existing evidence, records and task reports. The method
(Standards and Spec, two axes kept separate) lives in `trellis guide G5` (read
`trellis guide G6` for integration); this skill only routes.

1. Run `trellis brief --role reviewer --json` (`verifier` at G6),
   `trellis guide G5`, `trellis check --stage executing` (use `integrating` at
   G6), and `trellis verify <T-NNN>`; read the task, Acceptance, Source, diff
   and evidence.
2. Review on two independent axes; the host may give each its own fresh context.
3. Put findings into a gap record, follow-up task/change, review evidence or
   `trellis task report-save`; never a standalone review file.
4. The authorized role alone decides G5/G6. Never approve work you produced and
   never change product code during a review.
