---
name: trellis-debug
description: "Diagnose a failing Trellis task with a red-capable feedback loop first, then record the failing and passing evidence, retract the failed record through a reviewer/verifier, and close the task. 中文：Trellis 执行期 bug 任务使用；先造会变红的反馈环，再用证据账本闭环。"
---

# Trellis Debug

Route a bug-fix task into a red-capable feedback loop and the existing evidence
ledger. The method lives in `trellis guide G5`; this skill only routes.

1. Run `trellis brief --role executor --json`, read the task context, then claim
   the task and stay inside its scope.
2. Read `trellis guide G5`. Build a red-capable feedback loop first; then
   minimize, rank hypotheses, fix and re-verify.
3. Record failing evidence; a reviewer or verifier retracts it; add passing
   evidence on the fixed tree; `trellis task finish`; save the root cause with
   `trellis task report-save`.
4. No separate bug log. Never approve your own gate, resolve a human record, or
   edit evidence by hand.
