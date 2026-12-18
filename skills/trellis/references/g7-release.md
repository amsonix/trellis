# G7 Release guide

Use this before writing `.trellis/docs/OPERATIONS.md` and asking for G7. G7 is
approved by a human or operator. It is the last decision before shipping.

## OPERATIONS.md

- **Deploy**: environments, prerequisites, exact commands, expected duration,
  who may run them, and checks before and after.
- **Rollback**: the exact procedure (not "revert the change"), what makes it
  unsafe (data migrations, external side effects), who decides, and the target
  version or snapshot.
- **Monitoring**: the signals that say the system is healthy, the signals that
  say it is not, where they are visible, and the thresholds that trigger action.
- **Runbook**: symptom → check → action, escalation path, and known sharp edges.

If the project is a library or CLI, adapt these to the real release surface:
package/versioning, compatibility, signed artifacts, publish/rollback steps.

## Method

1. Rehearse the deploy and rollback on a safe target when possible; record the
   result. A rollback that has never been tried is a hypothesis.
2. Name the pre-flight checks, the post-release verification, and the owner of
   the release window.
3. Map observable signals to alerts or manual checks; avoid vanity metrics.
4. Record release evidence (artifact, commit/tree, commands, result) and keep
   the release notes/changelog consistent with the version.
5. Ask a human or operator to approve G7. Release is not approved by the role
   that produced the code.

The G7 approval stores a `provenance` pointer (commit, task/evidence counts,
integration-intent ids) and names the G6 approval it releases, so the release
record can be followed back to the integrated tree instead of only saying
"passed". The operations document at that commit remains the detail.

## After the release

Run a short retrospective against the release evidence. Record each useful
improvement as a `record`/task or an update to an existing doc, guide or ADR;
do not create a separate retrospective document. Put the validated operation
changes into `OPERATIONS.md` so the next release inherits them.

## Review checklist

- Can an operator execute deploy and rollback without reading source code?
- Are irreversible data changes and their safety window explicit?
- Does monitoring detect the failure modes named in ARCHITECTURE.md?
- Is the release scope clear (what is and is not shipped), and is the version
  recorded?
- Are post-release checks and the decision to roll back assigned?

## Anti-patterns

- A runbook that only repeats the deploy command.
- "Rollback with git" without naming the deployed version and migration state.
- No post-release verification or ownership.
- Claiming G7 without OPERATIONS.md in a profile that requires it, or waiving
  it without a recorded risk acceptance.
