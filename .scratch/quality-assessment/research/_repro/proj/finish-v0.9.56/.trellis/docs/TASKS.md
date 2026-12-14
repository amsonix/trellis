---
id: TASKS
project: fixture
stage: plan
owners: [coordinator]
version: 1
created: 2026-12-14
---

# Tasks

One row per unit of work. `Scope` is a comma-separated list of path prefixes the
task may write. `Depends on` is a comma-separated list of task ids, or `-`.
`Acceptance` says what must be true; `Verification` says how it is checked.

| ID | Milestone | Title | Role | Scope | Depends on | Acceptance | Verification | Status | Priority | Created | Parent | Source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-001 | M0 | Bootstrap the project | executor | src, test, package.json, README.md | - | Build, test, and lint pass | `npm test` and CI | done | medium | 2026-12-14 | - | ROADMAP#M0/exit-1 |
| T-002 | M0 | Fixture task 1 with a reasonably long title to make cards measurable | executor | mod1/a.mjs, mod1/b.mjs | - | the fixture row 1 is accepted by the synthetic check | node -e "process.exit(0)" | done | medium | 2026-12-14 | - | - |
| T-003 | M0 | Fixture task 2 with a reasonably long title to make cards measurable | executor | mod2/a.mjs, mod2/b.mjs | - | the fixture row 2 is accepted by the synthetic check | node -e "process.exit(0)" | done | medium | 2026-12-14 | - | - |
| T-004 | M0 | Fixture task 3 with a reasonably long title to make cards measurable | executor | mod3/a.mjs, mod3/b.mjs | - | the fixture row 3 is accepted by the synthetic check | node -e "process.exit(0)" | done | medium | 2026-12-14 | - | - |
| T-005 | M0 | Fixture task 4 with a reasonably long title to make cards measurable | executor | mod4/a.mjs, mod4/b.mjs | - | the fixture row 4 is accepted by the synthetic check | node -e "process.exit(0)" | done | medium | 2026-12-14 | - | - |
| T-006 | M0 | Fixture task 5 with a reasonably long title to make cards measurable | executor | mod5/a.mjs, mod5/b.mjs | - | the fixture row 5 is accepted by the synthetic check | node -e "process.exit(0)" | done | medium | 2026-12-14 | - | - |
| T-007 | M0 | Fixture task 6 with a reasonably long title to make cards measurable | executor | mod6/a.mjs, mod6/b.mjs | - | the fixture row 6 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-008 | M0 | Fixture task 7 with a reasonably long title to make cards measurable | executor | mod7/a.mjs, mod7/b.mjs | - | the fixture row 7 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-009 | M0 | Fixture task 8 with a reasonably long title to make cards measurable | executor | mod8/a.mjs, mod8/b.mjs | - | the fixture row 8 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-010 | M0 | Fixture task 9 with a reasonably long title to make cards measurable | executor | mod9/a.mjs, mod9/b.mjs | - | the fixture row 9 is accepted by the synthetic check | node -e "process.exit(0)" | in_progress | medium | 2026-12-14 | - | - |
| T-011 | M0 | Fixture task 10 with a reasonably long title to make cards measurable | executor | mod10/a.mjs, mod10/b.mjs | - | the fixture row 10 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-012 | M0 | Fixture task 11 with a reasonably long title to make cards measurable | executor | mod11/a.mjs, mod11/b.mjs | - | the fixture row 11 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-013 | M0 | Fixture task 12 with a reasonably long title to make cards measurable | executor | mod12/a.mjs, mod12/b.mjs | - | the fixture row 12 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-014 | M0 | Fixture task 13 with a reasonably long title to make cards measurable | executor | mod13/a.mjs, mod13/b.mjs | - | the fixture row 13 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-015 | M0 | Fixture task 14 with a reasonably long title to make cards measurable | executor | mod14/a.mjs, mod14/b.mjs | - | the fixture row 14 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-016 | M0 | Fixture task 15 with a reasonably long title to make cards measurable | executor | mod15/a.mjs, mod15/b.mjs | - | the fixture row 15 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-017 | M0 | Fixture task 16 with a reasonably long title to make cards measurable | executor | mod16/a.mjs, mod16/b.mjs | - | the fixture row 16 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-018 | M0 | Fixture task 17 with a reasonably long title to make cards measurable | executor | mod17/a.mjs, mod17/b.mjs | - | the fixture row 17 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-019 | M0 | Fixture task 18 with a reasonably long title to make cards measurable | executor | mod18/a.mjs, mod18/b.mjs | - | the fixture row 18 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-020 | M0 | Fixture task 19 with a reasonably long title to make cards measurable | executor | mod19/a.mjs, mod19/b.mjs | - | the fixture row 19 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-021 | M0 | Fixture task 20 with a reasonably long title to make cards measurable | executor | mod20/a.mjs, mod20/b.mjs | - | the fixture row 20 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-022 | M0 | Fixture task 21 with a reasonably long title to make cards measurable | executor | mod21/a.mjs, mod21/b.mjs | - | the fixture row 21 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-023 | M0 | Fixture task 22 with a reasonably long title to make cards measurable | executor | mod22/a.mjs, mod22/b.mjs | - | the fixture row 22 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-024 | M0 | Fixture task 23 with a reasonably long title to make cards measurable | executor | mod23/a.mjs, mod23/b.mjs | - | the fixture row 23 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
| T-025 | M0 | Fixture task 24 with a reasonably long title to make cards measurable | executor | mod24/a.mjs, mod24/b.mjs | - | the fixture row 24 is accepted by the synthetic check | node -e "process.exit(0)" | todo | medium | 2026-12-14 | - | - |
