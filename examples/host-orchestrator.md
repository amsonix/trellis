# Local dispatch and host-side delegation

## Preview a foreground run

Use the main directory of an initialized, trusted project. For a real trial,
prepare a separate fixture with two ready executor tasks with disjoint scopes
and a third executor task depending on both. Establish the required approvals
independently. Make the Trellis CLI available to the children on PATH. Use the
same version as the coordinator. Inspect the project and host profiles first.

These commands only preview. Substitute the actual task IDs, a supported Codex
model name and the project directory. Run from a checkout with these changes.

```sh
node bin/trellis.mjs next --dir "$demo" --role executor --batch 2 --context --json
node bin/trellis.mjs run --dir "$demo" --json
node bin/trellis.mjs run --dir "$demo" --assign T-001:codex:MODEL,T-002:dsh:configured --max-rounds 4 --timeout-ms 120000 --json
```

The empty README fixture is only for viewing. Assign each task at most once
and only from the current ready `next.tasks` batch. Stop on `needsUser`. In this
example T-003 depends on T-001 and T-002. Including it now would invalidate
the entire plan before either host starts. A missing host cannot launch. For
an old evidence or lease ledger, back it up and review normal CLI migration
before retrying. Preview deliberately refuses old formats.

## Authorization and stop conditions

- Confirm the exact project, all tasks, host executables and versions, models,
  provider data access, budget and limits with the operator. Obtain a receipt
  source for each host before a two-model trial. Host lookup reads PATH and
  package metadata. Independently check unknown versions. No real invocation
  is needed for the [offline tests](agent-handoff.md).
- Only with permission, repeat the assigned preview with `--authorize <confirmation>`
  using the returned `data.confirmation`. This one-use token expires after five
  minutes (`data.confirmationExpiresAt`) and is consumed before dispatch. A
  preview without assignments returns no token. The exact ordered candidate
  snapshot, assigned task content and scopes, host versions, model requests,
  interactive mode and limits must still match. Preview and review again after
  any change or expiry. The token enforces no monetary cap.
  Defaults are four rounds and 120000 ms per attempt. For ordinary replies,
  use `--interactive` on a terminal without `--json` in both commands. An empty
  reply pauses work. Never enter a secret.
- Codex uses `app-server --listen stdio://` with an ephemeral thread. A route
  mismatch pauses dispatch. DSH uses `headless --json -` with stdin and resumes
  the session for replies. Only `configured` is supported for DSH. Operator
  configuration determines its route. See [environment limits](../docs/security-model.md).
- A child claims its own task, consumes any upstream reports, verifies its work
  and finishes with a report and evidence. The coordinator checks the board
  before passing references downstream. Decisions and permission requests stop
  new dispatch. On Ctrl-C, timeout or failure inspect the child processes,
  `trellis lease status` and task evidence before any manual recovery. There is
  no automatic paid retry or coordinator lease release. If an attempt reports
  `STOP_UNCONFIRMED`, the run returns `unknown` with `needsUser: true`, even
  during a pause. Confirm that the process tree exited before reassigning work.

## Hand off to the dependent task

After both upstream tasks finish, check their evidence and reports and refresh
the candidate set. Run the final preview below only if T-003 is now ready.

```sh
node bin/trellis.mjs verify T-001 --dir "$demo"
node bin/trellis.mjs verify T-002 --dir "$demo"
node bin/trellis.mjs task reports T-001 --dir "$demo"
node bin/trellis.mjs task reports T-002 --dir "$demo"
node bin/trellis.mjs next --dir "$demo" --role executor --batch 2 --context --json
node bin/trellis.mjs run --dir "$demo" --assign T-003:dsh:configured --max-rounds 4 --timeout-ms 120000 --json
```

Review and authorize this second run separately with its own confirmation.
The coordinator requires both dependencies to be `done` with passing evidence
and readable reports before launching the downstream host. T-003 reads those
reports and consumes both artifacts. A missing handoff stops dispatch for T-003.

## Third authorized trial (2026-12-29)

An independent review (RP-026) confirmed the handoff in this historical single
run. The current CLI uses the two separately authorized runs described above.
Each task took one host turn. The adapters recorded `verified: false` for all
three. The review used separate receipts and left those observations unchanged.
Gate approvals follow the usual process. A new run needs fresh authorization.

