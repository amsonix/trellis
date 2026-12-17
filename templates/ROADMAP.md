---
id: ROADMAP
project: {{PROJECT_NAME}}
stage: plan
owners: [architect]
version: 1
created: {{DATE}}
---

# Roadmap

> Writing guide and approver checklist: run `trellis guide G3`.
> Gate checks only the required structure; the guide covers method and review.

## M0 Foundation

**Status:** planned

**Goal:** the repository builds, tests and documents a first vertical slice.

Exit criteria:
- [ ] Build, test and lint pass on a clean checkout.
- [ ] The README explains how to run the first slice.
- [ ] The first release has a version and a changelog entry.

**Non-goals:** deployment beyond the development environment.

## M1 First useful slice

**Status:** planned

**Goal:** one user can complete the core task end to end.

Exit criteria:
- [ ] Each numbered PROJECT acceptance (`PROJECT#AC-N`) is linked from at least one task Source.
- [ ] A reviewer can reproduce the result from the README.
