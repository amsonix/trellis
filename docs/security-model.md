# Security model

Status: 0.9.x. This is what Trellis protects against, and what it does not.

## Trust boundary

Trellis is a **local, single-user, trusted-agent** protocol. Its job is to keep
an agent honest about what it claims to have done, not to defend a host from a
malicious process.

| Actor | Assumed |
|---|---|
| The human | trusted; approves gates and answers questions |
| The agent runtime | trusted to run the CLI; may be careless, not adversarial |
| Other local users | not modeled; `.trellis/` permissions are the OS's job |
| The network | Core operates locally. A2A defaults to loopback. Only the separate managed deployment exercise below uses a dedicated private-network Worker endpoint. |

## Threats that are handled

- **Unsupported "done" claims** — `report --state done` requires passing evidence
  for the task; a failing or missing record refuses it.
- **Self-approval** — a gate approver role must match the gate definition; the
  producing role cannot approve its own work.
- **Write-domain drift** — a task must claim its scope; `guard commit` compares
  paths against the task scope and other held leases.
- **Path escape through scope** — `*`, `..`, absolute paths and backslashes are
  rejected; a board row with an unsafe scope fails `TASK_SCOPE_INVALID`.
- **Evidence outside the project** — a local evidence URI must stay inside the
  project root; external evidence uses a URL or commit.
- **Lost updates** — a project lock plus atomic, fsync'd writes serialize
  mutations; a crash cannot leave a half-written JSON or task table.
- **Stale gate approvals** — digests make an approval stale when its artifacts
  change; re-approval is required.
- **Unbounded input** — titles, questions and reasons have length limits; table
  cells cannot contain `|` or newlines.

## Threats that are NOT handled

- **Malicious local processes.** Any process that can write `.trellis/` can edit
  the ledgers directly. `guard` is advisory and commit-time only; there is no
  file-level enforcement or OS sandbox.
- **Forged identity.** `--by role:name` is self-declared. Agent and session
  labels are attribution, not authentication. Optional Ed25519 signatures
  establish that a key signed a record, not who controlled the key.
- **Long-lived exceptions.** A waiver may carry `--until` and expires with a
  failing `GATE_WAIVER_EXPIRED` check, but a waiver without `--until` does not
  expire; grant one only with that trade-off in mind.
- **A second board in a worktree.** Mutating commands refuse a linked worktree
  with its own `.trellis` (`BOARD_NOT_CANONICAL`); a process that writes files
  directly bypasses that check like every other guard.
- **Multi-tenant or remote use.** The A2A endpoint has no authentication or TLS.
  Do not expose it beyond localhost.
- **Confidentiality.** Artifacts are plain Markdown/JSON on disk; encryption at
  rest is the filesystem's job.
- **Supply chain.** The package is distributed via GitHub tags/tarballs; there is
  no npm provenance signature. Verify the release checksum.

## Privacy defaults

New approvals and waivers keep `identity.principal` but do not collect the OS
account (`osUser: null`). Both copies of the initialization event use `.` and
`.trellis`. New Git evidence uses a project-relative worktree. The CLI still
returns absolute paths for local use. Older records
may contain paths and usernames; editing a signed identity breaks its proof.
There is no automatic historical redaction. The library's `compact` option
`redactWorktrees` only targets selected unsigned worktree paths, not signed
records, old archives, migrated backups or user-supplied text. Use
non-sensitive names and session labels, and check verification commands and
their captured output before sharing logs or a project backup.

## Local Console and host processes

The Console listens on IPv4 loopback only. Keep it off shared proxies and port
forwarders. Host, Origin, Fetch Metadata, the snapshot header, a rotating
single-use CSRF nonce and CSP restrict browser control requests. The nonce is
not an authentication boundary against another local process. Local programs
can still read the service. Anyone with access may see task prose, logical
actors, paths and evidence references. Keep these fields non-sensitive. The
Console omits report bodies, raw sessions, host logs and credentials from its
board projection. Control audit entries use the fixed logical identity
`operator:local` and contain task IDs, task write domains, a redacted plan
digest and the action outcome. They do not record the OS account, arbitrary
request IDs, assignment text or host output. Local users with filesystem access
can still read the project audit ledger. Stop the service when finished.

The run confirmation is a random one-use authorization valid for five minutes.
It is bound to the current next-candidate snapshot, task fingerprints and write
domains, host/model choices, and run limits. The Console and CLI use the same
verification and consumption path. A replay, changed plan or expired token is
refused before host launch. This does not authenticate the host binary or
provide a spending limit. Review every assignment including deferred tasks.
Use a trusted project, trusted absolute PATH entries and isolated host profiles. Replace no executable
or project files between preview and execution. A package version can be
unknown and does not attest to binary integrity. Host tools can read files,
write outside a lease, send data to providers, and keep their own logs.
Use host sandbox controls and check provider policies before authorizing.

