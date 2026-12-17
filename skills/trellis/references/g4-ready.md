# G4 Ready guide

Use this before asking for G4. G4 is approved by a coordinator or human after
the plan exists; it is the readiness check for execution, not a new design.

## What ready means

- Every active task has a role, a bounded write scope, dependencies that exist,
  and an acceptance statement that can be checked.
- The task graph is acyclic and the source references cover the active
  milestone exit criteria.
- Write scopes are concrete paths; overlapping scopes are resolved by
  dependencies, or accepted as a warning knowing that claim-time leases and
  `guard commit` are the real protection.
- Risks that could change the plan are visible (open records, unknowns) instead
  of being carried as hidden assumptions.
- The project is not pretending that a stale or unapproved gate is satisfied.

## Method

1. Run `trellis check --stage ready` and the task validation checks.
2. Read the task board as an executor: could you start any ready task without
   asking a design question? If not, add the missing acceptance/verification or
   a dependency.
3. Use `trellis scope suggest --task <T-NNN>` when a scope is a directory.
4. Ask a coordinator or human to approve G4; record an explicit decision if a
   concern is deferred.

## Anti-patterns

- Using G4 approval to mark speculative tasks as "ready".
- Widening a scope instead of adding a dependency or a follow-up.
- Starting implementation while Gate G4 is pending; `TASK_BEFORE_PLAN` warns and
  `TRELLIS_STRICT=1` refuses claims.
- Treating scope-overlap warnings as permission to edit the same files without
  a claim.
