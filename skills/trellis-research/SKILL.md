---
name: trellis-research
description: "Research a Trellis G1 question against primary sources and write the cited result into .trellis/docs/RESEARCH.md. Use at Trellis discovery/G1, or when the user asks for trellis-research. 中文：Trellis G1 调研、查一手资料并把结论写入 RESEARCH.md 时使用。"
---

# Trellis Research

Research is a process whose result belongs in the G1 artifact
`.trellis/docs/RESEARCH.md`. Do not leave a separate research file or a second
map as the source of truth.

## Start

1. Run `trellis brief --role architect --json` and confirm the project is in
   Trellis discovery with G1 pending.
2. Read the method with `trellis guide G1` (or
   `.agents/skills/trellis/references/g1-research.md`) and read
   `.trellis/docs/RESEARCH.md`. If the file is absent, use
   `trellis doc scaffold RESEARCH --by architect:<name>`.
3. If G1 is already approved, do not silently edit RESEARCH.md: that makes G1
   stale. Tell the human and ask whether to re-open G1 or create a change/task.

Trellis itself has no web access, model or execution engine. Use the host's own
search, fetch, browser, file and subagent tools. If the host has no network
tool, record the limitation; never invent a source.

## Work the question map

1. Name the **Decision served** (the choice this research must unlock, its
   owner, and what would change the choice).
2. Fill the `Questions` table in RESEARCH.md. Each row has a stable `Q` id,
   type (`desk`, `human`, `spike`, `external`), what decision it blocks, an
   owner and a status.
3. Keep enough scope for the decision. Put questions not yet sharp enough under
   `Unknowns`, deliberately excluded questions under `Out of scope`, and stop
   when every blocking question has enough evidence or a named owner.

## Resolve one question

- **desk (AFK)**: use one fresh-context background agent per independent
  question when the host supports subagents. Give it one narrow question, the
  Decision served, and these rules:
  - use primary sources (official docs, source code, specs, first-party APIs);
    cite a URL, file path or commit and an accessed date for every claim;
  - distinguish fact, inference, confidence, limitations and counter-evidence;
  - do not invoke `trellis-research` or any research skill again and do not
    spawn further research agents;
  - do not edit `.trellis/`; return the result and citations to this session.
  When the host has no subagents, do the reading in this session.
- **human (HITL)**: record the decision, do not answer it yourself:
  `trellis record add --kind decision --global --text "<question>" --owner human:<name> --by architect:<name>`.
  Stop and ask the human. Only a human can resolve that record. Link `R-NNN`
  in RESEARCH.md once resolved.
- **spike**: only with explicit human permission and a timebox. Link the
  throwaway artifact and its verdict in `Findings` or `Unknowns`; do not merge
  prototype code into the product.
- **external**: record what access, hardware or owner is needed; do not
  masquerade it as answered.

## Integrate into RESEARCH.md

You are the single writer of `.trellis/docs/RESEARCH.md`:

- update the Questions status and move the answered question into `Findings`;
- each finding gets the answer, source ids, confidence, design impact, and
  counter-evidence/limitations;
- register every source under `Sources` as `S#` with title, URL/path/commit,
  access date, and primary/secondary type; use links for long raw notes;
- put unresolved items in `Unknowns` with an owner and resolution path; put
  excluded questions in `Out of scope`.

A background agent's output or a staging note is temporary input only. Do not
commit a parallel research document or make it a second source of truth.

## Stop and hand off

Run `trellis doc check RESEARCH`. Leave G1 for the architect/human to approve:
never approve or waive a gate, and never resolve a human decision record
yourself. A research run is complete when the blocking questions are answered
or explicitly owned, the findings are cited in RESEARCH.md, and the document
passes the structural check.
