# Two offline clients, one Trellis board

Run this from the repository root with Node.js 20 or newer:

```sh
node --test test/agent-handoff.test.mjs
```

The test runs two local Node.js processes, not models. It uses a fresh temporary project, local CLI commands and synthetic actors. No accounts, API keys, network access or changes to the current project board are needed. The fixture approvals apply **only** to that temporary project. The test removes the fixture after both clients exit.

## What the test proves

1. The coordinator requests `next --batch 2 --role executor --context`. A and B start the selected tasks under different identities. A writes `[2,3]` to `numbers.json`; B writes `4` to `factor.json`.
2. Both clients pause before finishing. The parent checks distinct process IDs and reads **both** non-overlapping leases at once. This is the synchronization point; elapsed time is not proof of parallel ownership.
3. A deliberate conflict probe is refused with `LEASE_CONFLICT`. A dependent task is refused with `TASK_BLOCKED_BY_DEPENDENCY`. The domain-level completion guard rejects an attempt without evidence (`EVIDENCE_REQUIRED`); the CLI's `task report` does not support setting `done` directly. Neither the board nor the leases may change on these refusals.
4. Each upstream client finishes with a local verification command and an archived report. After A finishes, C must still wait for B. After B finishes, a new `next` response selects C.
5. B starts C, reads both reports by ID, and uses the reported paths to load the two inputs. Its result is `20`. An independent verifier checks `(2 + 3) × 4`; altering either input in a copy must reject the old answer with `STALE_ANSWER`.
6. All three work tasks must have distinct report IDs, matching evidence and successful `verify` results. The conflict probe is canceled, all leases are released, and both clients must exit normally.

## Reading the result

Expect one passing test and no cancellations or skips. A timeout, unexpected refusal code, missing report, unchanged answer accepted for altered inputs, or abnormal worker exit is a failure. To run the related concurrency and report regressions too:

```sh
node --test test/agent-handoff.test.mjs test/concurrency.test.mjs test/reports.test.mjs
```

This covers board coordination only. It does **not** establish host availability, authenticated model identity, cross-provider execution or browser refresh behavior. Those require separate evidence.

## Reproduce from a clean source checkout

Use Node.js 20 or newer, npm and Git in a source tree containing these features.
The npm package includes the CLI, browser assets, adapters and guides. For the
following checks use the repository, which also contains the test fixtures.
No install, provider configuration or third-party service is required.

```sh
node bin/trellis.mjs ui --help
node bin/trellis.mjs run --help
node --test test/agent-handoff.test.mjs test/runtime-*.test.mjs
node --test
npm run health
npm pack --dry-run --json
```

The runtime tests use scripted events and local workers. The CLI fixture
launches a temporary fake DSH on Unix. Windows covers its preview only.
Check that the package includes `src/console/index.html`, scripts, styles,
`src/runtime/` and both language editions, with no `.trellis/`, `.scratch/` or
run summaries. To check the UI, follow the [empty-board walkthrough](../README.md#trellis-console-and-local-handoff).
Check the online indicator and compare the stage with `node bin/trellis.mjs status --dir "$demo"`
in a shell with the same demo directory. Stop the service with Ctrl-C.
The [real host procedure](host-orchestrator.md) requires separate authorization.