Runtime starts children without a shell, passing PATH, platform process settings
and per-attempt Trellis labels. Cancel signals the process group on POSIX and
uses `taskkill /T /F` escalation on Windows. A stop is not considered confirmed
until the process group is confirmed gone. On Windows a nonzero `taskkill` result
remains unconfirmed; `STOP_UNCONFIRMED` requires operator inspection.
Pause blocks new dispatch and leaves already running attempts in flight. Codex
may receive `CODEX_HOME`. DSH may receive `DSH_HOME` and `DEEPSEEK_API_KEY`.
Keep secrets out of arguments, project files, terminal replies and evidence
output. The CLI does not save raw host pipes.
Treat interactive questions as untrusted text. Check the actual processes,
leases and artifacts after interruption, especially `STOP_UNCONFIRMED`.
A stale observation cannot authorize recovery or a paid retry.

## Deployment guidance

- One project per filesystem directory; one writer set at a time.
- Back up with `trellis backup --out <dir>` before upgrades; restore with
  `trellis restore --from <dir> [--force]`.
- Run the A2A endpoint only on localhost; put an authenticating proxy in front if
  it must be reachable.
- Treat the audit log and `.migrated` evidence files as the record of what
  happened; do not delete them during an investigation.

## Remote Worker recovery exercise (experimental)

Run `node --test test/remote` with Git, Node 20+ and OpenSSL 3 on PATH.
Then run `node --test test/remote-scheduler.test.mjs test/remote-worker.test.mjs`.
The first suite starts an ephemeral loopback HTTPS listener with client
certificates from a temporary CA. It binds two certificate fingerprints to two
project identities, disconnects a client before renewal, and drops a successful
submission reply. It reconstructs the scheduler over persisted project files
and a test anchor retained in memory. It also checks a real Git commit and blob
against a controlled evidence fixture. Exit observations are injected. The
exercise does not deploy a network service or prove process isolation on two
physical computers. No model calls or permanent credentials are needed.

### Deployment prerequisites

Keep CLI, Console and the general MCP tools local. A deployment needs one
active center, trusted time, an external durable atomic fencing store outside
project backups, a dedicated TLS endpoint with per-machine certificate and
short-lived audience-bound authorization, and independent controls for stop,
commit, artifact and evidence verification. The test server is a fixture only.
Worker hosts require a separate code-only mirror, private per-job directories,
OS-level isolation and no access to center mounts or transport secrets. The
Worker creates a shallow checkout at the pinned commit and rejects management
files, symlinks and submodules. A checkout alone cannot confine a host process.
Use package protocol v1. Drain older clients and reconcile outstanding leases
before upgrading. A lease without a task fingerprint cannot pull or submit.
Do not downgrade a center with unresolved attempts or frozen domains.

### Recovery and audit

1. On partition, interrupt the host and stop new work. Retain the original
   worker, task, lease, attempt and fencing token. After reconnecting, query
   `receipt` under the same identity. Never infer failure from a lost reply.
2. The first center operation observing expiry or revocation freezes the
   reservation. Both local and remote claims remain blocked even before this
   observation. Refused late submissions cannot replace the accepted receipt.
   Only an authenticated operator can call `confirmStopped` on a frozen lease.
   Its trusted `verifyExit` adapter must independently establish process-tree
   exit and workspace isolation. Leave it frozen if either fact is unknown.
3. For a restart or restore, stop writers, compare project ID, fencing counter,
   clock high-water mark and revision with the external anchor. A failed CAS,
   missing anchor or mismatch requires reconciliation before dispatch. Never
   reset the anchor to match an older backup. Inspect every outstanding attempt
   and stop observation before reopening the service.
4. Under center access controls, join an accepted `lease.submit.verify` event in
   `.trellis/remote/scheduler.json` to `receipts["result:" + leaseId]`. Check its
   SHA-256 over the serialized value, identity, attempt, task, token, base and
   result commits, artifact digests, report and evidence references. Keep raw
   reports out of the event stream. The center durably accepts a verified
   receipt before applying it under the project lock. The receipt binds the
   report, commit and evidence manifest in one scheduler write. Canonical files
   are materialized in steps. A reader can see an in-progress task during
   recovery. A submitted receipt with a null `board` field still reserves its
   domains. Do not replay the host or infer task completion from submission.
