import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { PROTOCOL_VERSION, TASK_STATUSES } from './core/constants.mjs';
import { ProtocolError, RefusedError, UsageError, UnavailableError } from './core/errors.mjs';
import { sessionId, withSession } from './core/identity.mjs';
import { summarize } from './core/checks.mjs';
import { listDocs, showDoc, checkDoc, scaffoldDoc, createAdr } from './core/docs.mjs';
import { closeMilestone, getMilestone, listMilestones, reopenMilestone } from './core/milestones.mjs';
import { planCoverage, sourceMap } from './core/coverage.mjs';
import { planTrace } from './core/trace.mjs';
import { listAdrs, setAdrStatus } from './core/adr.mjs';
import { loadState, saveState, appendAudit } from './core/store.mjs';
import { gateLabel, renderStatusPanel, renderContextPanel, renderApproval, renderInbox, renderStoredProposal, renderProposalStatus, renderProposalImpact, renderAssessment, preferPanel } from './core/text.mjs';
import { listRecords, getRecord, showProposal } from './core/records.mjs';
import { decisionCommand } from './core/inbox.mjs';
import { listChanges, getChange } from './core/changes.mjs';
import { listGuides, readGuide } from './core/guides.mjs';
import { listTrustedKeys } from './core/signing.mjs';
import { listIntegrations } from './core/integrations.mjs';
import { saveTaskReport, listTaskReports, readTaskReport, taskReportSummary } from './core/reports.mjs';
import { searchProject } from './core/search.mjs';
import { clampText, paginate, parseLimit, taskCard, fullTask, recordCard, childrenOf } from './core/page.mjs';
import { boardStats, stripBoardColumn } from './core/board.mjs';
import {
  initProject,
  syncSkill,
  projectStatus,
  proposalStatus,
  proposalImpact,
  projectContext,
  resolveActiveTask,
  runChecks,
  nextAction,
  agentBrief,
  projectReport,
  verifyTask,
  evidenceFor,
  taskShow,
  listProfiles
} from './core/project.mjs';
import {
  addTask,
  registerProposal,
  addRecord,
  resolveRecord,
  addChange,
  archiveChange,
  openIntegration,
  closeIntegration,
  addTrustedKey,
  askTask,
  answerTask,
  claimTask,
  startTask,
  reportTask,
  addTaskEvidence,
  reindex,
  approveGate,
  waiveGate,
  retractEvidence,
  releaseLease,
  heartbeatLease,
  compact
} from './core/mutations.mjs';
import { parseTasks } from './core/tasks.mjs';
import { leaseStatus, guardCommit } from './core/lease.mjs';
import { exportA2A } from './core/export-a2a.mjs';
import { selectTaskCommits, suggestScopeForTask } from './core/scope.mjs';
import { doctor } from './core/doctor.mjs';
import { startA2A } from './a2a/server.mjs';
import { backup, restore } from './core/backup.mjs';
import { applyTaskScope, recoverTask, cancelTask, finishTask, editTask, addTasks, reapLeases } from './core/mutations.mjs';

const execFileAsync = promisify(execFile);

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function readImport(file, kind) {
  try {
    const raw = file === '-' ? await readStdin() : await readFile(file, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    throw new UsageError(`cannot read ${kind} JSON from ${file}: ${error.message}`);
  }
}

async function proposalInput(options, allowed) {
  const source = options['from-decision'] === undefined ? 'from-proposal' : 'from-decision';
  for (const key of Object.keys(options)) {
    if (!GLOBAL_FLAGS.has(key) && !['dir', 'by', source, ...allowed].includes(key)) {
      throw new UsageError(`--${source} cannot be combined with --${key}`);
    }
  }
  if (source === 'from-proposal') return readImport(options[source], 'proposal');
}

const VALUE_OPTIONS = new Set([
  'dir',
  'profile',
  'name',
  'stage',
  'role',
  'by',
  'note',
  'reason',
  'disposition',
  'gap',
  'decision',
  'task',
  'kind',
  'uri',
  'verdict',
  'state',
  'status',
  'title',
  'text',
  'supersedes',
  'file',
  'related',
  'report-file',
  'report',
  'column',
  'session',
  'limit',
  'scope',
  'requirement',
  'draft-tasks',
  'edits',
  'exit',
  'milestone',
  'acceptance',
  'verification',
  'depends-on',
  'follow-up-of',
  'follow-up',
  'priority',
  'paths',
  'older-than',
  'proves',
  'archive-retracted',
  'question',
  'decision',
  'id',
  'limit',
  'port', 'assign', 'authorize', 'max-rounds', 'timeout-ms',
  'out',
  'from',
  'from-proposal',
  'from-decision',
  'run',
  'logs-keep',
  'supersedes',
  'file',
  'related',
  'report-file',
  'report',
  'session',
  'limit',
  'children-of',
  'parent',
  'source',
  'to',
  'batch',
  'strategy',
  'text',
  'severity',
  'resolution',
  'owner',
  'change',
  'spec',
  'until',
  'check',
  'task-id-mode',
  'verification-level',
  'command',
  'exit-code',
  'target',
  'key',
  'outcome',
  'commit'
]);

const FLAG_OPTIONS = new Set(['json', 'interactive', 'observe', 'approve', 'waive', 'staged', 'help', 'version', 'force', 'dry-run', 'a2a', 'apply', 'no-cancel', 'ready', 'cascade', 'context', 'strict', 'panel', 'empty-tasks', 'open', 'all', 'full', 'board', 'board-only', 'global', 'agents-md', 'permanent', 'clear', 'minimal', 'proposal', 'inbox', 'approval', 'reconcile']);

// A flag is only accepted where it means something. Every other flag is a
// usage error, so `task add --dry-run` cannot silently write a task.
const GLOBAL_FLAGS = new Set(['json', 'help', 'version', 'session']);
const INIT_FLAGS = ['empty-tasks', 'agents-md', 'minimal'];
const FLAG_SCOPES = {
  status: ['panel'],
  report: [],
  compact: ['dry-run', 'board', 'board-only'],
  gate: ['approve', 'waive', 'permanent'],
  guard: ['observe', 'staged'],
  scope: ['apply', 'force'],
  export: ['a2a'],
  'a2a:serve': ['no-cancel'],
  ui: ['port','dir'],
  run: ['assign','authorize','max-rounds','timeout-ms','interactive','dir'],
  'task:add': ['force', 'from-proposal', 'from-decision'],
  proposal: ['dir'],
  'proposal:extend': ['dir', 'requirement', 'scope', 'milestone', 'edits', 'draft-tasks', 'exit', 'acceptance', 'verification', 'limit'],
  'proposal:impact': ['dir', 'requirement', 'scope'],
  'proposal:revise': ['dir', 'limit', 'milestone', 'edits', 'reconcile'],
  'task:edit': ['force'],
  'task:report': ['dry-run'],
  'task:claim': ['dry-run'],
  'task:list': ['ready', 'full'],
  'task:cancel': ['cascade'],
  'task:show': ['context'],
  'task:finish': ['clear'],
  next: ['context'],
  context: ['panel', 'inbox', 'approval', 'requirement', 'proposal', 'draft-tasks', 'exit', 'from-proposal', 'edits', 'reconcile'],
  'record:list': ['open', 'full'],
  'record:add': ['severity', 'global', 'from-proposal'],
  'plan:coverage': ['strict'],
  'plan:trace': ['strict'],
  restore: ['force'],
  'lease:reap': ['observe'],
  'integration:list': ['open'],
  init: INIT_FLAGS,
  'skill:sync': ['force', 'agents-md'],
  'board:strip': ['dry-run'],
};

// One list per command, used by both HELP and the "unknown subcommand"
// errors. Hard-coded copies drifted: `task` listed 3 of 15, `evidence`
// listed none of its real handlers, and agents were told to run `task decide`
// long after it was deleted.
const SUBCOMMANDS = {
  proposal: ['show', 'status', 'impact', 'diff', 'revise', 'extend'],
  task: ['list', 'show', 'add', 'edit', 'claim', 'start', 'finish', 'ask', 'answer', 'report', 'report-save', 'report-show', 'reports', 'recover', 'cancel'],
  evidence: ['add', 'list', 'retract'],
  record: ['list', 'show', 'add', 'resolve'],
  change: ['list', 'show', 'add', 'archive'],
  lease: ['status', 'release', 'heartbeat', 'reap'],
  integration: ['open', 'list', 'close'],
  trust: ['add', 'list'],
  milestone: ['list', 'status', 'close', 'reopen'],
  adr: ['new', 'list', 'status', 'accept', 'reject', 'supersede', 'set-status'],
  doc: ['list', 'show', 'check', 'scaffold'],
  plan: ['coverage', 'trace'],
  skill: ['sync'],
  board: ['stats', 'strip']
};

function subcommandsOf(command) {
  return (SUBCOMMANDS[command] ?? []).join('|');
}

function validateFlags(command, subcommand, options) {
  if (!command) return;
  const key = subcommand ? `${command}:${subcommand}` : command;
  const allowed = new Set([...GLOBAL_FLAGS, ...(FLAG_SCOPES[key] ?? FLAG_SCOPES[command] ?? [])]);
  for (const name of Object.keys(options)) {
    if (!['proposal','run','ui'].includes(command) && !['assign','authorize','max-rounds','timeout-ms'].includes(name) && !FLAG_OPTIONS.has(name) && !['requirement', 'draft-tasks', 'exit', 'from-proposal', 'from-decision', 'edits'].includes(name)) continue;
    if (!allowed.has(name)) {
      throw new UsageError(`trellis ${command}${subcommand ? ` ${subcommand}` : ''} does not take --${name}`);
    }
  }
}

function parseArgv(argv) {
  const positionals = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      if (equals >= 0) {
        options[arg.slice(2, equals)] = arg.slice(equals + 1);
        continue;
      }
      const key = arg.slice(2);
      if (VALUE_OPTIONS.has(key)) {
        const value = argv[i + 1];
        if (value === undefined) throw new UsageError(`--${key} needs a value`);
        options[key] = value;
        i += 1;
      } else if (FLAG_OPTIONS.has(key)) {
        options[key] = true;
      } else {
        const suggestion = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
        if (VALUE_OPTIONS.has(suggestion) || FLAG_OPTIONS.has(suggestion)) {
          throw new UsageError(`unknown option --${key}; did you mean --${suggestion}?`);
        }
        throw new UsageError(`unknown option --${key}`);
      }
    } else {
      positionals.push(arg);
    }
  }

  const command = positionals.shift() ?? null;
  let subcommand = null;
  if (Object.hasOwn(SUBCOMMANDS, command) || ['guard', 'profile', 'scope', 'a2a'].includes(command)) {
    subcommand = positionals.shift() ?? null;
  }
  validateFlags(command, subcommand, options);
  return { command, subcommand, positionals, options };
}

function dirOf(args, positionalIndex = 0) {
  if (args.options.dir) return path.resolve(args.options.dir);
  const candidate = args.positionals[positionalIndex];
  // An evidence/task/question id is never a project directory. Treating it as
  // one turns `evidence retract EV-...` into a scan of a non-existent root.
  // Every id shape the CLI accepts must be listed here, or the id is mistaken
  // for a directory and the command reports "unknown" instead of "wrong root".
  const looksLikeId =
    typeof candidate === 'string' && /^(EV-[A-Za-z0-9-]+|T-(?:\d+|[0-9a-f]{8})|Q-\d+|R-\d+|RP-\d+|C-\d+)$/.test(candidate);
  if (typeof candidate === 'string' && !looksLikeId) return path.resolve(candidate);
  return defaultDir(args);
}

// The environment supplies a default, never an override: an explicit --dir or
// positional directory is resolved before this is consulted. `defaultsUsed`
// lets the JSON envelope say which value came from where, so a caller can tell
// a deliberate target from an inherited one.
function defaultDir(args) {
  const fromEnv = process.env.TRELLIS_DIR;
  if (fromEnv && fromEnv.trim() !== '') {
    args.defaultsUsed.dir = 'TRELLIS_DIR';
    return path.resolve(fromEnv);
  }
  return process.cwd();
}

// A write or read that may omit its task id: only a live session pointer can
// supply it. The pointer is re-validated against the board and the lease, and
// the actor must be the one that started the task, so the shortcut never
// crosses a takeover or a released lease.
async function activeTaskIdFor(dir, options, args, command) {
  const explicit = args.positionals[0];
  if (explicit) return explicit;
  const session = sessionId();
  if (!session) {
    throw new UsageError(`${command} needs a task id (or --session plus a task started by task start)`);
  }
  const active = await resolveActiveTask(dir, { session, actor: options.by ?? null });
  if (!active) {
    throw new UsageError(`no active task for session '${session}'; pass a task id or run task start`);
  }
  return active.task.id;
}

const EXPERT_BOARD_STRIP =
  '`board strip` is an expert command: it removes a column outright. Use `trellis compact --board-only` for routine board cleanup.';

