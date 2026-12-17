---
name: trellis-domain
description: "Sharpen a Trellis project's domain language and architecture decisions: challenge terms, test edge cases against the code, update GLOSSARY.md, INVARIANTS.md, ARCHITECTURE.md and ADRs. 中文：在 Trellis 的 G2/G3 打磨术语、不变量和架构决定，并写入现有文档/ADR。"
---

# Trellis Domain

Route domain-model work into `GLOSSARY.md`, `INVARIANTS.md`, `ARCHITECTURE.md`
and ADRs. The method (challenge terms, edge cases, ADR threshold) lives in
`trellis guide G2`; this skill only routes.

1. Read `trellis guide G2`, `ARCHITECTURE.md`, `GLOSSARY.md`, `INVARIANTS.md`
   and the existing ADRs
   (all under `.trellis/docs/`).
2. Challenge fuzzy terms, test edge cases against the code, and write settled
   terms, invariants and model changes into those existing files.
3. Use `trellis adr new` only when a decision is hard to reverse, surprising
   without context, and a real trade-off.
4. Run `trellis doc check ARCHITECTURE`, then stop. Never create a parallel
   domain document; gate approval stays with the architect/human.
