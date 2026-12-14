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
  TASK_UNKNOWN: 'run `trellis task list` to see the ids on this board',
  TASK_TRANSITION: 'run `trellis task show <T-NNN>` to see the current state',
  TASK_STATE_LEGACY: 'use `trellis task report --state todo` and record the reason with `trellis record add`',
  TASK_NOT_CLAIMABLE: 'run `trellis task show <T-NNN>` to see its state',
  TASK_ROLE: 'claim with the role the row names, or `--by coordinator:<name>`',
  TASK_LEASE_HELD: 'release it with `trellis lease release <T-NNN> --by <actor>`',
  TASK_FINISH_STATE: 'claim the task first: `trellis task claim <T-NNN> --by <actor>`',
  TASK_FINISH_FAILED: 'read the log path in the error, then `trellis task finish` again',
  TASK_DISPOSITION_REQUIRED: 'add `--disposition clear`, `--gap "<text>"` or `--decision "<text>"`',
  TASK_OPEN_CHILDREN: 'finish or cancel the children first: `trellis task list --children-of <T-NNN>`',
  TASK_BLOCKED_BY_DEPENDENCY: 'finish the task it depends on, or `trellis task edit <T-NNN> --depends-on -`',
  TASK_PARENT_UNKNOWN: 'run `trellis task list` to pick an existing parent',
  TASK_PARENT_CLOSED: 'pick a parent that is still open, or add a task without `--parent`',
  TASK_PARENT_DEPTH: 'attach it with `--parent <T-NNN>` of a top-level task instead',
  TASK_PARENT_SELF: 'pick another parent, or drop `--parent`',
  TASK_PARENT_SCOPE: 'widen the parent scope with `trellis task edit <T-NNN> --scope <paths>`',
  TASK_ID_DUPLICATE: 'pick another id, or `trellis task show <T-NNN>` to inspect the existing one',
  TASK_REOPEN_ROLE: 'reopen with `--by human:<name>` or `--by coordinator:<name>`',
  TASK_BACKLOG_FULL: 'finish or cancel a task, or raise `TRELLIS_MAX_OPEN` in the environment',
  TASK_STALE_TAKEOVER_REFUSED: 'release the stale claim first: `trellis task recover <T-NNN> --by human:<name> --reason "<why>"`',

  // Evidence
  EVIDENCE_REQUIRED: 'add passing evidence: `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass`',
  EVIDENCE_UNKNOWN: 'run `trellis evidence list --task <T-NNN>` to see the ids',
  EVIDENCE_ALREADY_RETRACTED: 'add a new record instead: `trellis evidence add --verdict pass`',

  // Records
  RECORD_UNKNOWN: 'run `trellis record list` to see the ids',
  RECORD_RESOLVED: 'it is already resolved; `trellis record show <R-NNN>` shows the answer',
  RECORD_RESOLVE_ROLE: 'resolve it with `--by human:<name>`',

  // Leases
  LEASE_NOT_HELD: '`trellis lease status` lists held leases',
  LEASE_CONFLICT: 'release the competing lease, or `trellis lease status` to see its holder',
  LEASE_OUT_OF_SCOPE: 'claim with `--paths` inside the task scope, or widen the scope with `trellis task edit`',
  LEASE_LIMIT: 'release one with `trellis lease release <T-NNN> --by <actor>`',

  // Gates and checks
  GATE_STALE: 're-approve the gate: `trellis gate <Gx> --approve --by <role>:<name>`',
  GATE_OUT_OF_ORDER: 'approve the earlier gate first; `trellis next` names it',
  GATE_APPROVER: 'approve with a role that did not produce the work; `trellis brief` lists the approver',
  GATE_BLOCKED: 'run `trellis check` to see the failing checks, then fix them',

  // Board and artifacts
  TASKS_TABLE_MISSING: 'restore the Markdown table in `.trellis/docs/TASKS.md`',
  TASK_INVALID: 'run `trellis check` to see which rule failed',

  // Project state
  ALREADY_INITIALIZED: 'run `trellis status --dir <dir>` to use the existing project, or remove `.trellis/` to start over',

  // Follow-ups and parents
  FOLLOWUP_PARENT_STATE: 'finish or claim the parent first: `trellis task show <T-NNN>`',
  FOLLOWUP_DEPTH: 'attach it with `--parent <T-NNN>` of a top-level task instead',
  FOLLOWUP_FANOUT: 'there are already three: `trellis task list --children-of <T-NNN>`',
  FOLLOWUP_SCOPE: 'keep it inside the parent: `trellis task edit <T-NNN> --scope <paths>`',
  PARENT_HAS_OPEN_CHILDREN: 'finish or cancel them: `trellis task list --children-of <T-NNN>`',
  PARENT_LEASE_HELD: 'release the parent lease: `trellis lease release <T-NNN> --by <actor>`',
  // The refusal carries the gate it needs in `details`; a static hint here
  // contradicted the message and told the agent to approve the wrong gate.
  TASK_BEFORE_PLAN: (details) =>
    `approve ${details?.gate ?? 'the plan gate'} first: \`trellis gate ${details?.gate ?? 'G2'} --approve --by <role>:<name>\``,
  TASK_BACKLOG_FORCE_ROLE: 'pass `--force` with `--by human:<name>`',
  TASK_LEASE_HELD_BY_OTHER: 'release it: `trellis lease release <T-NNN> --by <actor>`',
  TASK_SCOPE_INVALID: 'use a relative path without `..` or `*`: `trellis task edit <T-NNN> --scope <paths>`',
  TASK_SCOPE_PROSE: 'rerun with `--force` to drop the prose, or edit the cell by hand',
  TASK_STATUS_INVALID: 'fix the row, or set it with `trellis task report --state todo`',
  TASK_CANCEL_ROLE: 'cancel with `--by human:<name>` or `--by coordinator:<name>`',
  TASK_CANCEL_STATE: 'run `trellis task show <T-NNN>` to see its state',
  TASK_RECOVER_ROLE: 'recover with `--by human:<name>` or `--by coordinator:<name>`',
  TASK_RECOVER_STATE: 'only `in_progress` without a lease can be recovered: `trellis task show <T-NNN>`',
  TASK_RECOVER_LEASE: 'release the lease first: `trellis lease release <T-NNN> --by <actor>`',
  SCOPE_APPLY_WIDENS: 'apply narrower paths with `trellis scope suggest --task <T-NNN> --apply`',
  QUESTION_NOT_ASKABLE: 'ask on a task that is `in_progress` or `done`: `trellis task show <T-NNN>`',

  // Storage
  EVIDENCE_CORRUPT: 'rebuild the shard with `trellis reindex`',
  EVIDENCE_SUPERSEDE_ROLE: 'supersede with `--by reviewer:<name>`',
  EVIDENCE_SUPERSEDE_TASK: 'list the task first: `trellis evidence list --task <T-NNN>`',
  EVIDENCE_RETRACT_ROLE: 'retract with `--by reviewer:<name>`',
  RECORDS_CORRUPT: 'inspect `.trellis/records.jsonl`; the last line may be torn',
  REPORT_INDEX_CORRUPT: 'inspect `.trellis/reports/index.jsonl`',
  REPORT_UNKNOWN: 'run `trellis task reports <T-NNN>` to see the ids',
  REPORT_TASK_MISMATCH: 'supersede within the same task: `trellis task reports <T-NNN>`',
  REPORT_FILE_MISSING: 'pass an existing path with `--file`, or use `--text`',

  // Gates
  GATE_ALREADY_SATISFIED: 'run `trellis status` to see the remaining gates',
  GATE_WAIVER_APPROVER: 'waive with `--by human:<name>`',

  // Documents and ADRs
  DOC_SCAFFOLD_ROLE: 'scaffold with `--by human:<name>` or `--by architect:<name>`',
  ARTIFACT_EXISTS: 'edit the existing file, or run `trellis doc list` to see it',
  ADR_UNKNOWN: 'run `trellis adr list` to see the adr files',
  ADR_ROLE: 'create with `--by human:<name>` or `--by architect:<name>`',
  ADR_EXISTS: 'run `trellis adr list` to see the existing records',
  BOARD_COLUMN_UNKNOWN: 'run `trellis board stats` to see the column names',

  // ADRs, backups, milestones
  ADR_TERMINAL: 'start a new decision: `trellis adr new --title <decision> --by <role>:<name>`',
  ADR_TRANSITION: 'set it with `trellis adr set-status <number> <proposed|accepted|rejected|superseded> --by <role>:<name>`',
  ADR_STATUS_MISSING: 'add a Status line to the ADR, or `trellis adr set-status <number> accepted --by human:<name>`',
  BACKUP_EXISTS: 'choose another `--out` directory, or remove the existing one',
  RESTORE_EXISTS: 'pass `--force` to overwrite, or restore into a new `--dir <path>`',
  MILESTONE_UNKNOWN: 'run `trellis milestone list` to see milestone ids',
  MILESTONE_ROLE: 'close with `--by human:<name>` or `--by coordinator:<name>`',
  MILESTONE_OPEN_TASKS: 'finish or cancel them: `trellis task list --status todo`',

  // Process
  INTERNAL: 'rerun with `--json` for the detail and report the command',
  SKILL_EXISTS: 'rerun with `trellis skill sync --force` to overwrite',
  LEASE_REAP_ROLE: 'reap with `--by human:<name>`'
};

const ACTIONABLE = /`[^`]+`|\brun\b|\buse\b|\badd\b|\bpass\b/;

export function withHint(code, message, details = {}) {
  const hint = typeof HINTS[code] === 'function' ? HINTS[code](details) : HINTS[code];
  if (!hint) return message;
  if (ACTIONABLE.test(message)) return message;
  return `${message} — ${hint}`;
}