function usage() {
  return `trellis ${PROTOCOL_VERSION}

An agent-facing protocol for building projects: stages, artifacts, gates, roles,
tasks and evidence. Files are the source of truth; .trellis/ is the index.

Usage:
  trellis <command> [options]

Start here:
  trellis init [project-dir] [--profile <generic|web-app|library|cli|solo>] [--name <name>] [--agents-md]
      (works on an existing project; creates <project>/.trellis/ and, once,
       the agent skill .agents/skills/trellis/SKILL.md; never overwrites;
       profile defaults to generic, name defaults to the directory name;
       --minimal defers optional artifacts and companion skills)
  trellis status [dir] [--panel] [--json]
  trellis next [dir] [--role <role>] [--context] [--limit <n>] [--batch <n>] [--strategy priority|unblock|oldest] [--json]
  trellis brief [dir] [--role <role>] [--json]
  trellis context [dir] [--role <role>] [--inbox [--limit <n>] | --approval [--limit <n>] | --from-proposal <file|-> (--edits <json> | --reconcile [--edits <json>]) [--decision <R-NNN>] [--milestone <M0>] [--limit <n>] | --requirement <text> [--scope <paths>] [--milestone <M0>] [--limit <n>] [--proposal [--draft-tasks <json> | [--exit <n>] [--acceptance <a>] [--verification <v>]]]] [--panel] [--json]
  trellis check [dir] [--stage <stage>] [--json]
  trellis report [dir] [--json]
  trellis guide [G0..G7|ARTIFACT] [--json]
  trellis search <query> [--limit <n>] [--dir <dir>]
  trellis help [command] [subcommand]
  trellis completion <bash|zsh|fish> [--json]

Plan and documents:
  trellis doc list [dir] [--json]
  trellis doc show <ID> [dir] [--json]
  trellis doc check <ID> [dir] [--json]
  trellis doc scaffold <ID> --by <role>:<name> [dir]
  trellis adr new --title <decision> [--status proposed|accepted|superseded] --by <role>:<name> [dir] [--json]
  trellis adr list [dir] [--json]
  trellis milestone list [dir] [--json]
  trellis milestone close <M0> --by <role>:<name> [--note <text>] [dir]
  trellis plan coverage [dir] [--strict] [--json]
  trellis plan trace [dir] [--strict] [--json]
  trellis profile list [--json]
  trellis change <list|show|add|archive> ...   (a change is a unit of new work; its tasks are excluded from plan digests)

Work the board:
  trellis task add --title <text> --scope <paths> --acceptance <text> --verification <text>
                   [--role <role>] [--milestone <M0>] [--depends-on <T-NNN>]
                   [--priority <high|medium|low>] [--follow-up-of <T-NNN>] [--id <T-NNN>]
                   --by <role>:<name> [--dir <dir>]
  trellis task add --from-proposal <json|-> --decision <R-NNN> --change <new|C-NNN> --by <role>:<name>
  trellis task add --from-decision <R-NNN> --change <new|C-NNN> --by <role>:<name>
  trellis task list [dir] [--status <s>] [--role <r>] [--ready] [--limit <n>] [--full] [--dir <dir>]
  trellis task show [T-NNN] [dir] [--context] [--json]
  trellis task claim <T-NNN> --by <role>:<name> [--paths <a,b>] [--dir <dir>]
  trellis task start <T-NNN> --by <role>:<name> [--paths <a,b>] [--dir <dir>]
  trellis task ask <T-NNN> --question <text> --by <role>:<name> [--dir <dir>]
  trellis task answer <R-NNN> --decision <text> --follow-up required|none --by human:<name>
  trellis task finish [T-NNN] --run <command> [--report <text> | --report-file <path>] (--clear | --disposition clear | --gap <text> | --decision <text>) --by <role>:<name>
  trellis task report <T-NNN> --state <todo|ready|in_progress> [--note <text>] [--by <role>:<name>] [--dir <dir>]
  trellis task report-save <T-NNN> (--text <text> | --file <path>) [--title <t>] [--supersedes <RP-NNN>] --by <role>:<name>
  trellis task reports [<T-NNN>] [--all]
  trellis task report-show <RP-NNN>
  trellis task recover <T-NNN> --by human:<name> --reason <text> [--to ready|todo]
  trellis task cancel <T-NNN> --by human:<name> --reason <text>
  trellis task edit <T-NNN> [--force] [--title <t>] [--acceptance <a>] [--verification <v>] [--depends-on <list>] [--scope <paths>] [--priority <p>] --by <role>:<name>
  trellis evidence add --task <T-NNN> --kind <kind> --uri <file|url|commit>
                              --verdict <pass|fail|inconclusive> --by <role>:<name> [--dir <dir>]
  trellis evidence retract <EV-id> --by <role>:<name> --reason <text> [--dir <dir>]
  trellis evidence list [--task <T-NNN>] [--limit <n>] [--dir <dir>] [--json]
  trellis verify <T-NNN> [--dir <dir>] [--json]
  trellis record list [dir] [--open] [--status open|resolved] [--kind gap|decision] [--from <T-NNN>] [--limit <n>] [--full]
  trellis record show <R-NNN> [dir] [--json]
  trellis record add --kind gap|decision --text <text> (--from <T-NNN> | --global) --by <role>:<name>
  trellis record add --from-proposal <json|-> --by <role>:<name>
  trellis proposal show <R-NNN> [--json]
  trellis proposal status <R-NNN|T-NNN|C-NNN|M0> [--json]
  trellis proposal impact <R-NNN|T-NNN|C-NNN|M0> --requirement "<change>" [--scope <paths>] [--json]
  trellis proposal diff <R-NNN> <R-NNN> [--json]
  trellis proposal extend <R-NNN> --requirement "<change>" [--edits <json>] [--draft-tasks <json>] [--milestone <M0>] [--json]
  trellis proposal revise <R-NNN> (--edits <json> | --reconcile [--edits <json>]) [--milestone <M0>] [--limit <n>] [--json]
  trellis record resolve <R-NNN> --resolution <text> [--follow-up required|none] --by <role>:<name>
  trellis lease status [--dir <dir>] [--json]
  trellis lease release <T-NNN> --by <role>:<name>
  trellis lease heartbeat [T-NNN] --by <role>:<name>
  trellis lease reap --older-than <hours> --by human:<name> [--observe] [--dir <dir>]
  trellis integration open --target <ref> [--task <T-NNN>] [--commit <sha>] --by <role>:<name>
  trellis integration list [dir] [--open] [--target <ref>] [--json]
  trellis integration close <I-NNN> --by <role>:<name> [--outcome merged|abandoned]
  trellis guard commit --task <T-NNN> (--staged | --paths <a,b>) [--observe] [--dir <dir>]
  trellis scope suggest --task <T-NNN> [dir] [--json]

Approve and release:
  trellis gate <G0|G1|G2|G3|G4|G5|G6|G7> --approve|--waive --by <role>:<name>
                              [--task <T-NNN>] [--note <text>|--reason <text>] [--until <ISO date>|--permanent] [--check <CODE>] [--dir <dir>]
  trellis trust add --role <role> --key <public-key.pem> --by human:<name>
  trellis trust list [dir] [--json]
  trellis export --a2a [dir] [--json]
  trellis run [dir] [--assign T-ID:codex:model,T-ID:dsh:configured] [--max-rounds <n>] [--timeout-ms <n>] [--interactive] [--authorize <confirmation>] [--json]
  trellis ui [dir] [--port <n>] [--json]
  trellis a2a serve [dir] [--port <n>] [--no-cancel]
  trellis backup [dir] --out <directory>
  trellis restore [dir] --from <directory> [--force]

Maintain:
  trellis reindex [dir] [--json]
  trellis compact [dir] [--dry-run] [--archive-retracted <days>] [--logs-keep <days>] [--board] [--board-only] [--json]
  trellis skill sync [dir] [--force]
  trellis board stats [dir] [--json]
  trellis board strip [dir] --column <name> [--dry-run]   (expert: removes a column outright; prefer compact --board-only for routine cleanup)
  trellis doctor [dir] [--json]

Other:
  trellis --version
  trellis --help

Global flags:
  --json          print the machine envelope; wins over --panel
  --session <id>  stamp audit/evidence with the agent session; task start binds
                  its task, so show/heartbeat/finish may omit the task id

Exit codes:
  0 success / checks pass
  2 usage error
  3 refused / checks fail
  4 unavailable (missing state, unreadable artifact, git failure)
`;
}


const HELP_DETAILS = {
  'proposal:extend': [
    'Use existing task IDs for --edits (acceptance, verification, dependsOn). Dependencies may reference new draft keys such as P1.',
    'For a single new task use --scope, --exit, --acceptance and --verification.'
  ],
  status: [
    '--panel    render one boxed panel instead of the plain listing',
    '--json     print the machine envelope; wins over --panel',
    '--dir      project directory (default: TRELLIS_DIR, then cwd)'
  ],
  context: [
    '--role     filter task candidates by role; an actor form (executor:alice) also scopes leases',
    '--approval    preview the routed gate, changes, evidence, blockers and eligible CLI commands',
    '--inbox       show the current gate, human decisions, follow-ups, gaps, checks and lease conflicts',
    '--requirement  review related tasks, decisions, changes, roadmap exits and approval impact',
    '--scope        check comma-separated paths against scopes and leases for this request',
    '--milestone    inspect a proposed milestone for this request',
    '--limit        items per group (inbox/approval 5, requirement 10, 0 for all)',
    '--proposal     preview tasks, scope overlaps, dependencies and exit coverage for --requirement (read-only)',
    '--exit         with --proposal and --milestone, cite this exit number on a single draft',
    '--acceptance, --verification   optional criteria and checks for one proposed task',
    '--draft-tasks  JSON array for --proposal, e.g. [{"title":"API"},{"title":"UI","dependsOn":["P1"]}]',
    '               Each draft takes title, scope, acceptance, verification, dependsOn and exit (with --milestone).',
    '--from-proposal  revise a saved complete draft. Use --decision to select a matching base decision.',
    '--reconcile    choose this version for fresh review when required revisions conflict. Edits are optional.',
    '--edits        patch original keys, e.g. {"P1":{"scope":"src/api"},"P2":null}. Submit the result for fresh review.',
    '--panel    render one compact panel (default on a terminal)',
    '--json     print the machine envelope',
    '--dir      project directory (default: TRELLIS_DIR, then cwd)'
  ]
};