| Task | Host | Artifact | Receipt coverage |
| --- | --- | --- | --- |
| A | Codex CLI 0.180.0 | `numbers.json` = `[19,4]` | Magpie records show `gpt-6.3-astra` for all five responses |
| B | DSH 0.3.0-rc.4 | `factor.json` = `6` | OpenCode records show `hy4-flash` for the final step only (17 of 17) |
| C | DSH 0.3.0-rc.4 | `answer.json` = `138` | OpenCode records show `hy4-flash` for the final step only (12 of 12) |

The verifier matched operator-supplied OpenCode request details to each DSH
session by identifier digest, timing and token usage. The source export was
not independently authenticated. Routes for the other 27 steps remain unknown.
The A and B host turns overlapped by 27.634 seconds. Both verified DSH requests
began after A exited, so the overlap cannot establish simultaneous inference.

C read both upstream reports and artifacts. Independent checks reproduced
`(19 + 4) × 6 = 138` and rejected the stale answer after changing either input.
Run `node examples/verify-handoff.mjs --self-test` offline, or use `--dir "$demo"`
with your own three completed artifacts to check the calculation and both
negative controls. These checks alone cannot verify which models ran.

## Verifying a new trial

To check the two-run workflow, an independent verifier should correlate
both run IDs, overlapping upstream execution intervals, anonymous attempt and session
references, two host versions, two distinct effective model IDs from trusted
execution receipts, and task, report and evidence IDs. Verify that the downstream
artifact consumes both inputs and fails when either input changes. Preserve only
redacted references. A session ID, different aliases or clean exits alone cannot
establish this result. Do not use the offline numbers for a real trial.

## Delegation by an external host

A host with its own subagent primitive can also delegate a batch directly.
Trellis selects ready work. The external host chooses who executes it.

## When to delegate

Delegate only when all of these hold:

1. `trellis next --batch N --role <role> --context --json` returns `kind: "tasks"`,
   `source: "ready"`, `needsUser: false` and more than one candidate.
2. The host exposes a subagent primitive.
3. You can give each subagent the same project directory (`--dir`).

If the host has no subagent primitive, run one task at a time and refresh
`next` after each finish.

## Parent responsibilities

The parent **does not claim** the batch. Claiming is the child's first action; a
parent that claims first is holding a lease it will not work on.

```text
1. next --batch N --context
2. for each task in tasks:
     spawn a child with:
       - task id
       - task.read (files to inspect)
       - the project directory
       - a unique actor: executor:lane-<id>
       - this prompt template (below)
3. monitor: status, lease status, child reports
4. after all children finish: next again
```

Parent must not:

- claim a task it delegates
- report a child's task `done` on its behalf
- retry a child by editing the board
- start more children than `--batch` returned

## Child prompt template

```text
You are lane <actor>. Work on exactly one task: <T-NNN>.

Project: <absolute dir>
Read first: <task.read, one per line>

1. trellis task claim <T-NNN> --by <actor> [--paths <subset>]
2. Do the work inside the task scope.
3. trellis task finish <T-NNN> --run "<verification>" --report "<handoff>" --clear --by <actor>
   Add --proves for numbered criteria. Use --gap or --decision in place of
   --clear for open issues. Report any failure to the parent.
4. Stop. Do not pick another task or read the board to choose.

If claim fails, stop and report the error code. Do not switch to another task.
```

Each child gets a **unique actor**. Two children using `executor:lane` are one
identity and will look like a takeover to the lease ledger.

## DSH mapping

In DSH, spawn one `subagent` per task, with `cwd` set to the project and the full
prompt above (subagents do not inherit the parent conversation; `subagent_fork`
does, but still needs the task id and actor). The parent waits for each child's
result; `send_message` is only for steering a running child.

Do not use the A2A endpoint for dispatch: `message/send` is refused by design and
`tasks/cancel` is for humans.

## Failure handling

| Child outcome | Parent action |
|---|---|
| `LEASE_CONFLICT` at claim | Do not retry from the board; re-run `next` (the batch may be stale) |
| `PARENT_HAS_OPEN_CHILDREN` | The child is derived from a parent that is itself active; finish the child first or pick another candidate |
| work failed, fail evidence added | Leave it; the task stays open. A human/reviewer retracts or reopens |
| child crashed, lease still held | Verify process tree exit before recovery. Inspect `trellis lease status` and ask a human or coordinator to review `task recover`. |
| child reports done without evidence | Check `trellis verify <T-NNN>` and leave the task open |
| all children finished | Parent runs `next` again; it does not summarise into a fake done |

## Why the parent does not aggregate

The parent is an orchestrator, not a second writer. Aggregating results means
editing tasks or evidence the child produced, which duplicates the audit trail.
The board and the evidence ledger are the aggregation.
