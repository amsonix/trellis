---
id: OPERATIONS
project: {{PROJECT_NAME}}
stage: releasing
owners: [operator]
version: 1
created: {{DATE}}
---

# Operations

> Writing guide and approver checklist: run `trellis guide G7`.
> Gate checks only the required structure; the guide covers method and review.

## Deploy

- Environments, prerequisites, command, expected duration, who may run it.
- What is checked before and after the deploy.

## Rollback

- The exact command or procedure.
- What data or migrations make a rollback unsafe.
- Who decides to roll back.

## Monitoring

- The signals that say the system is healthy.
- The signals that say it is failing, and where they are read.

## Runbook

- Symptom -> check -> action.
- Escalation path and contact.
