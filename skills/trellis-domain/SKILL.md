---
name: trellis-domain
description: "Sharpen a Trellis project's domain language and architecture decisions: challenge terms, test edge cases against the code, update GLOSSARY.md, INVARIANTS.md, ARCHITECTURE.md and ADRs. 中文：在 Trellis 的 G2/G3 打磨术语、不变量和架构决定，并写入现有文档/ADR。"
---

# Trellis Domain

Use this while architecture or plan work needs a sharper shared language. It is
an active discipline, not a request to copy a glossary template.

## Start

- Run `trellis brief --role architect --json` and `trellis guide G2`.
- Read `.trellis/docs/ARCHITECTURE.md`, `.trellis/docs/GLOSSARY.md`,
  `.trellis/docs/INVARIANTS.md`, existing ADRs, and the code touched by the
  decision.
- If a term is settled before G2 is shaped, keep the note for G2 rather than
  creating a new root-level document.

## Work the language

- **Challenge fuzzy terms**: when a word is overloaded (for example "account"
  meaning customer vs login), name the ambiguity and propose a precise term.
- **Use concrete edge cases**: invent scenarios that force a boundary between
  concepts; ask which behavior is correct instead of debating definitions in
  the abstract.
- **Cross-check the code**: when a stated behavior and implementation disagree,
  report the contradiction. Check the relevant source and tests, not memory.
- Write settled terms into `.trellis/docs/GLOSSARY.md` (Trellis paths, not a
  root `GLOSSARY.md`) and durable invariants into `.trellis/docs/INVARIANTS.md`.
  Keep implementation details out of the glossary.
- Update the relevant `ARCHITECTURE.md` sections (`Data model`, `Components`,
  `Interfaces`, `Open questions`) for model changes.

## ADR threshold

Offer an ADR only when all three are true:

1. the choice is hard to reverse;
2. a future reader would need context to understand it;
3. it resolves a genuine trade-off between alternatives.

For an ADR use the Trellis command (`trellis adr new --title "<decision>" --by
architect:<name>`), keep it under `.trellis/docs/adr/`, and include context,
alternatives, decision and consequences. Skip the ADR for reversible, obvious
choices.

## Finish

Run `trellis doc check ARCHITECTURE` (and check `GLOSSARY`/`INVARIANTS` when
changed). Do not create a parallel domain-model document. Gate approval stays
with the architect/human; never approve work you produced.