const HELP = {
  init: ['Create .trellis/ in a new or existing project.', 'trellis init [project-dir] [--profile <p>] [--name <n>] [--empty-tasks] [--minimal] [--agents-md] [--task-id-mode seq|hash] (AGENTS.md pointer is created when absent; --agents-md also updates an existing one; --minimal defers optional artifacts, the starter ADR, gate guides and companion skills)'],
  status: ['Where the project is: stage, gates, task counts, attention.', 'trellis status [dir] [--panel] [--json]'],
  check: ['Run the structural checks, optionally for one stage.', 'trellis check [dir] [--stage <stage>] [--json]'],
  next: ['The one action allowed now (tasks batch, gate, or stop reason).', 'trellis next [dir] [--role <role>] [--context] [--limit <n>] [--batch <n>] [--strategy priority|unblock|oldest] [--json]'],
  brief: ['The gate brief: read set, write set, prohibitions, next commands.', 'trellis brief [dir] [--role <role>] [--json]'],
  context: ['One read-only view of stage, gate, candidates, active tasks, records, leases and the next command.', 'trellis context [dir] [--role <role>] [--inbox [--limit <n>] | --approval [--limit <n>] | --from-proposal <file|-> (--edits <json> | --reconcile [--edits <json>]) [--decision <R-NNN>] [--milestone <M0>] [--limit <n>] | --requirement <text> [--scope <paths>] [--milestone <M0>] [--limit <n>] [--proposal [--draft-tasks <json> | [--exit <n>] [--acceptance <a>] [--verification <v>]]]] [--panel] [--json]'],
  guide: ['Read the method and review guide for a gate or artifact.', 'trellis guide [G0..G7|ARTIFACT] [--json]'],
  report: ['Progress and gaps: gates, tasks, stale gates, questions, leases.', 'trellis report [dir] [--json]'],
  gate: ['Approve or waive a gate.', 'trellis gate <G0..G7> (--approve|--waive) --by <role>:<name> [--task T-NNN] [--note <t>] [--reason <why>] [--until <ISO date> | --permanent] [--check <CODE>]'],
  doc: ['Inspect and scaffold the project documents.', 'trellis doc <list|show|check|scaffold> ...'],
  'doc:list': ['List the document artifacts, their paths and existence.', 'trellis doc list [dir] [--json]'],
  'doc:show': ['Print one document (or its path/metadata with --json).', 'trellis doc show <ID> [dir] [--json]'],
  'doc:check': ['Run the structural checks for one document.', 'trellis doc check <ID> [dir] [--json]'],
  'doc:scaffold': ['Create a missing document from its template (never overwrites).', 'trellis doc scaffold <ID> --by <role>:<name> [dir] [--json]'],
  plan: ['Plan coverage and chain tracing.', 'trellis plan <' + subcommandsOf('plan') + '> ...'],
  search: ['Find related records and tasks by text.', 'trellis search <query> [--limit <n>] [--dir <dir>] [--json]'],
  board: ['Inspect or trim the task board.', 'trellis board <stats|strip> [dir] [--column <name>] [--dry-run] [--json]'],
  'board:strip': ['Remove a whole column from the task board (expert, destructive).', 'trellis board strip [dir] --column <name> [--dry-run] [--json]'],
  skill: ['Manage the agent skill in a project.', 'trellis skill sync [dir] [--force] [--agents-md] (pointer is created when AGENTS.md is absent; --agents-md also updates an existing one)'],
  change: ['Change-level work: a small object for new work after the plan is approved.', 'trellis change <' + subcommandsOf('change') + '> ...'],
  'change:list': ['List changes (optionally only one status).', 'trellis change list [dir] [--status open|archived] [--json]'],
  'change:show': ['Show one change and its linked tasks.', 'trellis change show <C-NNN> [--json]'],
  'change:add': ['Open a change with scope and acceptance; tasks link via --change.', 'trellis change add --title <t> --scope <paths> --acceptance <a> [--spec <text>] --by <role>:<name>'],
  'change:archive': ['Archive a change once its linked tasks are closed.', 'trellis change archive <C-NNN> --by <role>:<name> [--note <text>]'],
  proposal: ['Read, compare and revise saved proposals.', 'trellis proposal <' + subcommandsOf('proposal') + '> ...'],
  'proposal:show': ['Recover the original proposal and decision history.', 'trellis proposal show <R-NNN> [--json]'],
  'proposal:status': ['Trace a proposal from a decision, task, change or milestone to current evidence and reviews.', 'trellis proposal status <R-NNN|T-NNN|C-NNN|M0> [--json]'],
  'proposal:impact': ['Review completed work, retests, downstream dependencies and gate effects. Scope narrows the starting tasks.', 'trellis proposal impact <R-NNN|T-NNN|C-NNN|M0> --requirement "<change>" [--scope <paths>] [--json]'],
  'proposal:diff': ['Compare task fields by direct revision mapping or displayed draft key.', 'trellis proposal diff <R-NNN> <R-NNN> [--json]'],
  'proposal:extend': ['Preview new tasks and edits to registered work for fresh review.', 'trellis proposal extend <R-NNN> --requirement "<change>" [--edits <json>] [--draft-tasks <json>] [--milestone <M0>] [--json]'],
  'proposal:revise': ['Preview edits or reconcile competing versions for fresh review.', 'trellis proposal revise <R-NNN> (--edits <json> | --reconcile [--edits <json>]) [--milestone <M0>] [--limit <n>] [--json]'],
  record: ['Persist gaps and decisions so they are not forgotten.', 'trellis record <' + subcommandsOf('record') + '> ...'],
  'record:list': ['List records.', 'trellis record list [dir] [--open] [--status open|resolved] [--kind gap|decision] [--severity high|medium|low] [--from <T-NNN>] [--related <T-NNN>] [--json]'],
  'record:add': ['Add a gap or decision record.', 'trellis record add --kind gap|decision --text <text> [--from <T-NNN> | --global] [--severity high|medium|low] [--owner <actor>] --by <role>:<name>\n  trellis record add --from-proposal <json|-> --by <role>:<name>'],
  'record:resolve': ['Resolve a record; decisions require a human and --follow-up.', 'trellis record resolve <R-NNN> --resolution <text> [--follow-up required|none] --by <role>:<name>'],
  'plan:coverage': ['Map PROJECT acceptance and ROADMAP exits to tasks; validate linked RESEARCH and ADR anchors.', 'trellis plan coverage [dir] [--strict] [--json]'],
  'plan:trace': ['Read-only traversal of PROJECT -> RESEARCH/ADR -> ROADMAP -> tasks -> evidence; reports breaks.', 'trellis plan trace [dir] [--strict] [--json]'],
  milestone: ['Milestone declared status (computed vs declared).', 'trellis milestone <list|status|close|reopen> ...'],
  'milestone:list': ['List milestones with computed and declared status.', 'trellis milestone list [dir] [--json]'],
  'milestone:status': ['Show one milestone.', 'trellis milestone status <M0> [dir] [--json]'],
  'milestone:close': ['Declare a milestone done (all tasks closed).', 'trellis milestone close <M0> --by <role>:<name> [--note <text>] [dir]'],
  'milestone:reopen': ['Reopen a declared milestone.', 'trellis milestone reopen <M0> --by <role>:<name> [--note <text>] [dir]'],
  adr: ['Architecture decision records.', 'trellis adr <new|list|status|accept|reject|supersede|set-status> ...'],
  'adr:list': ['List ADRs with their Status section.', 'trellis adr list [dir] [--json]'],
  'adr:status': ['Show one ADR status.', 'trellis adr status <number|file> [dir] [--json]'],
  'adr:accept': ['Mark an ADR accepted.', 'trellis adr accept <number|file> --by <role>:<name> [--note <text>] [dir]'],
  'adr:reject': ['Mark an ADR rejected.', 'trellis adr reject <number|file> --by <role>:<name> [--note <text>] [dir]'],
  'adr:supersede': ['Mark an ADR superseded.', 'trellis adr supersede <number|file> --by <role>:<name> [--note <text>] [dir]'],
  'adr:set-status': ['Set an ADR status explicitly.', 'trellis adr set-status <number|file> <proposed|accepted|rejected|superseded> --by <role>:<name> [dir]'],
  'adr:new': ['Create the next ADR from the template and audit it.', 'trellis adr new --title <decision> [--status proposed|accepted|superseded] --by <role>:<name> [dir] [--json]'],
  task: ['Task board operations.', 'trellis task <' + subcommandsOf('task') + '> ...'],
  'task:show': ['Show one task, optionally with its context (read set, parent, children, evidence).', 'trellis task show [T-NNN] [dir] [--context] [--json] (the id may be omitted when the session has an active task)'],
  'task:list': ['List the task board.', 'trellis task list [dir] [--status <status>] [--role <role>] [--ready] [--children-of <T-NNN>] [--limit <n>] [--full] [--json]'],
  'task:add': ['Validate and append a task row. With --from-proposal, use --change new to open a change and register the reviewed batch together.', 'trellis task add --title <t> --scope <paths> --acceptance <a> --verification <v> --by <role>:<name> [--change <C-NNN>] [--role <role>] [--milestone <M0>] [--priority high|medium|low] [--depends-on <ids>] [--follow-up-of <T-NNN>] [--parent <T-NNN>] [--source <ref>] [--id <T-NNN>] [--from <json>] [--force]\n  trellis task add --from-proposal <json|-> --decision <R-NNN> --change <new|C-NNN> --by <role>:<name>\n  trellis task add --from-decision <R-NNN> --change <new|C-NNN> --by <role>:<name>'],
  'task:claim': ['Claim a task (creates the lease) or take over an orphaned claim.', 'trellis task claim <T-NNN> --by <role>:<name> [--paths <a,b>] [--dry-run]'],
  'task:start': ['Claim only a task that next names for this role, then return its work package. With --session it binds the task to the session.', 'trellis task start <T-NNN> --by <role>:<name> [--paths <a,b>] [--session <id>]'],
  'task:ask': ['Record a decision needed from a human.', 'trellis task ask <T-NNN> --question <text> --by <role>:<name>'],
  'task:answer': ['Resolve a decision record as a human.', 'trellis task answer <R-NNN> --decision <text> --follow-up required|none --by human:<name>'],
  'task:reports': ['List archived task reports.', 'trellis task reports [<T-NNN>] [dir] [--all] [--json]'],
  'task:report-show': ['Read an archived report.', 'trellis task report-show <RP-NNN> [dir] [--json]'],
  'task:report-save': ['Archive a narrative task report.', 'trellis task report-save <T-NNN> (--text <text> | --file <path>) [--title <t>] [--supersedes <RP-NNN>] --by <role>:<name>'],
  'task:report': ['Report a task state (todo, ready, in_progress); done is set by task finish.', 'trellis task report <T-NNN> --state <todo|ready|in_progress> [--note <text>] [--by <role>:<name>] [--dry-run]'],
  'task:recover': ['Return an in_progress task with no lease to ready or todo.', 'trellis task recover <T-NNN> --by human:<name> --reason <text> [--to ready|todo]'],
  'task:cancel': ['Cancel work that is no longer needed; canceled tasks do not satisfy dependencies.', 'trellis task cancel <T-NNN> --by human:<name> --reason <text> [--cascade]'],
  'task:finish': ['Run verification, record evidence and declare disposition.', 'trellis task finish [T-NNN] --run <command> (--clear | --disposition clear | --gap <text> | --decision <text>) [--proves <A1,A2>] [--report <text> | --report-file <path>] --by <role>:<name> (the id may be omitted when the session has an active task)'],
  'task:edit': ['Edit a task field through the board validator (adds an audit record).', 'trellis task edit <T-NNN> [--title <t>] [--acceptance <a>] [--verification <v>] [--depends-on <list>] [--scope <paths>] [--parent <T-NNN>] [--source <ref>] [--priority <p>] [--force] --by <role>:<name>'],
  evidence: ['Evidence log operations.', 'trellis evidence <' + subcommandsOf('evidence') + '> ...'],
  'evidence:add': ['Record evidence for a task.', 'trellis evidence add --task <T-NNN> --kind <kind> --uri <file|url|commit> --verdict <pass|fail|inconclusive> [--proves <text|A1,A2>] [--verification-level asserted|machine|independent] [--command <cmd> --exit-code <n>] [--supersedes <EV,...>] --by <role>:<name>'],
  'evidence:list': ['List evidence, optionally for one task.', 'trellis evidence list [--task <T-NNN>] [--limit <n>] [--json]'],
  'record:show': ['Show one record in full.', 'trellis record show <R-NNN> [dir] [--json]'],
  'evidence:retract': ['Retract evidence with a reason (human, reviewer, verifier).', 'trellis evidence retract <EV-id> --by <role>:<name> --reason <text>'],
  verify: ['Check whether a task has enough passing evidence.', 'trellis verify <T-NNN> [--json]'],
  lease: ['Write leases.', 'trellis lease <' + subcommandsOf('lease') + '> ...'],
  'lease:status': ['List held leases.', 'trellis lease status [--json]'],
  'lease:release': ['Release a held lease.', 'trellis lease release <T-NNN> --by <role>:<name>'],
  'lease:reap': ['Release leases older than a threshold (human only), or report with --observe.', 'trellis lease reap --older-than <hours> --by human:<name> [--reason <text>] [--observe]'],
  integration: ['Integration intent: name who is landing on a target, to avoid two writers on one target.', 'trellis integration <' + subcommandsOf('integration') + '> ...'],
  'integration:open': ['Open an integration intent on a target branch/ref.', 'trellis integration open --target <ref> [--task <T-NNN>] [--commit <sha>] [--note <text>] --by <role>:<name>'],
  'integration:list': ['List integration intents (optionally open ones or one target).', 'trellis integration list [dir] [--open] [--target <ref>] [--json]'],
  'integration:close': ['Close an integration intent with merged or abandoned.', 'trellis integration close <I-NNN> --by <role>:<name> [--outcome merged|abandoned] [--commit <sha>]'],
  trust: ['Trusted Ed25519 public keys for signed approvals and waivers.', 'trellis trust <' + subcommandsOf('trust') + '> ...'],
  'trust:add': ['Trust an Ed25519 public key for one role (human only).', 'trellis trust add --role <role> --key <public-key.pem> --by human:<name>'],
  'trust:list': ['List trusted public keys.', 'trellis trust list [dir] [--json]'],
  'lease:heartbeat': ['Refresh a held lease after work (holder only).', 'trellis lease heartbeat [T-NNN] --by <role>:<name> (the id may be omitted when the session has an active task)'],
  guard: ['Check a set of paths against the task scope and held leases.', 'trellis guard commit --task <T-NNN> (--staged | --paths <a,b>) [--observe]'],
  reindex: ['Rebuild state.json from the artifacts.', 'trellis reindex [dir] [--json]'],
  compact: ['Fold the evidence log, rotate audit.jsonl, and optionally compact closed board rows. --board-only limits compaction to the task board.', 'trellis compact [dir] [--dry-run] [--archive-retracted <days>] [--logs-keep <days>] [--board] [--board-only] [--json]'],
  scope: ['Write-scope helpers.', 'trellis scope suggest --task <T-NNN> [--apply --by <role>:<name>]'],
  'scope:suggest': ['Suggest a file-level scope from commits for the task.', 'trellis scope suggest --task <T-NNN> [dir] [--apply --by <role>:<name>] [--json]'],
  export: ['Read-only projections.', 'trellis export --a2a [dir] [--json]'],
  a2a: ['A2A HTTP endpoint (read tasks, cancel work).', 'trellis a2a serve [dir] [--port <n>] [--no-cancel]'],
  run: ['Preview task assignments. Repeat with --authorize and the preview confirmation to launch hosts. Charges may apply.', 'trellis run [dir] [--assign T-ID:codex:model,T-ID:dsh:configured] [--max-rounds <n>] [--timeout-ms <n>] [--interactive] [--authorize <confirmation>] [--json]'],
  ui: ['Local Trellis Console (127.0.0.1). Preview, authorize and start, pause dispatch or cancel a run. Charges may apply.', 'trellis ui [dir] [--port <n>] [--json]'],
  'a2a:serve': ['Serve the A2A endpoint.', 'trellis a2a serve [dir] [--port <n>] [--no-cancel]'],
  backup: ['Copy .trellis/ into a new directory with a manifest.', 'trellis backup [dir] --out <directory>'],
  restore: ['Restore .trellis/ from a backup directory.', 'trellis restore [dir] --from <directory> [--force]'],
  profile: ['Profiles.', 'trellis profile list [--json]'],
  'profile:list': ['List the available profiles.', 'trellis profile list [--json]'],
  doctor: ['Check the environment and the project ledgers.', 'trellis doctor [dir] [--json]'],
  help: ['Per-command help.', 'trellis help <command> [subcommand]'],
  completion: ['Print a shell completion script generated from the command table.', 'trellis completion <bash|zsh|fish> [--json]']
};

function helpFor(subject = null, sub = null) {
  if (!subject) return usage();
  const key = sub ? `${subject}:${sub}` : subject;
  const entry = HELP[key] ?? HELP[subject];
  if (!entry) return `no help for '${key}'; run trellis --help`;
  const subs = Object.keys(HELP)
    .filter((name) => name.startsWith(`${subject}:`))
    .map((name) => name.split(':')[1]);
  const extra = subs.length
    ? `\n\nSubcommands: ${subs.join(', ')}\n  try: trellis help ${subject} ${subs[0]}`
    : '';
  const details = HELP_DETAILS[key] ?? HELP_DETAILS[subject];
  const options = details ? `\n\nOptions:\n  ${details.join('\n  ')}` : '';
  return `${entry[0]}\n\nUsage:\n  ${entry[1]}${options}${extra}`;
}

const COMPLETION_SHELLS = ['bash', 'zsh', 'fish'];

// Completion is generated from the same HELP/SUBCOMMANDS tables the CLI
// dispatches from, so a new command cannot silently be missing from the script.
function completionSubcommands() {
  return {
    ...SUBCOMMANDS,
    a2a: ['serve'],
    guard: ['commit'],
    scope: ['suggest'],
    profile: ['list']
  };
}

function shellQuote(value, shell) {
  const text = String(value);
  return shell === 'fish'
    ? text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
    : text.replaceAll("'", "'\\''");
}

function completionScript(shell) {
  const commands = Object.keys(HELP).filter((key) => !key.includes(':'));
  const withSubs = Object.entries(completionSubcommands()).filter(([, list]) => list.length > 0);
  const summary = (name) => HELP[name]?.[0] ?? '';

  if (shell === 'bash') {
    return [
      '# bash completion for trellis',
      '# install: source <(trellis completion bash)',
      '_trellis() {',
      '  local cur="${COMP_WORDS[COMP_CWORD]}"',
      '  if [ "$COMP_CWORD" -eq 1 ]; then',
      `    COMPREPLY=( $(compgen -W "${commands.join(' ')}" -- "$cur") )`,
      '    return 0',
      '  fi',
      '  if [[ "$cur" == -* ]]; then',
      '    COMPREPLY=( $(compgen -W "--json --dir --help --session --by --role" -- "$cur") )',
      '    return 0',
      '  fi',
      '  case "${COMP_WORDS[1]}" in',
      ...withSubs.map(([name, list]) => `    ${name}) COMPREPLY=( $(compgen -W "${list.join(' ')}" -- "$cur") ) ;;`),
      '  esac',
      '}',
      'complete -F _trellis trellis',
      ''
    ].join('\n');
  }

  if (shell === 'zsh') {
    return [
      '#compdef trellis',
      '# zsh completion for trellis',
      '# install: source <(trellis completion zsh)   (requires compinit)',
      '_trellis() {',
      '  local -a commands',
      '  commands=(',
      ...commands.map((name) => `    '${name}:${shellQuote(summary(name), 'zsh')}'`),
      '  )',
      '  if (( CURRENT == 2 )); then',
      "    _describe -t commands 'trellis command' commands",
      '    return',
      '  fi',
      '  case $words[2] in',
      ...withSubs.map(([name, list]) => `    ${name}) _values 'subcommand' ${list.join(' ')} ;;`),
      '  esac',
      '}',
      'compdef _trellis trellis',
      ''
    ].join('\n');
  }

  return [
    '# fish completion for trellis',
    '# install: trellis completion fish | source',
    'complete -c trellis -f',
    ...commands.map((name) =>
      `complete -c trellis -n __fish_use_subcommand -a ${name} -d '${shellQuote(summary(name), 'fish')}'`
    ),
    ...withSubs.map(([name, list]) =>
      `complete -c trellis -n '__fish_seen_subcommand_from ${name}' -a '${list.join(' ')}'`
    ),
    "complete -c trellis -l json -d 'JSON envelope'",
    "complete -c trellis -l dir -r -d 'Project directory'",
    "complete -c trellis -l session -r -d 'Agent session id'",
    "complete -c trellis -l by -r -d 'Actor as role:name'",
    "complete -c trellis -l role -r -d 'Role'",
    "complete -c trellis -l help -d 'Help'",
    ''
  ].join('\n');
}

function printInit(data) {
  console.log(`initialised ${data.name} (${data.profile}) in ${data.dir}`);
  console.log(`  management: ${data.managementDir}`);
  console.log(`  created ${data.created.length} files`);
  if (data.minimal) {
    console.log(`  deferred ${data.deferred.length} files (optional artifacts, starter ADR, gate guides, companion skills)`);
    console.log(`  active gates: ${data.gates.join(', ')}`);
  }
  console.log('  next:');
  for (const line of data.next) console.log(`    ${line}`);
}

function gateSymbol(status) {
  if (status === 'passed') return 'PASS';
  if (status === 'waived') return 'WAIVED';
  if (status === 'expired') return 'EXPIRED';
  if (status === 'skipped') return 'SKIP';
  return 'PENDING';
}

