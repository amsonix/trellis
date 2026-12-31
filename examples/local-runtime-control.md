# Local Runtime control walkthrough

This walkthrough uses an existing Trellis project and an executor task that is
ready in `next`. The page controls one local Runtime process. It does not create
remote workers and does not verify the provider's model identity.

## Start the local Console

```sh
node bin/trellis.mjs status --dir /absolute/path/to/project
node bin/trellis.mjs next --dir /absolute/path/to/project
node bin/trellis.mjs run --dir /absolute/path/to/project --assign T-001:dsh:configured --json
node bin/trellis.mjs ui --dir /absolute/path/to/project --port 0
```

Open the loopback URL printed by `ui`. Keep the assigned port. The same task,
host and model must still be a current `next` candidate when the plan is
authorized.

## Preview and start

Enter one or more comma-separated assignments in the Runtime control section.
Codex accepts a model ID. DSH accepts only `configured`.

```text
T-001:codex:model-id
T-002:dsh:configured
```

Select **Preview** and review the candidate, host/model, write domain and
limits. Preview starts no host. Select **Authorize and start** to consume the
short-lived one-use authorization. It is bound to the same inputs checked by
`trellis run`, including the current next-candidate snapshot. Changed task
content, scope, host/model or limits make the old preview unusable.

**Pause dispatch** prevents new assignments from starting. A host already in
flight keeps its own attempt signal and may finish. **Cancel run** signals the
active process tree. Check the Console and the board's leases, task state,
reports and evidence after an interruption. `STOP_UNCONFIRMED` means the runtime
could not prove the child process exited, so do not assume the write domain is
free.

Control actions are written to `.trellis/audit.jsonl` with the fixed logical
identity `operator:local`, task IDs, task write domains, a redacted plan digest
and action outcome. The audit does not contain the OS account, arbitrary
request IDs, assignment text or host output. The HTTP control routes require
the exact loopback Host and Origin, the Console header and a rotating single-use
nonce. They are not a defense against another process running as the same local
user. Do not expose the port through a proxy or forwarder.

## Offline negative controls

The default suite uses isolated project fixtures and fake hosts. It checks that
an unapproved gate, stale plan, changed scope, wrong host, cross-origin request,
invalid or replayed nonce, reused authorization, stale run ID and missing task
evidence cannot become a successful dispatch or completion. It does not call a
paid model provider.

```sh
node --test test/runtime-plan.test.mjs test/runtime-cli.test.mjs \
  test/runtime-coordinator.test.mjs test/runtime-process.test.mjs \
  test/runtime-console.test.mjs test/console-app.test.mjs
```

