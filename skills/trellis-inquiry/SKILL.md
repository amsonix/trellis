---
name: trellis-inquiry
description: "Ask the human the decisions a Trellis scope, architecture or plan is waiting on, using a design tree and frontier rounds, and write the answers into the existing artifacts or global decision records. 中文：Trellis 的范围、架构或计划取舍需要人类回答时使用；结论写入现有文档或全局 record。"
---

# Trellis Inquiry

Route a human-decision session into the existing target artifact or a global
decision record. The method (design tree, frontier rounds) lives in the guide
for the current gate; this skill only routes.

1. Run `trellis brief --role <role> --json` and `trellis guide <current gate>`.
2. Read the target: `PROJECT.md` (G0), `ARCHITECTURE.md`/ADRs (G2), or
   `ROADMAP.md` and `TASKS.md` (G3).
3. Ask only the current frontier; the human answers. Record an unresolved choice
   with `trellis record add --kind decision --global ...`; only a human resolves it.
4. Write accepted answers into the existing artifact. No interview transcript or
   parallel decision document.
5. Run `trellis doc check <ARTIFACT>`, then stop. Never approve a gate; changing
   an approved artifact makes that gate stale.
