---
name: trellis-debug
description: "Diagnose a failing Trellis task with a red-capable feedback loop first, then record the failing and passing evidence, retract the failed record through a reviewer/verifier, and close the task. 中文：Trellis 执行期 bug 任务使用；先造会变红的反馈环，再用证据账本闭环。"
---

# Trellis Debug

Use this for a bug-fix task on a project that already passed G4. Trellis's
evidence ledger is the record; do not create a separate bug log.

## Start

- Run `trellis brief --role executor --json` and `trellis guide G5`.
- Read the task's Acceptance, Verification, Scope and context (`trellis task
  show <T-NNN> --context`). If no task exists, stop and ask the human or
  coordinator to create a change/task before editing product code.
- Claim the task (`trellis task claim <T-NNN> --by executor:<name>`) and stay
  inside its scope.

## Loop first, then fix

1. Build a **red-capable** feedback loop that runs unattended and asserts the
   user-visible symptom (a failing test, a CLI invocation, a script, or a
   deterministic fixture). Record the command/output; a loop that can only say
   "did not crash" is not enough.
2. Minimize the reproduction while it stays red, then write 3-5 ranked
   falsifiable hypotheses before changing code. Instrument, test, and update
   the ranking.
3. Record a failing reproduction as evidence with the command and exit code
   (`trellis evidence add --task <T-NNN> --kind test --uri <path> --verdict
   fail ... --by executor:<name>`); keep the file/hash inside the project.
4. Fix inside the claimed scope. Re-run the loop and the task verification.
5. The executor cannot retract its own failed evidence. Ask a reviewer or
   verifier to retract it with a reason, then add passing evidence on the
   current tree.
6. Finish with `trellis task finish` (or `task report --state done` with a
   disposition), and save a concise root-cause/fix account with `trellis task
   report-save`. If the fix changes an architectural decision, use an ADR;
   otherwise keep the root cause in the task report.

Never approve your own gate, resolve a human decision record, or edit evidence
by hand. If you cannot build a loop or the fix exceeds the task scope, report
that instead of guessing.