function printBrief(data) {
  console.log(`Role:    ${data.role}`);
  console.log(`Project: ${data.project.name} (${data.project.profile})`);
  console.log(`Stage:   ${data.stage}`);
  if (data.gate) console.log(`Gate:    ${gateLabel(data.gate)} (${data.gate.status})`);
  if (data.gate?.approvers?.length) console.log(`Approvers: ${data.gate.approvers.join(', ')}`);
  if (data.guide) console.log(`Guide:   ${data.guide.available ? data.guide.path : data.guide.command} (${data.guide.title})`);
  if (data.task) {
    console.log(`Task:    ${data.task.id} ${data.task.title} (${data.task.status})`);
    console.log(`  milestone: ${data.task.milestone ?? '-'} | source: ${data.task.effectiveSource ?? data.task.source ?? '-'}`);
    console.log(`  scope: ${data.task.scope.join(', ')}`);
  }
  console.log('');
  console.log('Read:');
  for (const item of data.read) console.log(`  ${item}`);
  if (data.write.length > 0) {
    console.log('');
    console.log('Write:');
    for (const item of data.write) console.log(`  ${item}`);
  }
  if (data.mustNot.length > 0) {
    console.log('');
    console.log('Do not:');
    for (const item of data.mustNot) console.log(`  - ${item}`);
  }
  const { pass, warn, fail, unavailable } = data.checks.summary;
  console.log('');
  console.log(`Checks: ${pass} pass, ${warn} warn, ${fail} fail, ${unavailable} unavailable`);
  for (const check of data.checks.blocking.slice(0, 5)) {
    console.log(`  ${check.severity.toUpperCase()} ${check.code}: ${check.message}`);
  }
  console.log('');
  console.log('Next:');
  console.log(`  ${data.commands.check}`);
  if (data.commands.approve) console.log(`  ${data.commands.approve}`);
  if (data.commands.waive) console.log(`  ${data.commands.waive}`);
  if (data.commands.request) console.log(`  ${data.commands.request}`);
  if (data.commands.blocked) console.log(`  ${data.commands.blocked}`);
}

function printContext(data) {
  console.log(`Project: ${data.project.name} (${data.project.profile})`);
  console.log(`Stage:   ${data.stage}`);
  if (data.role) console.log(`Role:    ${data.role}`);
  if (data.gate) {
    const approvers = data.gate.approvers?.length ? ` (approvers: ${data.gate.approvers.join(', ')})` : '';
    const needsUser = data.gate.needsUser ? ' — needs a user decision' : '';
    console.log(`Gate:    ${gateLabel(data.gate)} [${data.gate.status}]${approvers}${needsUser}`);
    if (data.commands.waive) console.log(`  waive: ${data.commands.waive}`);
  }
  if (data.guide) console.log(`Guide:   ${data.guide.available ? data.guide.path : data.guide.command} (${data.guide.title})`);

  console.log(
    `Tasks:   ${data.tasks.totalReady} ready | ${data.tasks.active.length}/${data.tasks.activeTotal} active | ${data.tasks.excluded.length} lease conflict(s)`
  );
  const activeIds = new Set(data.tasks.active.map((task) => task.id));
  for (const task of data.tasks.candidates.slice(0, 5)) {
    console.log(`  next     ${task.id} ${task.title} (${task.role}) [${task.milestone ?? '-'}] ${task.effectiveSource ?? task.source ?? '-'}`);
    for (const record of task.records?.conclusions ?? []) console.log(`             resolved ${record.id}: ${record.resolution}`);
    if (activeIds.has(task.id)) continue;
    for (const record of task.records?.open ?? []) console.log(`             open ${record.id} [${record.kind}] ${record.text}`);
  }
  for (const task of data.tasks.active.slice(0, 5)) {
    console.log(`  active   ${task.id} ${task.title}${task.lease ? ` — ${task.lease.actor}` : ' — no lease'} [${task.milestone ?? '-'}] ${task.effectiveSource ?? task.source ?? '-'}`);
    for (const record of task.records) console.log(`             open ${record.id} [${record.kind}] ${record.text}`);
  }
  for (const item of data.tasks.excluded) console.log(`  blocked  ${item.id} by lease ${item.heldBy.join(', ')}`);

  if (data.records.openTotal > 0) {
    console.log(
      `Records: ${data.records.openTotal} open (${data.records.decisionsTotal} decision(s) need a human) — trellis context --inbox`
    );
    for (const record of data.records.open.slice(0, 5)) console.log(`  ${record.id} [${record.kind}] ${record.text}`);
  }
  console.log(`Leases:  ${data.leases.heldTotal} held | ${data.leases.mine.length} mine`);

  const { pass, warn, fail, unavailable } = data.checks.summary;
  console.log(`Checks:  ${pass} pass, ${warn} warn, ${fail} fail, ${unavailable} unavailable`);
  for (const check of data.checks.blocking.slice(0, 5)) {
    console.log(`  ${check.severity.toUpperCase()} ${check.code}: ${check.message}`);
  }

  console.log('Next:');
  console.log(`  ${data.next.command}`);
  if (data.next.reason) console.log(`  (${data.next.reason})`);
  if (data.intake?.assessment) console.log(renderAssessment(data.intake.assessment));
  else if (data.intake) console.log(`Intake:  ${data.intake.guidance}`);
  console.log('Read:');
  for (const item of data.read) console.log(`  ${item}`);
  if (data.mustNot.length > 0) {
    console.log('Do not:');
    for (const item of data.mustNot) console.log(`  - ${item}`);
  }
}

function printClaim(data) {
  const taskId = data.task.id;
  if (data.dryRun) {
    console.log(`would claim ${taskId} for ${data.lease.domains.join(', ')}`);
    return;
  }
  if (data.takenOver) {
    console.log(
      `claimed ${taskId} by taking over a claim with no lease; lease ${data.lease.id} on ${data.lease.domains.join(', ')}`
    );
    console.log('  (audit: task.taken_over -- the previous claim was never released)');
  } else {
    console.log(`claimed ${taskId}; lease ${data.lease.id} on ${data.lease.domains.join(', ')}`);
  }
  if (data.work) {
    console.log(`  acceptance: ${data.work.acceptance}`);
    console.log(`  verification: ${data.work.verification}`);
    for (const record of data.work.records?.open ?? []) {
      console.log(`  open ${record.id} [${record.kind}] ${record.text}`);
    }
    for (const record of data.work.records?.conclusions ?? []) {
      console.log(`  settled ${record.id}: ${record.resolution ?? record.text}`);
    }
    if (data.work.reports?.count) {
      console.log(`  reports: ${data.work.reports.count} archived (latest ${data.work.reports.latest.id})`);
    }
    console.log(`  finish: ${data.work.finish}`);
  }
}

function printReport(data) {
  console.log(`Trellis report — ${data.project.name} (${data.project.profile})`);
  console.log(`Stage:  ${data.stage}`);
  console.log(`Gates:  ${data.progress.gates.passed}/${data.progress.gates.total} passed`);
  console.log(`Tasks:  ${data.progress.tasks.done}/${data.progress.tasks.total} done`);
  if (data.milestones.length > 0) {
    console.log('');
    console.log('Milestones:');
    for (const milestone of data.milestones) {
      console.log(
        `  ${milestone.title.padEnd(28)} ${milestone.computed.padEnd(12)} declared:${String(milestone.declared).padEnd(8)} ${milestone.tasks.done}/${milestone.tasks.total} tasks`
      );
    }
  }
  console.log('');
  if (data.gaps.length === 0) {
    console.log('Gaps: none');
  } else {
    console.log(`Gaps (${data.gaps.length})`);
    for (const gap of data.gaps) {
      console.log(`  ${gap.severity.toUpperCase().padEnd(6)} ${gap.code}  ${gap.message}`);
      if (gap.action) console.log(`         → ${gap.action}`);
    }
  }
  if (data.next.command) {
    console.log('');
    console.log(`Next: ${data.next.command}`);
  }
}

function printCompact(data) {
  const dryRun = Boolean(data.evidence?.dryRun ?? data.board?.dryRun ?? data.audit?.dryRun);
  const suffix = dryRun ? ' (dry run)' : '';
  if (data.evidence) {
    const { before, after } = data.evidence;
    console.log(`evidence: ${before.lines} events / ${before.bytes} B -> ${after.lines} records / ${after.bytes} B${suffix}`);
    if (data.evidence.archived > 0) {
      console.log(`archived: ${data.evidence.archived} retracted record(s) -> ${data.evidence.archive}${suffix}`);
    }
  } else {
    console.log('evidence: skipped (--board-only)');
  }
  if (data.audit) {
    console.log(`audit: rotated ${data.audit.from} (${data.audit.bytes} B) -> ${data.audit.to}${suffix}`);
  }
  if (data.board) {
    console.log(`board: compacted ${data.board.compacted} done row(s) (${data.board.bytesBefore} B -> ${data.board.bytesAfter} B)${suffix}; archive ${data.board.archiveDir}`);
  }
}

function printStatus(data) {
  console.log(`Project: ${data.project.name} (${data.project.profile})`);
  console.log(`Stage:   ${data.stage}`);
  console.log('Gates:');
  for (const gate of Object.values(data.gates)) {
    const who = gate.approvedBy ? ` ${gate.approvedBy}` : '';
    const stale = gate.stale ? ' [STALE]' : '';
    const proof = gate.provenance?.commit ? ` @${gate.provenance.commit.slice(0, 7)}` : '';
    console.log(`  ${gate.id} ${gate.title.padEnd(14)} ${gateSymbol(gate.status)}${who}${proof}${stale}`);
  }
  console.log(`Tasks:   ${data.tasks.total} total | todo ${data.tasks.todo} | in_progress ${data.tasks.in_progress} | done ${data.tasks.done} | records ${data.health?.records?.open ?? 0} open`);
  if (data.attention.length > 0) {
    console.log('Attention:');
    for (const item of data.attention.slice(0, 12)) console.log(`  - [${item.code}] ${item.message}`);
    if (data.attention.length > 12) console.log(`  ... ${data.attention.length - 12} more`);
  }
  console.log('Next:');
  if (data.next.kind === 'gate') {
    console.log(data.next.gate.blocked ? `  ${data.next.reason}` : `  approve ${gateLabel(data.next.gate)}`);
    if (data.next.gate.approvers?.length) console.log(`  approvers: ${data.next.gate.approvers.join(', ')}`);
    console.log(`  ${data.next.command}`);
    if (data.next.waiveCommand) console.log(`  ${data.next.waiveCommand}`);
  } else if (data.next.kind === 'tasks') {
    console.log(`  ${data.next.tasksTotal} task(s) ready; run ${data.next.command} for the candidate set`);
  } else {
    console.log('  waiting: no gate or task is actionable');
  }
}

function printChecks(data) {
  const mark = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', unavailable: 'UNAVAIL' };
  for (const check of data.checks) {
    const where = check.artifact ? `${check.artifact}: ` : check.task ? `${check.task}: ` : '';
    console.log(`${mark[check.severity] ?? check.severity} ${where}${check.message}`);
  }
  const summary = data.summary;
  console.log(`summary: ${summary.pass} pass, ${summary.warn} warn, ${summary.fail} fail, ${summary.unavailable} unavailable`);
}

function printNext(data) {
  if (data.kind === 'gate') {
    console.log(`next gate: ${gateLabel(data.gate)}`);
    if (data.gate.approvers?.length) console.log(`approvers: ${data.gate.approvers.join(', ')}`);
    console.log(data.command);
    if (data.waiveCommand) console.log(data.waiveCommand);
    if (data.candidate) {
      console.log(`candidate: ${data.candidate.id} ${data.candidate.title} (${data.candidate.priority}) — blocked by ${data.candidate.blockedBy}`);
    }
    if (data.checks.length > 0) printChecks({ checks: data.checks, summary: summarize(data.checks) });
  } else if (data.kind === 'tasks') {
    console.log('next tasks:');
    for (const task of data.tasks) {
      console.log(`  ${task.id} ${task.title} (${task.role})`);
      if ('effectiveSource' in task) {
        console.log(`      milestone: ${task.milestone ?? '-'} | source: ${task.effectiveSource ?? '-'}`);
      }
      for (const record of task.records?.open ?? []) {
        console.log(`      open ${record.id} [${record.kind}] ${record.text}`);
      }
      for (const record of task.records?.conclusions ?? []) {
        console.log(`      settled ${record.id}: ${record.resolution ?? record.text}`);
      }
    }
  } else {
    console.log('waiting: no gate or task is actionable');
    for (const item of data.attention ?? []) console.log(`  - [${item.code}] ${item.message}`);
  }
}

function printTaskShow(data) {
  const task = data.task;
  console.log(`${task.id}  ${task.status}  ${task.role}  ${task.title}`);
  console.log(`      scope: ${task.scope.join(', ')} | depends: ${task.dependsOn.join(', ') || '-'} | parent: ${task.parent ?? '-'} | milestone: ${task.milestone ?? '-'} | source: ${task.source ?? '-'}`);
  if (data.effectiveSource && data.effectiveSource !== task.source) {
    console.log(`      effective source: ${data.effectiveSource}`);
  }
  console.log(`      acceptance: ${task.acceptance}`);
  if (data.acceptanceCriteria?.explicit) {
    for (const criterion of data.acceptanceCriteria.items) {
      const mark = criterion.covered ? '✓' : '✗';
      const who = criterion.evidence.length ? ` → ${criterion.evidence.join(', ')}` : '';
      console.log(`        ${mark} ${criterion.id} ${criterion.text}${who}`);
    }
  }
  console.log(`      verification: ${task.verification}`);
  if (task.note) console.log(`      note: ${task.note}`);
  if (data.parent) console.log(`      parent task: ${data.parent.id} (${data.parent.status}) ${data.parent.title}`);
  if (data.children.length > 0) {
    console.log(`      children: ${data.children.map((child) => `${child.id}:${child.status}`).join(', ')}`);
  }
  if (data.read) {
    console.log('      read:');
    for (const file of data.read) console.log(`        - ${file}`);
  }
  if (data.evidence) {
    console.log(`      evidence: ${data.evidence.active} active, ${data.evidence.failing.length} failing`);
  }
  if (data.leases?.length) {
    console.log(`      leases: ${data.leases.map((lease) => `${lease.actor} [${lease.domains.join(', ')}]`).join('; ')}`);
  }
  if (data.records?.length) {
    // The skill tells agents to run `task show --context` to read a task's
    // conclusions. Printing nothing here made that instruction a lie: the
    // records existed only in --json, which is not what the skill said.
    console.log('      records:');
    for (const record of data.records) {
      const mark = record.status === 'resolved' ? 'resolved' : 'open';
      const compact = !data.read && record.kind === 'decision' && record.text.includes('\n');
      const text = compact
        ? `${clampText(record.text.split(/\r?\n/, 1)[0])} (trellis record show ${record.id})`
        : record.text;
      console.log(`        - ${record.id} [${record.kind}/${mark}] ${text}`);
      if (record.resolution) console.log(`          → ${record.resolution}`);
    }
  }
  if (data.reports?.count) {
    console.log(`      reports: ${data.reports.count} archived (latest ${data.reports.latest.id})`);
  }
  if (data.claimCommand) console.log(`      claim: ${data.claimCommand}`);
  if (data.gate?.approvers?.length) console.log(`      gate: ${gateLabel(data.gate)} approvers: ${data.gate.approvers.join(', ')}`);
  if (data.gate?.waiveCommand) console.log(`      waive: ${data.gate.waiveCommand}`);
}

