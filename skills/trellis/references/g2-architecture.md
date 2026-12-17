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
of the whole architecture document. Update the glossary when a term has a
project-specific meaning.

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
