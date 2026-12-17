# G2 Architecture guide

Use this before writing `.trellis/docs/ARCHITECTURE.md` (and optional
GLOSSARY/INVARIANTS). G2 is approved by an architect or human.

## Decision served

Describe the system boundary and the decisions that constrain later work. A
good architecture document lets an implementer make a local choice without
guessing the global one.

## What good looks like

- **Context**: the system, external actors, external dependencies, and what is
  outside the boundary. A diagram is expected; keep it readable.
- **Containers**: deployable/runnable units with responsibility and interface,
  in the required Markdown table. Say what each owns.
- **Components**: responsibilities, owned data, collaborators, and boundaries
  where failure can be isolated.
- **Data model**: source of truth, ownership, lifecycle, consistency,
  retention, and migrations. Name what is derived.
- **Interfaces**: producer, consumer, contract, versioning, compatibility,
  and failure behaviour. Include idempotency and retry semantics where relevant.
- **Failure modes**: timeouts, partial failure, retries, backpressure,
  degraded modes, and how the system recovers.
- **Security**: trust boundaries, data classification, authentication and
  authorization, secrets, and abuse cases.
- **Deployment**: topology, environments, rollout, configuration, and rollback
  assumptions.
- **Observability**: logs, metrics, traces, alerting signals, and the runbooks
  that use them.
- **Open questions**: unresolved items; each has an owner and what would close it.

Record consequential choices as ADRs in `.trellis/docs/adr/` with context,
options, decision, consequences, and status. An ADR is one decision, not a copy
of the whole architecture document. Downstream tasks that rely on one should
cite its stable `ADR#0001` reference in `Source`. Update the glossary when a
term has a project-specific meaning.

## Domain language and decisions

The installed `trellis-domain` companion skill runs this discipline when
available; `trellis-inquiry` covers unresolved human trade-offs.

Use the project's domain model as a working instrument, not a glossary of
synonyms:

- Challenge a fuzzy or overloaded term with a concrete question: does "account"
  mean the customer or the login identity? Propose a precise canonical term.
- Stress-test relationships with edge-case scenarios and check what the code
  actually does. If the code and the stated model disagree, surface the conflict.
- When a term is settled, write it in `GLOSSARY.md`; when an invariant must
  never break, write it in `INVARIANTS.md`. These live under `.trellis/docs/`,
  not at new root paths.
- Offer an ADR only when all three are true: the decision is hard to reverse,
  it will surprise a future reader without context, and it was a real trade-off
  between alternatives. Skip ADRs for reversible or obvious choices. Each ADR
  states context, alternatives, decision and consequences.

## Spikes

If a design question cannot be settled by reading, run a throwaway spike only
with explicit human permission and a timebox: keep it easy to run, do not add
persistence, tests or polish, and capture the verdict plus a link to the artifact
in `RESEARCH.md` or under `Open questions`. Never merge prototype code into the
product; use the validated decision instead.

## Review checklist

- Are the system boundary, external dependencies, and excluded concerns clear?
- Does every container have a responsibility and a defined interface?
- Are quality attributes (latency, availability, cost, security, compatibility)
  stated where they constrain the design?
- Are data ownership, migrations, and failure behaviour explicit?
- Do ADRs show the alternatives and the reason the chosen one won?
- Can a reviewer trace each major decision to a requirement or research
  finding rather than a preference?

## Anti-patterns

- Listing frameworks and libraries instead of boundaries and contracts.
- A diagram that omits people, external systems, or data stores.
- Assuming the happy path and naming no failure modes.
- Hiding a large architectural choice in a component bullet with no ADR.
- Copying a template's example text as if it were this project's design.

## Next

Run `trellis doc check ARCHITECTURE` (and `trellis doctor` for ledger health).
Ask an architect or human to approve G2; do not self-approve.