function printTaskList(tasks, { total = tasks.length, truncated = false } = {}) {
  if (tasks.length === 0) {
    console.log('no tasks');
    return;
  }
  for (const task of tasks) {
    console.log(`${task.id}  ${String(task.status ?? '').padEnd(12)} ${String(task.role ?? '').padEnd(10)} ${task.title ?? ''}`);
    // A card has no prose fields; `--full` and `task show` do. Printing must
    // follow the payload, not assume the full shape.
    if (Array.isArray(task.scope)) {
      console.log(
        `      scope: ${task.scope.join(', ')} | depends: ${(task.dependsOn ?? []).join(', ') || '-'} | source: ${task.source ?? '-'}`
      );
    }
    if (task.parent) console.log(`      parent: ${task.parent}`);
    if (task.children?.length) console.log(`      children: ${task.children.join(', ')} (open ${task.openChildren})`);
    if (task.acceptance) console.log(`      acceptance: ${task.acceptance}`);
    if (task.verification) console.log(`      verification: ${task.verification}`);
  }
  if (truncated) console.log(`(${tasks.length} of ${total}; --limit 0 for all, --full for detail)`);
}

function printEvidence(items) {
  if (items.length === 0) {
    console.log('no evidence');
    return;
  }
  for (const item of items) {
    const mark = item.retracted ? ' [retracted]' : '';
    console.log(`${item.id}  ${item.taskId}  ${item.kind.padEnd(10)} ${item.verdict.padEnd(12)} ${item.uri}${mark}`);
    if (item.sha256) console.log(`      sha256: ${item.sha256}`);
    if (item.note) console.log(`      note: ${item.note}`);
    if (item.retracted) console.log(`      retracted by ${item.retracted.by}: ${item.retracted.reason}`);
  }
}

async function gitStagedPaths(dir) {
  try {
    const { stdout } = await execFileAsync('git', ['diff', '--cached', '--name-only', '-z'], {
      cwd: dir,
      maxBuffer: 16 * 1024 * 1024
    });
    return stdout.split('\0').filter(Boolean);
  } catch (error) {
    throw new UnavailableError(`cannot read staged paths with git: ${error.message}`, { dir });
  }
}

