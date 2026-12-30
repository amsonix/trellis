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
| The network | not used; the A2A endpoint binds `127.0.0.1` by default |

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
forwarders. Host, Origin, Fetch Metadata, the snapshot header and CSP limit
browser access. Local programs can still read the service. Anyone with access
may see task prose, logical actors, paths and evidence references. Keep these
fields non-sensitive. The Console omits report bodies, raw sessions, logs and
credentials. Text redaction is best effort. Stop the service when finished.

The run confirmation is a reproducible digest of a plan. It can be reused for
unchanged inputs. It provides neither authentication nor a spending limit.
Review every assignment including deferred tasks. Use a trusted project,
trusted absolute PATH entries and isolated host profiles. Replace no executable
or project files between preview and execution. A package version can be
unknown and does not attest to binary integrity. Host tools can read files,
write outside a lease, send data to providers, and keep their own logs.
Use host sandbox controls and check provider policies before authorizing.

Runtime starts children without a shell, passing PATH, platform process settings
and per-attempt Trellis labels. Codex may receive `CODEX_HOME`. DSH may receive
`DSH_HOME` and `DEEPSEEK_API_KEY`. Keep secrets out of arguments, project files,
terminal replies and evidence output. The CLI does not save raw host pipes.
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
