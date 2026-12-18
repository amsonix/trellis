# G6 Integration guide

Use this before asking for G6. G6 is approved by a verifier or human. It does
not merge branches or deploy; it confirms that all work belongs together and
that the evidence still supports the whole result.

## What G6 verifies

- Every non-canceled task is done, has passing evidence for its acceptance
  criteria, and has passed (or been validly waived at) G5.
- No decision requiring follow-up is left without a task that references
  `RECORD#R-NNN` in `Source`; closed gaps are actually closed.
- No open decisions or gaps remain. A canceled task is visible and its reason
  is recorded; it is not silently counted as delivered.
- Cross-task interfaces, contracts, migrations, and the end-to-end oracle have
  been exercised, not only each task in isolation.
- Integration intents show who is landing on which target; a target with an
  open intent is not being changed by two writers at once.

## Method

1. Run `trellis check --stage integrating`, `trellis report --json`, and
   `trellis record list --open`.
2. Run the end-to-end verification and check evidence from the integrated
   commit/tree. If a previously accepted evidence item no longer matches the
   tree, produce current evidence or explicitly re-review it.
3. Inspect changes (`trellis change list --open`) and archive completed changes.
   A change archive requires all associated tasks to be done or canceled.
4. Ask a verifier or human to approve G6. Do not use G6 to hide a per-task
   review failure; fix the evidence or decision first.

The approval stores a `provenance` pointer (approved commit, task and evidence
counts, recent integration-intent ids) on the G6 record. It is a pointer, not a
second ledger: use the board and evidence shards at that commit for detail.

## Anti-patterns

- "Every task passed" with no cross-task test.
- Closing a decision as resolved without linking the follow-up it requires.
- Ignoring a canceled task or an open gap because the total task count is zero.
- Treating a waiver at G6 as proof that the work was verified.

## Next

After G6, G7 is the release gate. Keep the integration record (commit, target,
verification output) with the release evidence.
