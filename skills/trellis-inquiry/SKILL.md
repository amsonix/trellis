---
name: trellis-inquiry
description: "Ask the human the decisions a Trellis scope, architecture or plan is waiting on, using a design tree and frontier rounds, and write the answers into the existing artifacts or global decision records. 中文：Trellis 的范围、架构或计划取舍需要人类回答时使用；结论写入现有文档或全局 record。"
---

# Trellis Inquiry

Use this when a Trellis gate has human decisions left, not when the answer is a
fact you can look up. The decision is the human's; your job is to ask the right
question and write the answer into the right existing place.

## Start

- Run `trellis brief --role <role> --json` and `trellis guide <current gate>`.
- Read the target artifact: `PROJECT.md` (G0), `ARCHITECTURE.md` and ADRs (G2),
  or `ROADMAP.md`/`TASKS.md` (G3). At G1, research questions belong to the
  `trellis-research` flow and unresolved human choices become global records.
- Build a small design tree: which decisions are open, and which of them depend
  on a prior answer. Only the currently unblocked questions form the frontier.

## Ask in rounds

1. Ask only the current frontier, one round at a time. Number each question and
   give a recommended answer plus a one-line reason; do not hide decisions in a
   paragraph or ask twenty questions in one message.
2. Wait for the human's answers before the next round. Do not answer your own
   grilling question, and do not infer consent from silence.
3. For a decision that is still open or needs a durable owner:
   `trellis record add --kind decision --global --text "<question>" --owner human:<name> --by <role>:<name>`.
   Only a human may resolve that record. Link the resolved `R-NNN` where it
   affects the artifact.
4. Write accepted answers into the existing target:
   - G0: `PROJECT.md` — scope, non-goals, constraints, Acceptance.
   - G2: `ARCHITECTURE.md` and the relevant ADR; terms in `GLOSSARY.md`.
   - G3: `ROADMAP.md` exit criteria, `VERIFICATION.md`, and task rows with
     `Acceptance`/`Verification`/`Source`.
   Do not create a separate interview transcript or decision document.
5. Stop when the decisions needed by this gate are settled or explicitly owned.
   Run `trellis doc check <ARTIFACT>`; leave gate approval to the authorized
   role or human. After a gate is approved, changing its artifact makes it
   stale; do not silently rewrite it.
