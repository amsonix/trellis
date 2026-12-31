/**
 * What to do next, per error code.
 *
 * The assessment sampled every error message: 64 of 86 codes never said what
 * to do. A message that names the problem but not the move leaves the agent to
 * guess, and guessing is what produced a third of the field reports.
 *
 * A hint must contain a command or a named action in backticks; the test suite
 * enforces that.
 */
export const HINTS = {
  // Tasks
  CHANGE_UNKNOWN: 'no such change; run `trellis change list` to see the open changes',
  CHANGE_ARCHIVED: 'that change is archived; inspect archived changes with `trellis change list --status archived`, then open a new change',
  CHANGE_ALREADY_ARCHIVED: 'that change is already archived; `trellis change list --status archived` shows it',
  CHANGE_OPEN_TASKS: 'finish or cancel the linked tasks before archiving: `trellis task list --full`',
  CHANGES_CORRUPT: 'inspect `.trellis/changes.jsonl`, restore it from Git, then run `trellis change list`',
  EVIDENCE_PROVES_UNKNOWN: 'proves must name one or more acceptance ids on the task, e.g. `--proves A1`; `trellis task show <T-NNN>` prints them',
  EVIDENCE_INDEPENDENT_ROLE: 'independent evidence must come from a reviewer, verifier or human; check existing evidence with `trellis evidence list --task <T-NNN>`',
  LEASE_NOT_HELD: 'that task holds no lease; inspect with `trellis lease status`',
  LEASE_NOT_HOLDER: 'only the lease holder may heartbeat; check `trellis lease status`',
  REMOTE_FORBIDDEN: 'check the Worker project and action grants at the center, then inspect board health with `trellis doctor --json`',
  REMOTE_AUTH_UNAVAILABLE: 'restore the trusted TLS or operator authentication boundary, then inspect the center with `trellis doctor --json`',
  REMOTE_IDEMPOTENCY_CONFLICT: 'reuse the request id only with its original contents, then inspect board health with `trellis doctor --json`',
  REMOTE_ATTEMPT_EXISTS: 'resume the existing attempt instead of allocating it again, and inspect board health with `trellis doctor --json`',
  REMOTE_LEASE_CONFLICT: 'resolve the overlapping lease at the center, then inspect board health with `trellis doctor --json`',
  REMOTE_LEASE_STALE: 'stop using the stale attempt, ask the center for current lease state, and inspect board health with `trellis doctor --json`',
  REMOTE_CLOCK_ROLLBACK: 'stop dispatch until the center clock is verified, then inspect board health with `trellis doctor --json`',
  REMOTE_COUNTER_ROLLBACK: 'stop dispatch, recover the fencing counter from a trusted high-water source, then inspect with `trellis doctor --json`',
  REMOTE_COUNTER_CONFLICT: 'stop dispatch and reconcile the external fencing store before retrying; inspect with `trellis doctor --json`',
  REMOTE_FENCING_STORE_UNAVAILABLE: 'configure a durable external monotonic fencing store before enabling dispatch, then inspect with `trellis doctor --json`',
  REMOTE_STATE_INVALID: 'stop dispatch, inspect the scheduler state, and run `trellis doctor --json` before recovery',
  WORKER_POLICY_INVALID: 'check the Worker settings, capacity and target, then review candidates with `trellis next --role executor --json`',
  WORKER_UNAVAILABLE: 'check online status, capabilities and available slots before retrying, then inspect `trellis status --json`',
  REMOTE_WORKER_UNKNOWN: 'ask the center operator to verify registration, then inspect board health with `trellis doctor --json`',
  REMOTE_WORKER_EXISTS: 'ask the center operator to inspect registration, then inspect board health with `trellis doctor --json`',
  REMOTE_PROJECT_MISMATCH: 'open the scheduler for the registered project, then inspect board health with `trellis doctor --json`',
  REMOTE_TASK_NOT_CANDIDATE: 'refresh the executor candidate list with `trellis next --role executor --json` before retrying',
  REMOTE_SCOPE_MISMATCH: 'make the request match the task declared write domains, then inspect with `trellis doctor --json`',
  REMOTE_BOARD_CONFLICT: 'inspect the reserved task with `trellis task list --json` and reconcile its original receipt before resuming',
  REMOTE_EXIT_UNCONFIRMED: 'inspect the process tree and isolated workspace independently before releasing the frozen attempt, then check `trellis status --json`',
  REMOTE_EVIDENCE_INVALID: 'verify evidence against the accepted commit and criteria in `trellis task list --json`',
  REMOTE_SCOPE_INVALID: 'keep the Worker task scope inside declared project files and exclude the center ledger, then inspect with `trellis doctor --json`',
  REMOTE_BASE_REF_UNAVAILABLE: 'restore a valid immutable center commit, then inspect repository health with `trellis doctor --json`',
  REMOTE_RESULT_REQUIRED: 'submit the complete Worker result for center verification, then inspect with `trellis doctor --json`',
  REMOTE_TASK_UNKNOWN: 'refresh the center task board and verify the leased task still exists with `trellis task list --json`',
  REMOTE_SUBMISSION_REPLAY: 'inspect the stored result receipt and do not replay a completed Worker submission, then run `trellis doctor --json`',
  REMOTE_WORKSPACE_NOT_ISOLATED: 'place the Worker checkout outside the center and source repository trees, then inspect with `trellis doctor --json`',
  REMOTE_WORKSPACE_EXISTS: 'choose a fresh empty Worker workspace path, then inspect with `trellis doctor --json`',
  REMOTE_LEDGER_EXPOSED: 'remove the center ledger from the Worker checkout before execution, then inspect with `trellis doctor --json`',
  REMOTE_RESULT_BINDING_MISMATCH: 'use the authenticated Worker, lease and attempt bindings from the center task package, then inspect with `trellis doctor --json`',
  INTEGRATION_CONFLICT: 'that target already has an open integration; inspect with `trellis integration list --open`',
  INTEGRATION_UNKNOWN: 'no such integration; run `trellis integration list`',
  INTEGRATION_CLOSED: 'that integration is already closed; run `trellis integration list --open`',
  INTEGRATION_ROLE: 'only a human, coordinator, operator or verifier may close an integration; `trellis integration list` shows it',
  INTEGRATIONS_CORRUPT: 'inspect `.trellis/integrations.jsonl`, restore it from Git, then run `trellis integration list`',
  RECORD_TASK_UNKNOWN: 'the record names a task that does not exist; check `trellis task list`',
  TRUST_ROLE: 'only a human may trust a signing key; run `trellis trust list` to see trusted keys',
  TRUST_CORRUPT: 'inspect `.trellis/trust.json`, restore it, then run `trellis trust list`',
  BOARD_NOT_CANONICAL: 'the board belongs to the main checkout; move there or link .trellis: `trellis status --dir <main>` leaves this worktree with a second ledger',
  TASK_UNKNOWN: 'run `trellis task list` to see the ids on this board',
  TASK_TRANSITION: 'run `trellis task show <T-NNN>` to see the current state',
  TASK_STATE_LEGACY: 'legacy statuses are read-only: edit the Status cell in `.trellis/docs/TASKS.md` to todo or ready, then run `trellis check`',
  TASK_NOT_CLAIMABLE: 'run `trellis task show <T-NNN>` to see its state',
  TASK_NOT_IN_NEXT: 'run `trellis next --role <role> --json` to see the candidate set or the gate that is blocking it',
  SESSION_ACTIVE_TASK: 'finish or release the current task first: `trellis task show <T-NNN>` then `trellis task finish <T-NNN> --run <command> --clear --by <role>:<name>`, or `trellis lease release <T-NNN> --by <actor>`',
  TASK_ROLE: 'claim with the role the row names: `trellis task claim <T-NNN> --by executor:<name>`',
  TASK_LEASE_HELD: 'release it with `trellis lease release <T-NNN> --by <actor>`',
  TASK_FINISH_STATE: 'claim the task first: `trellis task claim <T-NNN> --by <actor>`',
  TASK_FINISH_FAILED: 'retract the failed evidence first: `trellis evidence list --task <T-NNN>`, `trellis evidence retract <EV-id> --by reviewer:<name> --reason <text>`, then `trellis task finish <T-NNN> --run <cmd> --disposition clear --by <role>:<name>`',
  TASK_DISPOSITION_REQUIRED: 'finish with a disposition: `trellis task finish <T-NNN> --run <cmd> --clear --by <role>:<name>` (or `--gap` / `--decision`)',
  TASK_OPEN_CHILDREN: 'finish or cancel the children first: `trellis task list --children-of <T-NNN>`',
  TASK_BLOCKED_BY_DEPENDENCY: 'finish the task it depends on, or clear the link: `trellis task edit <T-NNN> --depends-on - --by <role>:<name>`',
  TASK_PARENT_UNKNOWN: 'run `trellis task list` to pick an existing parent',
  TASK_PARENT_CLOSED: 'pick a parent that is still open: `trellis task edit <T-NNN> --parent <T-NNN> --by <role>:<name>`',
  TASK_PARENT_DEPTH: 'attach it to a top-level task: `trellis task edit <T-NNN> --parent <T-NNN> --by <role>:<name>`',
  TASK_PARENT_SELF: 'pick another parent: `trellis task edit <T-NNN> --parent <T-NNN> --by <role>:<name>`',
  TASK_PARENT_SCOPE: 'widen the parent scope: `trellis task edit <T-NNN> --scope <paths> --by <role>:<name>`',
  TASK_ID_DUPLICATE: 'pick another id, or `trellis task show <T-NNN>` to inspect the existing one',
  TASK_REOPEN_ROLE: 'reopen with `trellis task report <T-NNN> --state todo --by human:<name>`',
  TASK_BACKLOG_FULL: 'cancel one: `trellis task cancel <T-NNN> --by human:<name> --reason <why>`',
  TASK_STALE_TAKEOVER_REFUSED: 'release the stale claim first: `trellis task recover <T-NNN> --by human:<name> --reason "<why>"`',

  // Evidence
  EVIDENCE_REQUIRED: 'if a failed record blocks, retract it first: `trellis evidence retract <EV-id> --by reviewer:<name> --reason <text>`; otherwise add a pass: `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass --by <role>:<name>`',
  EVIDENCE_UNKNOWN: 'run `trellis evidence list --task <T-NNN>` to see the ids',
  EVIDENCE_ALREADY_RETRACTED: 'add a new record: `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass --by <role>:<name>`',

  // Records
  RECORD_UNKNOWN: 'run `trellis record list` to see the ids',
  RECORD_RESOLVED: 'it is already resolved; `trellis record show <R-NNN>` shows the answer',
  RECORD_RESOLVE_ROLE: 'have a human choose required for follow-up work or none to close: `trellis record resolve <R-NNN> --resolution <text> --follow-up <required|none> --by human:<name>`',

  // Leases
  LEASE_CONFLICT: 'release the competing lease, or `trellis lease status` to see its holder',
  LEASE_OUT_OF_SCOPE: 'claim with `--paths` inside the task scope, or widen it: `trellis task edit <T-NNN> --scope <paths> --by <role>:<name>`',
  LEASE_LIMIT: 'release one with `trellis lease release <T-NNN> --by <actor>`',

  // Gates and checks
  GATE_STALE: 're-approve the gate: `trellis gate <Gx> --approve --by <role>:<name>`',
  GATE_OUT_OF_ORDER: 'approve the earlier gate first; `trellis next` names it',
  GATE_APPROVER: 'approve with a role that did not produce the work; `trellis brief` lists the approver',
  GATE_BLOCKED: (details) => {
    const codes = new Set((details?.checks ?? []).map((check) => check.code));
    if (codes.has('RESEARCH_REQUIRED_OR_WAIVE')) {
      return 'scaffold the missing research: `trellis doc scaffold RESEARCH --by <role>:<name>`, or waive it: `trellis gate G1 --waive --by human:<name> --reason <why>`';
    }
    if (Array.isArray(details?.checks)) {
      return 'fix the failing checks above, then approve again: `trellis gate <Gx> --approve --by <role>:<name>`';
    }
    return 'run `trellis check` to see the failing checks, then fix them';
  },
  GATE_NOT_IN_PROFILE: 'that gate is skipped by this profile; inspect `trellis profile list` for its active gates',

  // Board and artifacts
  TASKS_TABLE_MISSING: 'restore the Markdown table in `.trellis/docs/TASKS.md`, then `trellis check`',
  TASK_INVALID: 'run `trellis check` to see which rule failed',
  PROPOSAL_UNCONFIRMED: 'check the global decision and human resolution with `trellis record show <R-NNN>`',
  PROPOSAL_NOT_STORED: 'inspect `trellis record show <R-NNN>` and use the original JSON with `--from-proposal` or submit a fresh draft for review',
  PROPOSAL_SUPERSEDED: 'inspect `trellis context --inbox --limit 0` and check the latest resolution before registering with `--from-decision` or the matching file',
  PROPOSAL_CONFLICT: 'inspect `trellis context --inbox --limit 0`, then run the chosen decision’s `--reconcile` command for fresh human review',
  PROPOSAL_ALREADY_LINKED: 'inspect the tasks linked to this decision with `trellis task list --limit 0 --json`',
  PROPOSAL_SCOPE: 'choose an open change covering all proposed paths from `trellis change list` or use `--change new` for a new change',
  PROPOSAL_STALE: 'check the linked tasks and `trellis milestone list` for changed fields or exits before regenerating the proposal',

  // Project state
  ALREADY_INITIALIZED: 'run `trellis status --dir <dir>` to use the existing project, or remove `.trellis/` to start over',

  // Follow-ups and parents
  FOLLOWUP_PARENT_STATE: 'finish or claim the parent first: `trellis task show <T-NNN>`',
  FOLLOWUP_DEPTH: 'attach it to a top-level task instead: `trellis task add --parent <T-NNN> --title <t> --scope <s> --acceptance <a> --verification <v> --by <role>:<name>`',
  FOLLOWUP_FANOUT: 'there are already three: `trellis task list --children-of <T-NNN>`',
  FOLLOWUP_SCOPE: 'keep it inside the parent: `trellis task edit <T-NNN> --scope <paths> --by <role>:<name>`',
  PARENT_HAS_OPEN_CHILDREN: 'finish or cancel them: `trellis task list --children-of <T-NNN>`',
  PARENT_LEASE_HELD: 'release the parent lease: `trellis lease release <T-NNN> --by <actor>`',
  // The refusal carries the gate it needs in `details`; a static hint here
  // contradicted the message and told the agent to approve the wrong gate.
  TASK_BEFORE_PLAN: (details) =>
    `approve ${details?.gate ?? 'the plan gate'} first: \`trellis gate ${details?.gate ?? 'G2'} --approve --by <role>:<name>\``,
  TASK_BACKLOG_FORCE_ROLE: 'cancel one instead: `trellis task cancel <T-NNN> --by human:<name> --reason <why>`',
  TASK_LEASE_HELD_BY_OTHER: 'release it: `trellis lease release <T-NNN> --by <actor>`',
  TASK_SCOPE_INVALID: 'use a relative path without `..` or `*`: `trellis task edit <T-NNN> --scope <paths> --by <role>:<name>`',
  TASK_SCOPE_PROSE: 'edit the scope cell in `.trellis/docs/TASKS.md`, then `trellis check`',
  TASK_STATUS_INVALID: 'fix the Status cell in `.trellis/docs/TASKS.md` to todo/ready/in_progress/done, then run `trellis check`',
  TASK_CANCEL_ROLE: 'cancel with `trellis task cancel <T-NNN> --by human:<name> --reason <why>`',
  TASK_CANCEL_STATE: 'run `trellis task show <T-NNN>` to see its state',
  TASK_RECOVER_ROLE: 'recover with `trellis task recover <T-NNN> --by human:<name> --reason <why>`',
  TASK_RECOVER_STATE: 'only `in_progress` without a lease can be recovered: `trellis task show <T-NNN>`',
  TASK_RECOVER_LEASE: 'release the lease first: `trellis lease release <T-NNN> --by <actor>`',
  SCOPE_APPLY_WIDENS: 'apply narrower paths with `trellis scope suggest --task <T-NNN> --apply`',
  QUESTION_NOT_ASKABLE: 'ask on a task that is `in_progress` or `done`: `trellis task show <T-NNN>`',

  // Storage
  EVIDENCE_CORRUPT: 'rebuild the shard with `trellis reindex`',
  EVIDENCE_SUPERSEDE_ROLE: 'supersede with `trellis evidence add --task <T-NNN> --kind <kind> --uri <file> --verdict pass --by reviewer:<name>`',
  EVIDENCE_SUPERSEDE_TASK: 'list the task first: `trellis evidence list --task <T-NNN>`',
  EVIDENCE_RETRACT_ROLE: 'retract with `trellis evidence retract <EV-id> --by reviewer:<name> --reason <why>`',
  RECORDS_CORRUPT: 'inspect `.trellis/records.jsonl` (the last line may be torn), then `trellis reindex`',
  REPORT_INDEX_CORRUPT: 'inspect `.trellis/reports/index.jsonl`, then `trellis reindex`',
  REPORT_UNKNOWN: 'run `trellis task reports <T-NNN>` to see the ids',
  REPORT_TASK_MISMATCH: 'supersede within the same task: `trellis task reports <T-NNN>`',
  REPORT_FILE_MISSING: 'save from a file: `trellis task report-save <T-NNN> --file <path> --by <role>:<name>`',

  // Gates
  GATE_ALREADY_SATISFIED: 'run `trellis status` to see the remaining gates',
  GATE_WAIVER_APPROVER: 'waive with `trellis gate <Gx> --waive --reason <why> --by human:<name>`',

  // Documents and ADRs
  DOC_SCAFFOLD_ROLE: 'scaffold with `trellis doc scaffold <ID> --by architect:<name>`',
  ARTIFACT_EXISTS: 'edit the existing file, or run `trellis doc list` to see it',
  ADR_UNKNOWN: 'run `trellis adr list` to see the adr files',
  ADR_ROLE: 'create with `trellis adr new --title <decision> --by architect:<name>`',
  ADR_EXISTS: 'run `trellis adr list` to see the existing records',
  BOARD_COLUMN_UNKNOWN: 'run `trellis board stats` to see the column names',

  // ADRs, backups, milestones
  ADR_TERMINAL: 'start a new decision: `trellis adr new --title <decision> --by <role>:<name>`',
  ADR_TRANSITION: 'set it with `trellis adr set-status <number> accepted --by <role>:<name>` (or proposed, rejected, superseded)',
  ADR_STATUS_MISSING: 'add a "## Status" section to the ADR file, then `trellis adr set-status <number> accepted --by human:<name>`',
  BACKUP_EXISTS: 'choose another destination: `trellis backup <dir> --out <path>`',
  RESTORE_EXISTS: 'restore over it: `trellis restore --from <backup> --force`',
  MILESTONE_UNKNOWN: 'run `trellis milestone list` to see milestone ids',
  MILESTONE_ROLE: 'close with `trellis milestone close <M0> --by human:<name>`',
  MILESTONE_OPEN_TASKS: 'finish or cancel them: `trellis task list --status todo`',

  // Process
  INTERNAL: 'run `trellis doctor --json` and report the output',
  SKILL_EXISTS: 'rerun with `trellis skill sync --force` to overwrite',
  LEASE_REAP_ROLE: 'reap with `trellis lease reap --older-than <hours> --by human:<name>`'
};

const ACTIONABLE = /`[^`]+`|\brun\b|\buse\b|\badd\b|\bpass\b/;

export function withHint(code, message, details = {}) {
  const hint = typeof HINTS[code] === 'function' ? HINTS[code](details) : HINTS[code];
  if (!hint) return message;
  if (ACTIONABLE.test(message)) return message;
  return `${message} — ${hint}`;
}
