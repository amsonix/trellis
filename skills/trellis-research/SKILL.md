---
name: trellis-research
description: "Research a Trellis G1 question against primary sources and write the cited result into .trellis/docs/RESEARCH.md. Use at Trellis discovery/G1, or when the user asks for trellis-research. 中文：Trellis G1 调研、查一手资料并把结论写入 RESEARCH.md 时使用。"
---

# Trellis Research

Route G1 external research into the existing artifact `.trellis/docs/RESEARCH.md`.
The method lives in `trellis guide G1`; this skill only routes.

1. Confirm `trellis brief --role architect --json` shows discovery with G1 pending.
2. Read `trellis guide G1` and `.trellis/docs/RESEARCH.md` before researching.
3. Use the host's own search, fetch and subagent tools. One fresh-context
   background agent per narrow question; it must not invoke research again or
   spawn further research agents. The main session is the single writer.
4. Put questions, findings, sources, unknowns and out-of-scope into the existing
   sections. Human decisions are global `record`s; only a human resolves them.
5. Run `trellis doc check RESEARCH`, then stop. Never approve or waive G1; after
   G1 is approved, editing RESEARCH.md makes it stale.

Never create a separate research file or map. If the host cannot reach the web,
record Unknowns/External instead of inventing a source.
