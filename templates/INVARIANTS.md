---
id: INVARIANTS
project: {{PROJECT_NAME}}
stage: architecture
owners: [architect]
version: 1
created: {{DATE}}
---

# Invariants

> Writing guide and approver checklist: run `trellis guide G2`.
> Gate checks only the required structure; the guide covers method and review.

## Invariants

- No task is marked done without passing evidence.
- No two concurrent tasks share a write domain.
- A gate cannot be approved by the role that produced the work.
- The source of truth is in git; `.trellis/` is an index.