5. After reconciling any external anchor discrepancy, an authenticated operator
   can call `recoverResult` with the original Worker, lease, attempt and fencing
   token. The center checks the saved receipt, baseline, task definition and
   previously written records, then resumes the handoff. Changed inputs or
   retracted evidence require investigation. Compare `board.reportId` and
   `board.evidenceIds` with the canonical report and evidence. Only the center
   invokes protocol completion. Worker evidence remains asserted. The center
   never executes submitted commands, merges code or approves a gate.

### Managed deployment exercise

[Deployment instructions](../examples/remote-deployment/README.md) cover
separate center and Worker entry points for a fixed synthetic project. Only
the dedicated v1 API can bind an explicit private IPv4 address. The Console
and cluster panel remain local. There is no network administration endpoint.
The operator controls the center through its trusted local terminal. Protect
that terminal and never pipe Worker output into it.

The center requires TLS 1.3, a dedicated CA, per-machine certificate pins and
short-lived tokens scoped to the running listener, project, machine and action.
Each assignment can be claimed once. Pin history shares the scheduler's lock
and external revision check. Rotation requires drained leases. Revocation
freezes active leases and requires separate CA and host action by the operator.
The center retains only token digests. A restart discards tokens and unverified
staging. Outstanding attempts require reconciliation before new assignments.

Use distinct service accounts and private directories on managed machines.
Never mount the center board or external anchor on a Worker. The host process
receives a fixed task package, no TLS key material and no inherited model
credentials. It shares the Worker account, so this is restricted to trusted
synthetic code. Operator confirmation of exit and isolation depends on an
independent observation outside this API. A staged response cannot establish
either fact. Recovery tests cover interruptions between durable writes. They
do not certify physical isolation, backup independence, arbitrary corruption,
simultaneous loss of both stores or production readiness.

### Default local Worker and project control

The [local Worker guide](../examples/local-worker.md) describes two separate
execution paths. Starting the center without a configuration creates a disposable
synthetic project. The local Worker is a separate process with up to three slots.
Each fixed job runs in a fresh host and checkout. Local admission uses a
process-local identity and the same scheduler, write-domain checks, fencing,
verification and canonical handoff as the managed exercise. The local supervisor
must observe a successful host exit and workspace cleanup. Failed observation
keeps the slot reserved. A remote certificate cannot claim the local identity.

The managed listener retains the original explicit assignment workflow. A pinned
Worker can additionally announce presence while waiting for one assignment.
Presence is short-lived, grants no lease and does not prove process exit.
Automatic placement and the panel require current availability. The center
rechecks the chosen machine at confirmation and admission. Only the local
terminal can register, rotate, revoke or attest to a remote exit.

Project mode has no Worker network listener. The loopback panel and local
terminal call a single Runtime controller in a child process. Preview and
confirmation are separate actions. A one-use 60-second handle references an
in-memory approval. The Runtime validates the plan, Git commit, candidates and
leases again. Treat the terminal and browser as privileged. Origin checks are
not user authentication. Do not expose the listener through a tunnel or share
it with untrusted local processes. The panel displays selected board metadata,
model requests and write scopes. Keep secrets out of these fields.

Project mode's interactive command loop accepts plain goals only through the
offline planner by default. A goal cannot authorize a host. The exact preview
must be followed by its one-use confirmation command. Real host dispatch
requires an operator-supplied, mode-0600 JSON route file outside the project.
Only the MollyCloud `gpt-6.3-astra` high and OpenCode Go `hy4-flash` high
presets are accepted. The route file also pins the selected executable's
SHA-256. This binds admission to a local launcher file and requested route. It
cannot attest to model/provider responses. A separate mode-0600 `--receipts`
file can supply redacted, already-collected receipt summaries. The session
matches them by run, task, host and attempt digest, leaves `verified` false,
and displays missing receipts as missing. Imported receipt metadata cannot
establish its own source or completeness. Keep a private operator record of
independent provider review when one is available. The E2E suite uses only
temporary projects, fake hosts and fake provider metadata. It does not prove
paid model execution, physical process isolation or cross-machine handoff.

Actual Codex and DSH hosts may send project data to providers and incur charges.
A request, version probe or successful task is insufficient proof of the serving
model. Detached worktrees share the operating-system account and Git objects.
Tracked management paths stay in the index with the skip-worktree bit and are
omitted from the checkout. This prevents accidental staging of their deletion,
but does not impose file access controls. Run only trusted code. Preserve
worktrees, leases and the project lock after uncertain shutdown until an
operator has verified termination. Review and land each delivery manually.