async function dispatch(args) {
  const { command, subcommand, options } = args;

  if (options.version || command === 'version') {
    return { data: { version: PROTOCOL_VERSION }, exitCode: 0, print: () => console.log(PROTOCOL_VERSION) };
  }
  if (command === 'help') {
    const text = helpFor(args.positionals[0] ?? null, args.positionals[1] ?? null);
    const known = !args.positionals[0] || Boolean(HELP[args.positionals[0]] ?? HELP[`${args.positionals[0]}:${args.positionals[1]}`]);
    return {
      data: { usage: text },
      exitCode: known ? 0 : 2,
      print: () => console.log(text)
    };
  }
  if (options.help) {
    const text = command ? helpFor(command, subcommand) : usage();
    return { data: { usage: text }, exitCode: 0, print: () => console.log(text) };
  }
  if (!command) {
    return { data: { usage: usage() }, exitCode: 0, print: () => console.log(usage()) };
  }

  if (command === 'completion') {
    const shell = args.positionals[0];
    if (!shell) throw new UsageError(`completion needs a shell (${COMPLETION_SHELLS.join(', ')})`);
    if (!COMPLETION_SHELLS.includes(shell)) {
      throw new UsageError(`unknown shell '${shell}' (choose: ${COMPLETION_SHELLS.join(', ')})`);
    }
    const script = completionScript(shell);
    return { data: { shell, script }, exitCode: 0, print: () => process.stdout.write(script) };
  }

  if (command === 'skill') {
    if (subcommand === 'sync') {
      const data = await syncSkill(dirOf(args), { force: Boolean(options.force), agentsMd: options['agents-md'] ? true : 'auto' });
      return {
        data,
        exitCode: 0,
        print: () => console.log(data.changed ? `synced ${data.path}` : `${data.path} already current`)
      };
    }
    throw new UsageError(`unknown skill subcommand '${subcommand}' (${subcommandsOf('skill')})`);
  }

  if (command === 'init') {
    const dir = path.resolve(args.positionals[0] || options.dir || defaultDir(args));
    const data = await initProject({
      dir, name: options.name, profile: options.profile || 'generic',
      emptyTasks: Boolean(options['empty-tasks']),
      minimal: Boolean(options.minimal),
      agentsMd: options['agents-md'] ? true : 'auto',
      taskIdMode: options['task-id-mode'] || 'seq'
    });
    return { data, exitCode: 0, print: () => printInit(data) };
  }

  if (command === 'status') {
    const data = await projectStatus(dirOf(args));
    return { data, exitCode: 0, print: () => (options.panel ? console.log(renderStatusPanel(data)) : printStatus(data)) };
  }

  if (command === 'check') {
    const data = await runChecks(dirOf(args), options.stage || null);
    return { data, exitCode: data.exitCode, print: () => printChecks(data) };
  }

  if (command === 'next') {
    const limit = options.limit === undefined ? null : Number.parseInt(options.limit, 10);
    if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
      throw new UsageError('--limit must be a positive integer');
    }
    let batch = null;
    if (options.batch !== undefined) {
      batch = Number.parseInt(options.batch, 10);
      if (!Number.isInteger(batch) || batch < 1) throw new UsageError('--batch must be a positive integer');
    }
    const strategy = options.strategy ?? 'priority';
    if (!['priority', 'unblock', 'oldest'].includes(strategy)) {
      throw new UsageError('--strategy must be priority, unblock or oldest');
    }
    // `--role` accepts the actor form agents already type (`executor:name`);
    // only the role half selects tasks. `--context` was parsed and never
    // forwarded, so the documented read set was always undefined.
    const role = options.role ? String(options.role).split(':')[0] : null;
    const data = await nextAction(dirOf(args), role, {
      limit, batch, strategy, context: Boolean(options.context)
    });
    return { data, exitCode: 0, print: () => printNext(data) };
  }

  if (command === 'board') {
    if (subcommand === 'stats') {
      const data = await boardStats(dirOf(args));
      return { data, exitCode: 0, print: () => {
        console.log(`${data.path}: ${data.bytes} B, ${data.rows} rows, largest row ${data.maxRow.bytes} B (line ${data.maxRow.line})`);
        for (const column of data.columns.slice(0, 6)) console.log(`  ${column.name.padEnd(16)} ${column.bytes} B  ${column.percent}%`);
        for (const warning of data.warnings) console.log(`  ${warning.level}: ${warning.code} (${warning.bytes} B)`);
      } };
    }
    if (subcommand === 'strip') {
      const data = await stripBoardColumn(dirOf(args), options.column, { dryRun: Boolean(options['dry-run']) });
      return { data, exitCode: 0, meta: { expert: EXPERT_BOARD_STRIP }, print: () => {
        console.log(`${data.dryRun ? 'would remove' : 'removed'} column '${data.column}' from ${data.rows} rows`);
        console.log(`  ${data.bytesBefore} B -> ${data.bytesAfter} B (saved ${data.bytesSaved} B)`);
      } };
    }
    throw new UsageError(`unknown board subcommand '${subcommand}' (${subcommandsOf('board')})`);
  }

  if (command === 'search') {
    const query = args.positionals.join(' ').trim();
    if (!query) throw new UsageError('search needs a query');
    const limit = options.limit === undefined ? 10 : Number.parseInt(options.limit, 10);
    if (!Number.isInteger(limit) || limit < 1) throw new UsageError('--limit must be a positive integer');
    // `dirOf` takes positionals[0] as the root, but search uses every
    // positional as the query — so `trellis search tenant` used to scan a
    // directory named "tenant". Search takes its root from --dir, TRELLIS_DIR
    // or cwd only.
    const root = options.dir ? path.resolve(options.dir) : defaultDir(args);
    const data = await searchProject(root, query, { limit });
    return { data, exitCode: 0, print: () => {
      if (data.length === 0) {
        console.log('no matches; try a shorter phrase or a different term');
        return;
      }
      for (const hit of data) console.log(`${hit.id} [${hit.type}] ${hit.title}${hit.resolution ? ` → ${hit.resolution}` : ''}`);
    } };
  }

  if (command === 'guide') {
    const topic = args.positionals[0] ?? null;
    if (!topic) {
      const data = { guides: listGuides() };
      return {
        data,
        exitCode: 0,
        print: () => {
          for (const guide of data.guides) {
            console.log(`${guide.gate}  ${guide.id.padEnd(16)} ${guide.title}  (${guide.command})`);
          }
        }
      };
    }
    const data = await readGuide(topic);
    return { data, exitCode: 0, print: () => console.log(data.text) };
  }

  if (command === 'brief') {
    const data = await agentBrief(dirOf(args), { role: options.role || null });
    return { data, exitCode: 0, print: () => printBrief(data) };
  }

  const extending = command === 'proposal' && subcommand === 'extend';
  const revising = command === 'proposal' && subcommand === 'revise';
  if (command === 'proposal') {
    if (!SUBCOMMANDS.proposal.includes(subcommand)) throw new UsageError(`proposal needs ${subcommandsOf('proposal')}`);
    if (subcommand === 'impact') {
      if (args.positionals.length !== 1) throw new UsageError('proposal impact needs one ID');
      const data = await proposalImpact(dirOf(args), args.positionals[0], options);
      return { data, exitCode: 0, print: () => console.log(renderProposalImpact(data)) };
    }
    if (subcommand === 'status') {
      if (args.positionals.length !== 1) throw new UsageError('proposal status needs one ID');
      const data = await proposalStatus(dirOf(args), args.positionals[0]);
      return { data, exitCode: 0, print: () => console.log(renderProposalStatus(data)) };
    }
    const count = subcommand === 'diff' ? 2 : 1;
    if (args.positionals.length !== count || args.positionals.some((id) => !/^R-\d+$/.test(id))) {
      throw new UsageError(`proposal ${subcommand} needs ${count} decision ID(s)`);
    }
    if (!revising && !extending) {
      const data = await showProposal(dirOf(args), ...args.positionals);
      return { data, exitCode: 0, print: () => console.log(renderStoredProposal(data)) };
    }
  }

  if (command === 'context' || revising || extending) {
    // One read-only answer to "where am I and what may I do next", built from
    // the same state `status`, `next`, `brief` and `task show` read.
    if (options.limit !== undefined && !/^\d+$/.test(options.limit)) {
      throw new UsageError('--limit must be zero or a positive integer');
    }
    let draftTasks;
    if (options.exit !== undefined && !/^\d+$/.test(options.exit)) {
      throw new UsageError('--exit needs a positive integer');
    }
    if (options['draft-tasks'] !== undefined) {
      try {
        draftTasks = JSON.parse(options['draft-tasks']);
      } catch {
        throw new UsageError('--draft-tasks needs a JSON array of proposed tasks');
      }
    }
    let edits;
    if (options.edits !== undefined) {
      try {
        edits = JSON.parse(options.edits);
      } catch {
        throw new UsageError('--edits needs a JSON object keyed by draft or task IDs');
      }
    }
    const data = await projectContext(dirOf(args), {
      extend: extending ? args.positionals[0] : undefined,
      fromDecision: revising ? args.positionals[0] : undefined,
      fromProposal: options['from-proposal'] === undefined ? undefined : await readImport(options['from-proposal'], 'proposal'),
      decision: options.decision,
      edits,
      reconcile: options.reconcile,
      role: options.role || null,
      inbox: options.inbox,
      approval: options.approval,
      requirement: options.requirement,
      proposal: options.proposal,
      exit: options.exit === undefined ? undefined : Number(options.exit),
      acceptance: options.acceptance,
      verification: options.verification,
      draftTasks,
      scope: options.scope,
      milestone: options.milestone,
      limit: options.limit === undefined ? undefined : Number(options.limit)
    });
    if ('approval' in data) {
      return { data, exitCode: 0, print: () => console.log(renderApproval(data)) };
    }
    if (data.inbox) {
      return { data, exitCode: 0, print: () => console.log(renderInbox(data)) };
    }
    if (data.intake.proposal) {
      return { data, exitCode: 0, print: () => console.log(data.intake.proposal.text) };
    }
    const usePanel = preferPanel({
      panel: Boolean(options.panel),
      json: Boolean(args.options.json),
      isTTY: Boolean(process.stdout.isTTY)
    });
    return {
      data,
      exitCode: 0,
      print: () => (usePanel ? console.log(renderContextPanel(data)) : printContext(data))
    };
  }

  if (command === 'report') {
    const data = await projectReport(dirOf(args));
    return { data, exitCode: 0, print: () => printReport(data) };
  }

  if (command === 'gate') {
    const gateId = args.positionals[0];
    if (!gateId) throw new UsageError('gate needs a gate id (G0..G7)');
    const dir = path.resolve(options.dir || args.positionals[1] || defaultDir(args));
    if (!options.approve && !options.waive) throw new UsageError('gate needs --approve or --waive');
    if (!options.by) throw new UsageError('gate needs --by <role>:<name>');
    if (options.permanent && !options.waive) throw new UsageError('--permanent is only valid with --waive');
    let data;
    if (options.waive) {
      if (!options.reason) throw new UsageError('gate --waive needs --reason "<why>"');
      data = await waiveGate(dir, gateId, {
        by: options.by, reason: options.reason, taskId: options.task || null,
        until: options.until || null, check: options.check || null,
        permanent: Boolean(options.permanent)
      });
    } else {
      data = await approveGate(dir, gateId, { by: options.by, note: options.note || null, taskId: options.task || null });
    }
    return {
      data,
      exitCode: 0,
      print: () => {
        const proof = data.provenance?.commit ? ` @${data.provenance.commit.slice(0, 7)}` : '';
        console.log(`${data.gate}${data.taskId ? ` ${data.taskId}` : ''}: ${data.status} by ${data.approvedBy}${proof}`);
      }
    };
  }

  if (command === 'doc') {
    if (subcommand === 'list') {
      const data = await listDocs(dirOf(args));
      return {
        data,
        exitCode: 0,
        print: () => {
          for (const item of data.items) {
            const state = !item.exists
              ? 'missing'
              : item.gates?.length
                ? item.gates.map((gate) => `${gate.id}:${gate.status}${gate.stale ? ' (stale)' : ''}`).join(' ')
                : 'present';
            console.log(`${item.id.padEnd(14)} ${state.padEnd(16)} ${item.path}`);
          }
        }
      };
    }
    if (subcommand === 'show') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('doc show needs a document id');
      const data = await showDoc(dirOf(args, 1), id);
      return { data, exitCode: 0, print: () => console.log(data.text ?? `${data.path} is missing`) };
    }
    if (subcommand === 'check') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('doc check needs a document id');
      const checks = await checkDoc(dirOf(args, 1), id);
      const summary = summarize(checks);
      const failed = checks.some((check) => check.severity === 'fail' || check.severity === 'unavailable');
      return {
        data: { checks, summary },
        exitCode: failed ? 3 : 0,
        print: () => printChecks({ checks, summary })
      };
    }
    if (subcommand === 'scaffold') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('doc scaffold needs a document id');
      const data = await scaffoldDoc(dirOf(args, 1), id, { by: options.by });
      return { data, exitCode: 0, print: () => console.log(`created ${data.path}`) };
    }
    throw new UsageError(`unknown doc subcommand '${subcommand}' (${subcommandsOf('doc')})`);
  }

  if (command === 'plan') {
    if (subcommand === 'coverage') {
      const data = await planCoverage(dirOf(args));
      // --strict is the G3 preflight: fail exactly where G3 blocks. Planned
      // milestones with uncovered exits stay advisory, as they are at the gate.
      const activeGaps = data.milestones.filter((report) => report.declared === 'active' && report.uncovered.length > 0);
      const failed = activeGaps.length > 0 ||
        data.totals.projectAcceptanceUncovered > 0 || data.totals.invalidProjectRefs > 0 ||
        data.totals.duplicateProjectAcceptanceIds > 0 || data.totals.invalidResearchRefs > 0 ||
        data.totals.duplicateResearchIds > 0 || data.totals.invalidAdrRefs > 0;
      return {
        data,
        exitCode: options.strict && failed ? 3 : 0,
        print: () => {
          const plannedGaps = data.milestones.filter((report) => report.declared !== 'active' && report.uncovered.length > 0);
          if (options.strict && plannedGaps.length > 0) {
            console.log(`note: ${plannedGaps.map((report) => report.id).join(', ')} not active; uncovered exits there are advisory for G3`);
          }
          if (data.projectAcceptance.criteria.length > 0) {
            console.log(`PROJECT acceptance ${data.totals.projectAcceptanceCovered}/${data.totals.projectAcceptance} criteria linked`);
            for (const criterion of data.projectAcceptance.criteria) {
              const mark = criterion.covered ? '✓' : '✗';
              const tasks = criterion.tasks.length > 0 ? ` → ${criterion.tasks.join(', ')}` : '';
              console.log(`  ${mark} ${criterion.id} ${criterion.text}${tasks}`);
            }
          }
          if (data.projectAcceptance.untracked.length > 0) {
            console.log(`PROJECT acceptance items without AC-N ids: ${data.projectAcceptance.untracked.length}`);
          }
          for (const invalid of data.projectAcceptance.invalidRefs) {
            console.log(`  ✗ ${invalid.task} ${invalid.source} does not name a PROJECT acceptance id`);
          }
          for (const invalid of data.research.invalidRefs) {
            console.log(`  ✗ ${invalid.task} ${invalid.source} does not name a RESEARCH question or finding`);
          }
          for (const invalid of data.adrs.invalidRefs) {
            console.log(`  ✗ ${invalid.task} ${invalid.source} does not name an ADR`);
          }
          if (data.research.duplicates.length > 0) {
            console.log(`duplicate RESEARCH ids: ${data.research.duplicates.join(', ')}`);
          }
          if (data.projectAcceptance.duplicates.length > 0) {
            console.log(`duplicate PROJECT acceptance ids: ${data.projectAcceptance.duplicates.join(', ')}`);
          }
          for (const report of data.milestones) {
            console.log(`${report.id}  ${report.covered ?? report.criteria.filter((criterion) => criterion.covered).length}/${report.criteria.length} criteria covered`);
            for (const criterion of report.criteria) {
              const mark = criterion.covered ? '✓' : '✗';
              const who = criterion.tasks.length > 0 ? ` → ${criterion.tasks.join(', ')}` : '';
              console.log(`  ${mark} exit-${criterion.index} ${criterion.text}${who}`);
            }
            if (report.orphans.length > 0) console.log(`  orphans: ${report.orphans.join(', ')}`);
          }
          if (data.totals.orphanTasks > 0) console.log(`tasks without Source: ${data.totals.orphanTasks}`);
        }
      };
    }
    if (subcommand === 'trace') {
      const data = await planTrace(dirOf(args));
      const { breaks } = data.summary;
      const failed = breaks.fail > 0 || breaks.warn > 0;
      return {
        data,
        exitCode: options.strict && failed ? 3 : 0,
        print: () => {
          const { acceptance, research, adrs, roadmap, tasks } = data.summary;
          console.log(`PROJECT acceptance ${acceptance.linked}/${acceptance.total} linked, ${acceptance.inPlan} reaching a ROADMAP exit${acceptance.untracked ? `, ${acceptance.untracked} untracked` : ''}`);
          console.log(`RESEARCH         ${research.cited}/${research.total} cited by tasks`);
          console.log(`ADR              ${adrs.cited}/${adrs.total} cited by tasks`);
          console.log(`ROADMAP          ${roadmap.withProject}/${roadmap.exits} exit(s) with a PROJECT link (${roadmap.milestones} milestone(s))`);
          console.log(`TASKS            ${tasks.withSource}/${tasks.total} with Source`);
          console.log(`breaks           ${breaks.fail} fail, ${breaks.warn} warn, ${breaks.info} info`);
          for (const item of data.breaks) {
            console.log(`  [${item.code}] ${item.message}`);
          }
          if (data.breaksTruncated) console.log(`  ... ${data.breaksTotal - data.breaks.length} more`);
        }
      };
    }
    throw new UsageError(`unknown plan subcommand '${subcommand}' (${subcommandsOf('plan')})`);
  }

  if (command === 'record') {
    if (subcommand === 'list') {
      const records = await listRecords(dirOf(args), {
        openOnly: Boolean(options.open),
        kind: options.kind || null,
        fromTask: options.from || null,
        status: options.status || null,
        severity: options.severity || null,
        related: options.related || null
      });
      // Same contract as `task list`: a bounded page that says it is a page.
      const limit = parseLimit(options.limit);
      const page = paginate(records, { limit });
      const data = options.full ? page.items : page.items.map(recordCard);
      return {
        data,
        meta: { total: page.total, truncated: page.truncated },
        exitCode: 0,
        print: () => {
          for (const record of data) console.log(`${record.id} [${record.kind}/${record.status}] ${record.text}${record.fromTask ? ` (${record.fromTask})` : ''}`);
          if (page.truncated) console.log(`(${data.length} of ${page.total}; --limit 0 for all)`);
        }
      };
    }
    if (subcommand === 'show') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('record show needs a record id');
      const data = await getRecord(dirOf(args), id);
      return { data, exitCode: 0, print: () => {
        console.log(`${data.id} [${data.kind}/${data.status}] ${data.text}`);
        console.log(`  from: ${data.fromTask ?? '-'} | severity: ${data.severity} | by: ${data.by}`);
        if (data.resolution) console.log(`  resolution: ${data.resolution} (${data.resolvedBy})`);
        if (data.followUp) console.log(`  follow-up: ${data.followUp}`);
        if (data.kind === 'decision' && data.status === 'open') {
          console.log(`  Human decision with follow-up: ${decisionCommand(data.id, 'required')}`);
          console.log(`  Close without follow-up: ${decisionCommand(data.id, 'none')}`);
        }
      } };
    }
    if (subcommand === 'add') {
      const proposal = options['from-proposal'] !== undefined
        ? await proposalInput(options, ['severity', 'owner']) : undefined;
      const data = await addRecord(dirOf(args), {
        proposal, kind: options.kind, text: options.text, fromTask: options.from || null,
        severity: options.severity || 'medium', owner: options.owner || null, by: options.by,
        global: Boolean(options.global)
      });
      return { data, exitCode: 0, print: () => console.log(`added ${data.id}: ${data.text}`) };
    }
    if (subcommand === 'resolve' || subcommand === 'answer') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('record resolve needs an id');
      const data = await resolveRecord(dirOf(args), id, { resolution: options.resolution || options.decision, by: options.by, followUp: options['follow-up'] || null });
      return { data, exitCode: 0, print: () => console.log(`resolved ${data.id}: ${data.resolution}`) };
    }
    throw new UsageError(`unknown record subcommand '${subcommand}' (${subcommandsOf('record')})`);
  }

  if (command === 'milestone') {
    if (subcommand === 'list') {
      const data = { items: await listMilestones(dirOf(args)) };
      return {
        data,
        exitCode: 0,
        print: () => {
          for (const item of data.items) {
            console.log(`${item.id.padEnd(4)} computed:${item.computed.padEnd(12)} declared:${item.declared.padEnd(8)} ${item.tasks.done}/${item.tasks.total}`);
          }
        }
      };
    }
    if (subcommand === 'status') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('milestone status needs a milestone id');
      const data = await getMilestone(dirOf(args, 1), id);
      return { data, exitCode: 0, print: () => console.log(`${data.id}: computed ${data.computed}, declared ${data.declared}`) };
    }
    if (subcommand === 'close' || subcommand === 'reopen') {
      const id = args.positionals[0];
      if (!id) throw new UsageError(`milestone ${subcommand} needs a milestone id`);
      if (!options.by) throw new UsageError(`milestone ${subcommand} needs --by <role>:<name>`);
      const data = subcommand === 'close'
        ? await closeMilestone(dirOf(args, 1), id, { by: options.by, note: options.note ?? null })
        : await reopenMilestone(dirOf(args, 1), id, { by: options.by, note: options.note ?? null });
      return {
        data,
        exitCode: 0,
        print: () => {
          console.log(`${id}: declared ${data.milestone.declared}`);
          for (const warning of data.warnings ?? []) console.log(`  warning ${warning.code}: ${warning.message}`);
        }
      };
    }
    throw new UsageError(`unknown milestone subcommand '${subcommand}' (${subcommandsOf('milestone')})`);
  }

  if (command === 'adr') {
    if (subcommand === 'new') {
      const data = await createAdr(dirOf(args), {
        title: options.title,
        status: options.status || 'proposed',
        by: options.by
      });
      return { data, exitCode: 0, print: () => console.log(`created ${data.path}: ${data.title} (${data.status})`) };
    }
    if (subcommand === 'list') {
      const data = await listAdrs(dirOf(args));
      return {
        data,
        exitCode: 0,
        print: () => {
          for (const item of data.items) console.log(`${item.file.padEnd(48)} ${item.status}`);
        }
      };
    }
    if (subcommand === 'status') {
      const target = args.positionals[0];
      if (!target) throw new UsageError('adr status needs a number or file');
      const data = await listAdrs(dirOf(args, 1));
      const item = data.items.find((entry) => entry.file.startsWith(`${target}-`) || entry.file === target);
      if (!item) throw new RefusedError('ADR_UNKNOWN', `no ADR '${target}'`, { adr: target });
      return { data: item, exitCode: 0, print: () => console.log(`${item.file}: ${item.status}`) };
    }
    const fixed = { accept: 'accepted', reject: 'rejected', supersede: 'superseded' }[subcommand];
    if (subcommand === 'accept' || subcommand === 'reject' || subcommand === 'supersede' || subcommand === 'set-status') {
      const target = args.positionals[0];
      if (!target) throw new UsageError(`adr ${subcommand} needs a number or file`);
      const status = fixed ?? args.positionals[1];
      if (!status) throw new UsageError('adr set-status needs a status');
      if (!options.by) throw new UsageError(`adr ${subcommand} needs --by <role>:<name>`);
      const data = await setAdrStatus(dirOf(args, subcommand === 'set-status' ? 2 : 1), target, status, { by: options.by, note: options.note ?? null });
      return { data, exitCode: 0, print: () => console.log(`${data.file}: ${data.status}`) };
    }
    throw new UsageError(`unknown adr subcommand '${subcommand}' (${subcommandsOf('adr')})`);
  }

  if (command === 'change') {
    const dir = dirOf(args);
    if (subcommand === 'list') {
      const changes = await listChanges(dir, { status: options.status || null });
      return {
        data: changes,
        exitCode: 0,
        print: () => {
          if (changes.length === 0) console.log('no changes');
          for (const change of changes) console.log(`${change.id} [${change.status}] ${change.title}`);
        }
      };
    }
    if (subcommand === 'show') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('change show needs a change id');
      const change = await getChange(dir, id);
      if (!change) throw new RefusedError('CHANGE_UNKNOWN', `change ${id} does not exist`, { change: id });
      const { tasks = [] } = await parseTasks(dir);
      const linked = tasks.filter((task) => String(task.source ?? '').split(',').includes(`CHANGE#${id}`)).map((task) => task.id);
      return {
        data: { ...change, tasks: linked },
        exitCode: 0,
        print: () => {
          console.log(`${change.id} [${change.status}] ${change.title}`);
          console.log(`  scope: ${change.scope} | by: ${change.createdBy}`);
          console.log(`  acceptance: ${change.acceptance}`);
          console.log(`  tasks: ${linked.join(', ') || '-'}`);
        }
      };
    }
    if (subcommand === 'add') {
      const data = await addChange(dir, {
        title: options.title,
        scope: options.scope,
        acceptance: options.acceptance,
        spec: options.spec ?? null,
        by: options.by
      });
      return { data, exitCode: 0, print: () => console.log(`opened ${data.id}: ${data.title}`) };
    }
    if (subcommand === 'archive') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('change archive needs a change id');
      const data = await archiveChange(dir, id, { by: options.by, note: options.note ?? null });
      return { data, exitCode: 0, print: () => console.log(`archived ${data.id}`) };
    }
    throw new UsageError(`unknown change subcommand '${subcommand}' (${subcommandsOf('change')})`);
  }

  if (command === 'task') {
    const dir = path.resolve(options.dir || (subcommand === 'list' ? args.positionals[0] : args.positionals[1]) || defaultDir(args));
    if (subcommand === 'add') {
      if (options['from-proposal'] !== undefined || options['from-decision'] !== undefined) {
        const input = await proposalInput(options, ['decision', 'change']);
        const data = await registerProposal(dir, input, {
          decision: options.decision, fromDecision: options['from-decision'], change: options.change, by: options.by
        });
        return { data, exitCode: 0, print: () => {
          console.log(`${data.changeCreated ? 'opened' : 'linked'} ${data.change.id}: ${data.change.title}`);
          for (const task of data.updated ?? []) console.log(`updated ${task.id}`);
          for (const [key, id] of Object.entries(data.ids)) console.log(`${key} -> ${id}`);
          console.log(`Next: ${data.nextCommand}`);
        } };
      }
      if (options.decision !== undefined) throw new UsageError('task add --decision needs --from-proposal');
      if (options.from) {
        if (!options.by) throw new UsageError('task add --from needs --by <role>:<name>');
        const items = await readImport(options.from, 'task');
        const data = await addTasks(dir, items, { by: options.by, force: Boolean(options.force) });
        return { data, exitCode: 0, print: () => console.log(`imported ${data.count} task(s)`) };
      }
      if (!options.title) throw new UsageError('task add needs --title');
      if (!options.scope) throw new UsageError('task add needs --scope');
      if (!options.acceptance) throw new UsageError('task add needs --acceptance');
      if (!options.verification) throw new UsageError('task add needs --verification');
      if (!options.by) throw new UsageError('task add needs --by <role>:<name>');
      const data = await addTask(dir, {
        title: options.title,
        role: options.role || 'executor',
        scope: options.scope,
        milestone: options.milestone || null,
        acceptance: options.acceptance,
        verification: options.verification,
        priority: options.priority || 'medium',
        dependsOn: options['depends-on'] || [],
        followUpOf: options['follow-up-of'] || null,
        parent: options.parent || null,
        source: options.source || null,
        change: options.change || null,
        id: options.id || null,
        force: Boolean(options.force),
        by: options.by
      });
      return { data, exitCode: 0, print: () => console.log(`added ${data.task.id}: ${data.task.title}`) };
    }
    if (subcommand === 'show') {
      const taskId = await activeTaskIdFor(dirOf(args, 1), options, args, 'task show');
      const data = await taskShow(dirOf(args, 1), taskId, { context: Boolean(options.context) });
      return { data, exitCode: 0, print: () => printTaskShow(data) };
    }
    if (subcommand === 'list') {
      const { tasks, error } = await parseTasks(dir);
      if (error) throw new UnavailableError(error.message, error);
      let filtered = tasks;
      if (options['children-of'] !== undefined) {
        filtered = filtered.filter((task) => task.parent === options['children-of']);
      }
      if (options.status !== undefined) {
        const status = String(options.status).toLowerCase();
        if (!TASK_STATUSES.includes(status)) {
          throw new UsageError(`--status must be one of: ${TASK_STATUSES.join(', ')}`);
        }
        filtered = filtered.filter((task) => task.status === status);
      }
      if (options.role) filtered = filtered.filter((task) => task.role === String(options.role).toLowerCase());
      if (options.ready) {
        filtered = filtered.filter((task) => {
          if (task.status !== 'todo' && task.status !== 'ready') return false;
          return task.dependsOn.every((id) => tasks.find((item) => item.id === id)?.status === 'done');
        });
      }
      // Default to a bounded list: a 1,424-task board is 1.3 MB even as cards.
      // `--limit 0` asks for everything; `truncated`/`total` make the cut
      // explicit so a caller never mistakes a page for the whole board.
      const limit = parseLimit(options.limit);
      const page = paginate(filtered, { limit });
      const sources = sourceMap(tasks);
      const decorated = page.items.map((task) => {
        const options_ = {
          effectiveSource: sources.get(task.id) ?? null,
          children: childrenOf(tasks, task.id)
        };
        return options.full ? fullTask(task, options_) : taskCard(task, options_);
      });
      return {
        data: {
          tasks: decorated,
          items: decorated,
          total: page.total,
          truncated: page.truncated,
          projected: !options.full
        },
        exitCode: 0,
        print: () => printTaskList(decorated, { total: page.total, truncated: page.truncated })
      };
    }
    if (subcommand === 'edit') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task edit needs a task id');
      const data = await editTask(dir, taskId, {
        title: options.title,
        acceptance: options.acceptance,
        verification: options.verification,
        dependsOn: options['depends-on'],
        priority: options.priority,
        scope: options.scope,
        force: Boolean(options.force),
        parent: options.parent,
        source: options.source,
        by: options.by
      });
      return { data, exitCode: 0, print: () => console.log(`edited ${taskId}: ${data.changed.join(', ')}`) };
    }
    if (subcommand === 'claim') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task claim needs a task id');
      if (!options.by) throw new UsageError('task claim needs --by <role>:<name>');
      const data = await claimTask(dir, taskId, { by: options.by, paths: options.paths, dryRun: Boolean(options['dry-run']), now: Date.now() });
      return { data, exitCode: 0, print: () => printClaim(data) };
    }
    if (subcommand === 'start') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task start needs a task id');
      if (!options.by) throw new UsageError('task start needs --by <role>:<name>');
      const data = await startTask(dir, taskId, { by: options.by, paths: options.paths, now: Date.now() });
      return {
        data,
        exitCode: 0,
        print: () => {
          printClaim(data);
          if (data.start?.session) console.log(`  active: ${data.task.id} for session ${data.start.session}`);
        }
      };
    }
    if (subcommand === 'ask') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task ask needs a task id');
      if (!options.question) throw new UsageError('task ask needs --question "<one question>"');
      if (!options.by) throw new UsageError('task ask needs --by <role>:<name>');
      const data = await askTask(dir, taskId, { question: options.question, by: options.by });
      return { data, exitCode: 0, print: () => console.log(`asked ${data.question.id} for ${taskId}`) };
    }
    if (subcommand === 'answer') {
      const questionId = args.positionals[0];
      if (!questionId) throw new UsageError('task answer needs a question id');
      if (!options.decision) throw new UsageError('task answer needs --decision "<the answer>"');
      if (!options.by) throw new UsageError('task answer needs --by human:<name>');
      const data = await answerTask(dir, questionId, { decision: options.decision, by: options.by, followUp: options['follow-up'] || null });
      return {
        data,
        exitCode: 0,
        print: () => console.log(`answered ${data.question.id}; ${data.task.id} is ${data.task.status}`)
      };
    }
    if (subcommand === 'finish') {
      if (!options.run) throw new UsageError('task finish needs --run "<command>"');
      if (!options.by) throw new UsageError('task finish needs --by <role>:<name>');
      const taskId = await activeTaskIdFor(dir, options, args, 'task finish');
      if (options.clear && (options.gap || options.decision)) {
        throw new UsageError('--clear cannot be combined with --gap or --decision; pick one disposition');
      }
      if (options.clear && options.disposition && options.disposition !== 'clear') {
        throw new UsageError('--clear is an alias for --disposition clear');
      }
      // These three were dropped here for several releases: the library
      // required a disposition while the CLI never passed one, so every
      // `task finish` from the command line failed. Library-level tests could
      // not see it. `--report` closes the last extra round: archive the report
      // in the same call that finishes the task.
      const data = await finishTask(dir, taskId, {
        run: options.run,
        by: options.by,
        disposition: options.clear ? 'clear' : options.disposition || null,
        gap: options.gap || null,
        decision: options.decision || null,
        report: options.report || null,
        reportFile: options['report-file'] || null,
        proves: options.proves || null
      });
      return {
        data,
        exitCode: 0,
        print: () => {
          console.log(`finished ${taskId} (exit 0); evidence ${data.evidence.id}; log ${data.log}`);
          for (const record of data.records ?? []) console.log(`  record ${record.id}: ${record.text}`);
          if (data.report) console.log(`  report ${data.report.id}: ${data.report.path}`);
          for (const warning of data.warnings ?? []) console.log(`  warning ${warning.code}: ${warning.message}`);
        }
      };
    }
    if (subcommand === 'cancel') {
      if (!options.reason) throw new UsageError('task cancel needs --reason "<why>"');
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task cancel needs a task id');
      const data = await cancelTask(dir, taskId, { by: options.by ?? '', reason: options.reason });
      return { data, exitCode: 0, print: () => console.log(`canceled ${taskId}`) };
    }
    if (subcommand === 'recover') {
      if (!options.reason) throw new UsageError('task recover needs --reason "<why>"');
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task recover needs a task id');
      const data = await recoverTask(dir, taskId, {
        to: options.to || 'ready',
        by: options.by ?? '',
        reason: options.reason
      });
      return { data, exitCode: 0, print: () => console.log(`recovered ${taskId} to ${data.task.status}`) };
    }
    if (subcommand === 'reports') {
      const taskId = args.positionals[0] ?? null;
      const data = await listTaskReports(dir, { taskId, includeSuperseded: Boolean(options.all) });
      return { data, exitCode: 0, print: () => {
        if (data.length === 0) console.log('no reports');
        for (const report of data) console.log(`${report.id} ${report.taskId} ${report.at} ${report.by} ${report.title ?? ''}`);
      } };
    }
    if (subcommand === 'report-show') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('task report-show needs a report id');
      const data = await readTaskReport(dir, id);
      return { data, exitCode: 0, print: () => {
        console.log(`${data.id} ${data.taskId} ${data.at} ${data.by}`);
        console.log(data.text);
      } };
    }
    if (subcommand === 'report-save') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task report-save needs a task id');
      const data = await saveTaskReport(dir, {
        taskId,
        text: options.text || null,
        sourcePath: options.file || null,
        actor: options.by,
        title: options.title || null,
        supersedes: options.supersedes || null
      });
      return { data, exitCode: 0, print: () => console.log(`saved ${data.id} for ${data.taskId}: ${data.path}`) };
    }
    if (subcommand === 'report') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('task report needs a task id');
      if (!options.state) throw new UsageError('task report needs --state <status>');
      const data = await reportTask(dir, taskId, {
        state: options.state,
        note: options.note || null,
        by: options.by || null,
        dryRun: Boolean(options['dry-run']),
        // `done` belongs to `task finish`, which records a verification run.
        allowDone: false
      });
      return {
        data,
        exitCode: 0,
        print: () => {
          console.log(data.dryRun ? `would move ${taskId} -> ${data.task.status}` : `${taskId}: ${data.task.status}`);
          for (const warning of data.warnings ?? []) console.log(`  warning ${warning.code}: ${warning.message}`);
        }
      };
    }
    throw new UsageError(`unknown task subcommand '${subcommand}' (${subcommandsOf('task')})`);
  }

  if (command === 'evidence') {
    const dir = dirOf(args, 1);
    if (subcommand === 'add') {
      if (!options.task) throw new UsageError('evidence add needs --task <T-NNN>');
      if (!options.kind) throw new UsageError('evidence add needs --kind <kind>');
      if (!options.uri) throw new UsageError('evidence add needs --uri <file|url|commit>');
      if (!options.verdict) throw new UsageError('evidence add needs --verdict <pass|fail|inconclusive>');
      if (!options.by) throw new UsageError('evidence add needs --by <role>:<name>');
      const record = await addTaskEvidence(dir, {
        taskId: options.task,
        kind: options.kind,
        uri: options.uri,
        verdict: options.verdict,
        by: options.by,
        note: options.note || null,
        proves: options.proves ?? null,
        supersedes: options.supersedes ?? null,
        verificationLevel: options['verification-level'] ?? 'asserted',
        command: options.command ?? null,
        exitCode: options['exit-code'] ?? null
      });
      return {
        data: record,
        exitCode: 0,
        print: () => {
          const extra = record.superseded?.length ? `; superseded ${record.superseded.join(', ')}` : '';
          console.log(`added ${record.id} for ${record.taskId} (${record.verdict})${extra}`);
        }
      };
    }
    if (subcommand === 'list') {
      // Evidence had no bound: 2,041 records on a real project is a 1.34 MB
      // default response, the largest of any read command.
      const all = await evidenceFor(dir, options.task || null);
      const limit = parseLimit(options.limit);
      const page = paginate(all, { limit });
      return {
        data: { items: page.items, total: page.total, truncated: page.truncated },
        meta: { total: page.total, truncated: page.truncated },
        exitCode: 0,
        print: () => {
          printEvidence(page.items);
          if (page.truncated) console.log(`(${page.items.length} of ${page.total}; --limit 0 for all)`);
        }
      };
    }
    if (subcommand === 'retract') {
      const evidenceId = args.positionals[0];
      if (!evidenceId) throw new UsageError('evidence retract needs an evidence id');
      if (!options.by) throw new UsageError('evidence retract needs --by <role>:<name>');
      if (!options.reason) throw new UsageError('evidence retract needs --reason "<why>"');
      const record = await retractEvidence(dir, evidenceId, { by: options.by, reason: options.reason });
      return {
        data: record,
        exitCode: 0,
        print: () => console.log(`retracted ${record.id} (${record.verdict}) by ${record.retracted.by}`)
      };
    }
    throw new UsageError(`unknown evidence subcommand '${subcommand}' (${subcommandsOf('evidence')})`);
  }

  if (command === 'verify') {
    const taskId = args.positionals[0];
    if (!taskId) throw new UsageError('verify needs a task id');
    const data = await verifyTask(dirOf(args, 1), taskId);
    return { data, exitCode: data.exitCode, print: () => printChecks({ checks: data.checks, summary: data.summary }) };
  }

  if (command === 'lease') {
    const dir = dirOf(args);
    const state = await loadState(dir);
    if (subcommand === 'status') {
      const items = await leaseStatus(dir);
      return {
        data: { items },
        exitCode: 0,
        print: () => {
          if (items.length === 0) { console.log('no held leases'); return; }
          for (const lease of items) {
            const age = Math.max(0, Math.round((Date.now() - Date.parse(lease.createdAt)) / 1000));
            const events = (state.audit ?? []).filter(
              (event) => event.detail?.task === lease.taskId && Date.parse(event.at) >= Date.parse(lease.createdAt)
            );
            const last = events.reduce((max, event) => Math.max(max, Date.parse(event.at)), Date.parse(lease.createdAt));
            const idle = Math.max(0, Math.round((Date.now() - last) / 1000));
            const who = lease.agent ? `${lease.actor} (${lease.agent})` : lease.actor;
            const seen = lease.heartbeatAt ?? lease.createdAt;
            const ttl = Number.parseInt(process.env.TRELLIS_LEASE_TTL_MINUTES ?? '60', 10);
            const stale = Number.isFinite(ttl) && ttl > 0 && Date.now() - Date.parse(seen) > ttl * 60_000;
            console.log(`${lease.taskId}  ${who}  ${age}s  idle ${idle}s  seen ${seen}${stale ? '  STALE' : ''}  ${lease.domains.join(', ')}`);
          }
        }
      };
    }
    if (subcommand === 'heartbeat') {
      if (!options.by) throw new UsageError('lease heartbeat needs --by <role>:<name>');
      const taskId = await activeTaskIdFor(dir, options, args, 'lease heartbeat');
      const lease = await heartbeatLease(dir, taskId, { by: options.by });
      return { data: lease, exitCode: 0, print: () => console.log(`heartbeat ${taskId} at ${lease.heartbeatAt}`) };
    }
    if (subcommand === 'release') {
      const taskId = args.positionals[0];
      if (!taskId) throw new UsageError('lease release needs a task id');
      if (!options.by) throw new UsageError('lease release needs --by <role>:<name>');
      // Releasing an unheld lease already has the requested end state. Refusing
      // it turns "someone else released it a second ago" into a lane-wide
      // blocker, and a refusal with no audit entry cannot be proven afterwards.
      const released = await releaseLease(dir, taskId, options.by);
      const state = await loadState(dir);
      appendAudit(state, released ? 'lease.released' : 'lease.release.noop', options.by, {
        task: taskId,
        ...(released ? {} : { reason: 'already not held' })
      });
      await saveState(dir, state);
      return {
        data: { taskId, released, alreadyReleased: !released },
        exitCode: 0,
        print: () => console.log(released ? `released ${taskId}` : `${taskId} was already released`)
      };
    }
    if (subcommand === 'reap') {
      if (!options.by) throw new UsageError('lease reap needs --by human:<name>');
      const data = await reapLeases(dir, {
        by: options.by,
        olderThanHours: options['older-than'] ?? 24,
        reason: options.reason ?? null,
        observe: Boolean(options.observe)
      });
      return {
        data,
        exitCode: 0,
        print: () => {
          if (data.observe) {
            console.log(`would reap ${data.wouldRelease.length} lease(s) older than ${data.olderThanHours}h: ${data.wouldRelease.join(', ') || '-'}`);
          } else {
            console.log(`reaped ${data.count} lease(s) older than ${data.olderThanHours}h`);
          }
          for (const item of data.skipped) console.log(`  skipped ${item.taskId}: ${item.message}`);
        }
      };
    }
    throw new UsageError(`unknown lease subcommand '${subcommand}' (${subcommandsOf('lease')})`);
  }

  if (command === 'trust') {
    const dir = dirOf(args);
    if (subcommand === 'list') {
      const keys = await listTrustedKeys(dir);
      const data = keys.map(({ publicKey, ...rest }) => rest);
      return {
        data,
        exitCode: 0,
        print: () => {
          if (data.length === 0) console.log('no trusted keys');
          for (const key of data) console.log(`${key.keyId}  ${key.role}  added by ${key.addedBy} at ${key.addedAt}`);
        }
      };
    }
    if (subcommand === 'add') {
      if (!options.role) throw new UsageError('trust add needs --role <role>');
      if (!options.key) throw new UsageError('trust add needs --key <public-key-file>');
      if (!options.by) throw new UsageError('trust add needs --by human:<name>');
      const data = await addTrustedKey(dir, { role: options.role, keyPath: options.key, by: options.by });
      return {
        data,
        exitCode: 0,
        print: () => console.log(`${data.keyId} trusted for ${data.role}${data.duplicate ? ' (already present)' : ''}`)
      };
    }
    throw new UsageError(`unknown trust subcommand '${subcommand}' (${subcommandsOf('trust')})`);
  }

  if (command === 'integration') {
    const dir = dirOf(args);
    if (subcommand === 'list') {
      const items = await listIntegrations(dir, {
        state: options.open ? 'open' : null,
        target: options.target || null
      });
      return {
        data: { items },
        exitCode: 0,
        print: () => {
          if (items.length === 0) console.log('no integrations');
          for (const item of items) {
            console.log(`${item.id} [${item.state}] ${item.target} by ${item.by}${item.taskId ? ` (${item.taskId})` : ''}${item.outcome ? ` -> ${item.outcome}` : ''}`);
          }
        }
      };
    }
    if (subcommand === 'open') {
      const data = await openIntegration(dir, {
        target: options.target,
        by: options.by,
        taskId: options.task || null,
        commit: options.commit || null,
        note: options.note || null
      });
      return { data, exitCode: 0, print: () => console.log(`integration ${data.id}: ${data.target} by ${data.by}`) };
    }
    if (subcommand === 'close') {
      const id = args.positionals[0];
      if (!id) throw new UsageError('integration close needs an integration id');
      const data = await closeIntegration(dir, id, {
        by: options.by,
        outcome: options.outcome ?? 'merged',
        commit: options.commit || null
      });
      return { data, exitCode: 0, print: () => console.log(`closed ${data.id} (${data.outcome})`) };
    }
    throw new UsageError(`unknown integration subcommand '${subcommand}' (${subcommandsOf('integration')})`);
  }

  if (command === 'guard') {
    if (subcommand !== 'commit') throw new UsageError(`unknown guard subcommand '${subcommand}' (commit)`);
    const dir = dirOf(args);
    if (!options.task) throw new UsageError('guard commit needs --task <T-NNN>');
    if (!options.staged && !options.paths) {
      throw new UsageError('guard commit needs --staged (git diff --cached) or --paths <a,b>');
    }
    const stagedPaths = options.paths
      ? String(options.paths).split(',').map((value) => value.trim()).filter(Boolean)
      : await gitStagedPaths(dir);
    if (stagedPaths.length === 0) throw new UsageError('guard commit: no staged paths');
    const result = await guardCommit(dir, { taskId: options.task, stagedPaths, observe: Boolean(options.observe) });
    const exitCode = result.ok ? 0 : 3;
    return {
      data: result,
      exitCode,
      print: () => {
        if (result.violations.length === 0) {
          console.log(`guard commit: ${result.taskId} covers all ${result.stagedPaths.length} staged path(s)`);
          return;
        }
        const prefix = result.observed ? 'WOULD-BLOCK' : 'BLOCK';
        for (const violation of result.violations) console.log(`${prefix} [${violation.code}] ${violation.message}`);
        if (result.observed) console.log('observe mode: exit 0, no commit was blocked');
      }
    };
  }

  if (command === 'doctor') {
    const dir = dirOf(args);
    const data = await doctor(dir);
    data.checks.unshift({
      code: 'NODE_VERSION',
      severity: Number(process.versions.node.split('.')[0]) >= 20 ? 'pass' : 'fail',
      message: `node ${process.versions.node}`
    });
    try {
      await execFileAsync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { maxBuffer: 1024 * 1024 });
      data.checks.push({ code: 'GIT_OK', severity: 'pass', message: 'git repository found' });
    } catch {
      data.checks.push({ code: 'GIT_MISSING', severity: 'warn', message: 'not a git repository; scope suggest is unavailable' });
    }
    data.summary = {
      pass: data.checks.filter((check) => check.severity === 'pass').length,
      warn: data.checks.filter((check) => check.severity === 'warn').length,
      fail: data.checks.filter((check) => check.severity === 'fail').length,
      unavailable: data.checks.filter((check) => check.severity === 'unavailable').length,
      total: data.checks.length
    };
    const exitCode = data.summary.fail > 0 ? 3 : 0;
    return {
      data,
      exitCode,
      print: () => {
        for (const check of data.checks) {
          console.log(`${check.severity.toUpperCase().padEnd(11)} ${check.code}  ${check.message}`);
        }
        console.log(`summary: ${data.summary.pass} pass, ${data.summary.warn} warn, ${data.summary.fail} fail`);
      }
    };
  }

  if (command === 'reindex') {
    const data = await reindex(dirOf(args));
    return { data, exitCode: 0, print: () => console.log(`reindexed ${data.project.name} (${data.project.profile}); stage ${data.stage}`) };
  }

  if (command === 'scope') {
    if (subcommand !== 'suggest') throw new UsageError('scope supports: suggest');
    if (!options.task) throw new UsageError('scope suggest needs --task <T-NNN>');
    const dir = dirOf(args);
    const { tasks, error } = await parseTasks(dir);
    if (error) throw new UnavailableError(error.message, error);
    const task = tasks.find((item) => item.id === options.task);
    if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${options.task} is not on the task board`, { task: options.task });
    let logOut;
    try {
      ({ stdout: logOut } = await execFileAsync(
        'git',
        ['log', '--all', '--format=%H%x1e%B%x00'],
        { cwd: dir, maxBuffer: 16 * 1024 * 1024 }
      ));
    } catch (error) {
      throw new UnavailableError(
        `scope suggest needs a git repository at ${dir} (git log failed: ${error.message.split('\n')[0]})`,
        { dir }
      );
    }
    const commits = logOut
      .split('\x00')
      .map((record) => record.trim())
      .filter(Boolean)
      .map((record) => {
        const [hash, ...body] = record.split('\x1e');
        return { hash: hash.trim(), body: body.join('\x1e') };
      });
    const matched = selectTaskCommits(commits, task.id);
    let files = [];
    if (matched.length > 0) {
      const { stdout } = await execFileAsync(
        'git',
        ['show', '--name-only', '--format=', '--no-renames', ...matched.map((commit) => commit.hash)],
        { cwd: dir, maxBuffer: 16 * 1024 * 1024 }
      );
      files = stdout.split('\n').map((line) => line.trim()).filter(Boolean);
    }
    const data = suggestScopeForTask(task.id, task.scope, files);
    data.commits = matched.map((commit) => ({ hash: commit.hash.slice(0, 7), subject: commit.body.split('\n')[0] }));
    if (options.apply) {
      if (data.suggested.length === 0) throw new UsageError('scope suggest: nothing to apply');
      if (!options.by) throw new UsageError('scope suggest --apply needs --by <role>:<name>');
      const applied = await applyTaskScope(dir, task.id, data.suggested, { by: options.by });
      data.applied = { from: applied.task.scope, by: options.by };
    }
    return {
      data,
      exitCode: 0,
      print: () => {
        console.log(`current:   ${data.current.join(', ')}`);
        console.log(`suggested: ${data.suggested.length > 0 ? data.suggested.join(', ') : '(no touched file inside the scope)'}`);
        if (data.outside.length > 0) console.log(`outside:   ${data.outside.join(', ')}`);
        console.log(`commits:   ${data.commits.length} matched (exact ${options.task} token)`);
      }
    };
  }

  if (command === 'backup') {
    const data = await backup(dirOf(args), { out: options.out });
    return { data, exitCode: 0, print: () => console.log(`backed up ${data.project} (schema ${data.schemaVersion}) to ${data.out}`) };
  }

  if (command === 'restore') {
    const data = await restore(dirOf(args), { from: options.from, force: Boolean(options.force) });
    return { data, exitCode: 0, print: () => console.log(`restored ${data.project} from ${data.restoredFrom}`) };
  }

  if (command === 'run') {
    if (['interactive','json'].some(key => options[key] !== undefined && options[key] !== true) ||
        (options.dir !== undefined && !options.dir.trim())) throw new UsageError('Invalid run options');
    if (args.positionals.length > (options.dir ? 0 : 1)) throw new UsageError('run accepts only one project directory');
    const { runCommand } = await import('./runtime/run.mjs');
    const data = await runCommand(dirOf(args), options);
    return { data, exitCode: ['completed','preview'].includes(data.phase) ? 0 : 3, print: () => {
      console.log('Run ' + data.phase + (data.needsUser ? ' · human input required' : ''));
      if (data.phase === 'preview') {
        console.log('Board . · next ' + (data.candidates.join(', ') || 'none'));
        console.log(data.maxRounds + ' rounds · ' + data.timeoutMs + ' ms per attempt');
        for (const a of data.assignments) console.log(a.taskId, a.host, a.version, a.requested, a.ready ? 'ready' : 'deferred', a.scope.join(', '));
        console.log(data.notice);
        if (data.confirmation) console.log('To authorize this plan, repeat with --authorize ' + data.confirmation);
        else if (data.candidates.length) console.log('Choose --assign T-ID:codex:model,T-ID:dsh:configured');
      }
      for (const a of data.attempts ?? []) {
        console.log(a.taskId, a.host, a.phase, a.code ?? '', a.reportId ?? '', (a.evidenceIds ?? []).join(', '), 'model unverified');
      }
    } };
  }

  if (command === 'ui') {
    const { startConsole } = await import('./console/server.mjs');
    const port = options.port ?? '0';
    if (!/^[0-9]+$/.test(port) || Number(port) > 65535) throw new UsageError('--port must be an integer from 0 to 65535');
    const started = await startConsole({ root: dirOf(args), port: Number(port) });
    return { data: { url: started.url, host: started.host, port: started.port }, exitCode: 0, print: () => { console.log('Trellis Console: ' + started.url); console.log('press Ctrl-C to stop'); } };
  }

  if (command === 'a2a') {
    if (subcommand !== 'serve') throw new UsageError('a2a supports: serve');
    const port = options.port === undefined ? 8787 : Number.parseInt(options.port, 10);
    if (!Number.isInteger(port) || port < 0) throw new UsageError('--port must be a non-negative integer');
    const started = await startA2A({
      root: dirOf(args),
      port,
      cancel: !options['no-cancel']
    });
    return {
      data: { url: started.url, project: started.project, tasks: started.tasks, cancel: !options['no-cancel'] },
      exitCode: 0,
      print: () => {
        console.log(`A2A endpoint: ${started.url} (${started.tasks} task(s), project ${started.project})`);
        console.log(`agent card:   ${started.url}/.well-known/agent-card.json`);
        console.log(`cancel:       ${options['no-cancel'] ? 'disabled' : 'enabled as coordinator:a2a'}`);
        console.log('press Ctrl-C to stop');
      }
    };
  }

  if (command === 'export') {
    if (!options.a2a) throw new UsageError('export needs --a2a');
    const data = await exportA2A(dirOf(args), { state: await loadState(dirOf(args)) });
    return { data, exitCode: 0, print: () => console.log(`exported ${data.tasks.length} task(s) as A2A`) };
  }

  if (command === 'compact') {
    const boardOnly = Boolean(options['board-only']);
    if (boardOnly && options['archive-retracted'] !== undefined) {
      throw new UsageError('--board-only cannot be combined with --archive-retracted');
    }
    if (boardOnly && options['logs-keep'] !== undefined) {
      throw new UsageError('--board-only cannot be combined with --logs-keep');
    }
    const archiveRetractedDays = Number.parseInt(options['archive-retracted'] ?? '0', 10);
    if (!Number.isFinite(archiveRetractedDays) || archiveRetractedDays < 0) {
      throw new UsageError('--archive-retracted needs a positive number of days');
    }
    let logsKeepDays = 0;
    if (options['logs-keep'] !== undefined) {
      logsKeepDays = Number.parseInt(options['logs-keep'], 10);
      if (!Number.isFinite(logsKeepDays) || logsKeepDays < 1) {
        throw new UsageError('--logs-keep needs a positive number of days');
      }
    }
    const data = await compact(dirOf(args), {
      dryRun: Boolean(options['dry-run']),
      archiveRetractedDays,
      logsKeepDays,
      board: Boolean(options.board || boardOnly),
      boardOnly
    });
    return { data, exitCode: 0, print: () => printCompact(data) };
  }

  if (command === 'profile') {
    if (subcommand !== 'list') throw new UsageError(`unknown profile subcommand '${subcommand}' (list)`);
    const data = { profiles: listProfiles() };
    return {
      data,
      exitCode: 0,
      print: () => {
        for (const profile of data.profiles) console.log(`${profile.id.padEnd(10)} ${profile.title}: ${profile.description} (gates: ${profile.gates.join(', ')})`);
      }
    };
  }

  throw new UsageError(`unknown command '${command}'`);
}

export async function main(argv) {
  let args;
  try {
    args = parseArgv(argv);
  } catch (error) {
    const usageError = error instanceof ProtocolError ? error : new UsageError(error.message);
    if (argv.includes('--json')) {
      console.log(JSON.stringify({ ok: false, error: { code: usageError.code, message: usageError.message } }, null, 2));
    } else {
      console.error(`error ${usageError.code}: ${usageError.message}`);
    }
    return usageError.exitCode;
  }

  const defaultsUsed = {};
  args.defaultsUsed = defaultsUsed;
  if (args.options.by === undefined && process.env.TRELLIS_ACTOR && process.env.TRELLIS_ACTOR.trim() !== '') {
    args.options.by = process.env.TRELLIS_ACTOR.trim();
    defaultsUsed.actor = 'TRELLIS_ACTOR';
  }

  try {
    const result = await withSession(args.options.session, () => dispatch(args));
    if (Object.keys(defaultsUsed).length > 0) {
      result.meta = { ...(result.meta ?? {}), defaults: { ...defaultsUsed } };
    }
    if (!args.options.json && result.meta?.expert) console.error(`note: ${result.meta.expert}`);
    if (args.options.json) {
      const envelope = { ok: result.exitCode === 0, command: args.command, data: result.data };
      if (result.meta) envelope.meta = result.meta;
      console.log(JSON.stringify(envelope, null, 2));
    } else {
      result.print();
    }
    return result.exitCode;
  } catch (error) {
    const protocolError = error instanceof ProtocolError
      ? error
      : new ProtocolError('INTERNAL', error.message, {}, 1);
    if (args.options.json) {
      console.log(JSON.stringify({
        ok: false,
        command: args.command,
        error: {
          code: protocolError.code,
          message: protocolError.message,
          details: protocolError.details ?? null
        }
      }, null, 2));
    } else {
      console.error(`error ${protocolError.code}: ${protocolError.message}`);
      if (protocolError.details?.checks) {
        printChecks({ checks: protocolError.details.checks, summary: summarize(protocolError.details.checks) });
      }
    }
    return protocolError.exitCode;
  }
}
