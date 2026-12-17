# G1 Research guide

Use this before filling `.trellis/docs/RESEARCH.md`. G1 is approved by an
architect or a human; the gate requires the document to exist (or an explicit
waiver). This guide improves the questions, sources, and decisions behind it.

## Decision served

Start with the decision this research must unlock, for example "choose the
storage model for ARCHITECTURE.md" or "confirm that a required API can meet
the latency and licence constraints". Name the decision owner. Research that
does not change a decision is optional; say why it is worth the cost.

## The question map

At G1 there is no task board yet (`task add` is gated before plan approval).
Use `Questions` as a small map in `RESEARCH.md`, not as tasks:

| Q | Question | Type | Blocks | Owner | Status |
|---|---|---|---|---|---|
| Q1 | ... | desk / human / spike / external | decision or ADR | role:name | open / answered / out-of-scope |

Use one row per decision-relevant question. Give each question a stable name
so later documents can cite `RESEARCH#Q1`.

- **desk**: documents, source code, papers, standards, or other material the
  agent can inspect now.
- **human**: a value or priority choice that belongs to a person. Record a
  blocking human decision with `trellis record add --kind decision --global
  --text "..." --owner human:<name> --by architect:<name>`. A human resolves it
  with `trellis record resolve R-NNN --resolution "..." --follow-up
  required|none --by human:<name>` and the research links `R-NNN`. Never answer
  your own decision record.
- **spike**: a timeboxed experiment only with explicit human permission; link
  its output and result. Do not turn it into production code.
- **external**: an action needing hardware, an account, or another owner;
  record owner and blocker instead of pretending the question is answered.

Keep questions that are not sharp enough yet under `Unknowns` (the fog). Keep
things deliberately not investigated under `Out of scope`.

## Evidence rules

1. Prefer primary sources: standards, specifications, source code, papers,
   official documentation, or first-party data. Vendor blogs and summaries are
   secondary; label them.
2. Register every source once under `Sources` as `S1`, `S2`, ... with title,
   URL/path/commit, access date, and primary/secondary type.
3. In `Findings`, separate facts from inference: one-sentence answer, source
   IDs, confidence (high/medium/low), decision impact, and the strongest
   counter-evidence or alternative you considered.
   Give each finding its own stable `F1`, `F2`, ... ID and retain the related
   question ID in the heading (for example `F1 — Q1 — answer`). Downstream tasks
   may cite the exact question (`RESEARCH#Q1`) or, preferably, the finding
   (`RESEARCH#F1`). A finding ID names an answer; a question ID names the
   decision-relevant question even if it is still open.
4. State what is not known. An `Unknowns` entry has an owner and a way it will
   be resolved; "not found" is not "confirmed absent".
5. Stop when the blocking questions have enough evidence for the decision.
   Do not keep searching for completeness.

## Suggested shape

The required headings remain `Questions`, `Prior art`, `Unknowns`, `Risks`.
Add `Decision served`, `Findings`, `Out of scope`, and `Sources` where useful.
Keep `RESEARCH.md` as the index and decision record; link long raw notes from
it instead of pasting every excerpt.

## Executing the loop

The companion `trellis-research` skill implements this guide. Trellis core has
no network access, model, or execution engine: the host agent supplies the
search, fetch, file and subagent tools.

- Use one fresh-context background agent per independent `desk` question when
  the host supports subagents. Give it one narrow question, the source rules
  above, and an explicit instruction not to invoke `trellis-research` (or any
  research skill) again or spawn further research agents.
- A background agent returns findings and citations to the main session; do not
  let multiple agents edit `.trellis/docs/RESEARCH.md` concurrently. The main
  session is the single writer and the final result belongs only in this file,
  not in a parallel research file or tracker map.
- A `spike` needs explicit human permission and a timebox; link the throwaway
  artifact and verdict in Findings or Unknowns, not in product code.
- If the host has no web/search tool, put the limitation in Unknowns/External.
  Do not fabricate a source or write "confirmed absent" from a failed search.
- After G1 is approved, editing RESEARCH.md makes G1 stale. New questions use a
  re-approval or the change/task flow; do not silently expand the artifact.

## Approver checklist

- Is the decision named, and does every blocking question connect to it?
- Is each factual claim traceable to a dated source, with primary sources
  preferred?
- Are inference, confidence, limits, conflicts, and counter-evidence visible?
- Are human decisions recorded and resolved by a human, not the agent?
- Are unresolved unknowns owned, and is anything explicitly out of scope?
- Would an architect know what to do after reading only this document?

## Anti-patterns

- A tool list with no question or decision.
- Conclusions without sources, or source dumps without conclusions.
- Treating a prototype result as proof for all workloads.
- Hiding assumptions in a recommendation instead of listing them as unknowns.

## Next

Run `trellis doc check RESEARCH`; ask the architect/human to approve G1. Once
G1 is approved, editing `RESEARCH.md` makes G1 stale; do not silently expand the
research afterward. Use a new question or a change when new work arrives.
