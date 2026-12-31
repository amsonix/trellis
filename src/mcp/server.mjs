#!/usr/bin/env node
/**
 * Minimal MCP server (stdio, newline-delimited JSON-RPC) for Trellis.
 *
 * Read tools are always on. Write tools are only registered when
 * TRELLIS_MCP_WRITE=1, and gate approval is never exposed: a gate approver must
 * not be the role that produced the work, so that decision stays in the CLI.
 */
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { PROTOCOL_VERSION } from '../core/constants.mjs';
import {
  initProject,
  projectStatus,
  proposalStatus,
  proposalImpact,
  projectContext,
  runChecks,
  nextAction,
  agentBrief,
  projectReport,
  verifyTask,
  evidenceFor,
  taskShow,
  listProfiles
} from '../core/project.mjs';
import { listRecords, getRecord, showProposal } from '../core/records.mjs';
import { saveTaskReport, listTaskReports, readTaskReport } from '../core/reports.mjs';
import { searchProject } from '../core/search.mjs';
import { paginate, taskCard, fullTask, recordCard, childrenOf } from '../core/page.mjs';
import { loadState } from '../core/store.mjs';
import { sourceMap } from '../core/coverage.mjs';
import { listDocs, showDoc, checkDoc, createAdr } from '../core/docs.mjs';
import { listGuides, readGuide } from '../core/guides.mjs';
import { planCoverage } from '../core/coverage.mjs';
import {
  addTask,
  registerProposal,
  addRecord,
  resolveRecord,
  askTask,
  answerTask,
  claimTask,
  startTask,
  reportTask,
  addTaskEvidence,
  reindex,
  retractEvidence,
  releaseLease,
  compact,
  recoverTask,
  cancelTask,
  finishTask,
  editTask
} from '../core/mutations.mjs';
import { parseTasks } from '../core/tasks.mjs';
import { leaseStatus } from '../core/lease.mjs';
import { exportA2A } from '../core/export-a2a.mjs';
import { ProtocolError, RefusedError, UsageError } from '../core/errors.mjs';

const SERVER_INFO = { name: 'trellis', version: PROTOCOL_VERSION };
const PROTOCOL_FALLBACK = '2025-06-18';
const WRITE_ENABLED = process.env.TRELLIS_MCP_WRITE === '1';

const dirOf = (args) => path.resolve(args.dir || process.env.TRELLIS_DIR || process.cwd());
const object = (properties = {}, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false
});
const text = (description) => ({ type: 'string', description });
const dirProp = text('Project directory. Defaults to TRELLIS_DIR, then the current directory.');

const readTools = [
  {
    name: 'trellis_status',
    description: 'Project stage, gates, task counts and blocking checks. Trace a proposal or preview the impact of a requested change.',
    inputSchema: object({
      dir: dirProp, proposal: text('Decision, task, change or milestone ID, e.g. R-001, T-001, C-001 or M1.'),
      impact: text('Requested change. Preview affected tasks, completed work, retests and gate effects.'),
      scope: text('Optional comma-separated relative paths to narrow the starting tasks for impact.')
    }),
    run: (args) => {
      if (args.impact !== undefined) {
        if (args.proposal === undefined) throw new UsageError('impact needs proposal');
        return proposalImpact(dirOf(args), args.proposal, { requirement: args.impact, scope: args.scope });
      }
      if (args.scope !== undefined) throw new UsageError('scope needs impact');
      return args.proposal === undefined ? projectStatus(dirOf(args)) : proposalStatus(dirOf(args), args.proposal);
    }
  },
  {
    name: 'trellis_check',
    description: 'Run the structural checks, optionally for one stage.',
    inputSchema: object({ dir: dirProp, stage: text('Stage to check, e.g. architecture.') }),
    run: (args) => runChecks(dirOf(args), args.stage ?? null)
  },
  {
    name: 'trellis_next',
    description: 'The one gate or task that is actionable now.',
    inputSchema: object({
      dir: dirProp,
      role: text('Role to answer as, e.g. architect.'),
      limit: { type: 'integer', minimum: 1, description: 'Return at most this many tasks.' },
      batch: { type: 'integer', minimum: 1, description: 'Select a scope-disjoint batch of this size.' },
      strategy: text('priority, unblock or oldest.'),
      context: { type: 'boolean', description: 'Attach the read set and parent/children context.' }
    }),
    run: (args) =>
      nextAction(dirOf(args), args.role ?? null, {
        limit: args.limit ?? null,
        batch: args.batch ?? null,
        strategy: args.strategy ?? 'priority',
        context: Boolean(args.context)
      })
  },
  {
    name: 'trellis_brief',
    description: 'The current gate brief: read set, write set, prohibitions and next commands.',
    inputSchema: object({ dir: dirProp, role: text('Role to brief. Defaults to the first approver of the next gate.') }),
    run: (args) => agentBrief(dirOf(args), { role: args.role ?? null })
  },
  {
    name: 'trellis_context',
    description: 'One read-only view of stage, gate, candidate tasks with read sets, active tasks, records, leases, blocking checks and the next command. Use instead of stitching status, next, brief and task show.',
    inputSchema: object({
      dir: dirProp,
      role: text('Role or actor to filter candidates; executor:alice also scopes leases.'),
      approval: { type: 'boolean', description: 'Read-only gate request with changes, evidence, blockers and CLI templates for an independent approver. Use separately from inbox and requirement.' },
      inbox: { type: 'boolean', description: 'Compact pending gate, human decisions, follow-ups, gaps, checks and lease conflicts. Use separately from requirement.' },
      requirement: text('Preview related work, decisions, roadmap exits and approval impact before proposing a request.'),
      scope: text('With requirement: comma-separated project paths to check for overlap and leases.'),
      milestone: text('With requirement: inspect a proposed milestone, e.g. M1.'),
      proposal: { type: 'boolean', description: 'With requirement, return read-only intake.proposal.text and .diff for new tasks, scope overlaps, dependencies and exit coverage.' },
      extend: text('With requirement, extend a registered decision (R-NNN) using edits and/or draftTasks for fresh review.'),
      fromProposal: { type: 'object', description: 'Revise a complete saved proposal with edits. Requires fresh human confirmation before registration.' },
      fromDecision: text('Revise a stored proposal by decision ID instead of passing fromProposal and decision.'),
      decision: text('With fromProposal: select a matching base decision if more than one exists.'),
      reconcile: { type: 'boolean', description: 'Choose the supplied version over conflicting required revisions for fresh human review. Edits are optional.' },
      edits: {
        type: 'object', description: 'With extend, patch task IDs (acceptance, verification, dependsOn including new P keys). For revisions, use original draft keys or null to remove.',
        additionalProperties: { type: ['object', 'null'] }
      },
      exit: { type: 'integer', minimum: 1, description: 'For a single draft: exit index on the requested milestone.' },
      acceptance: text('With proposal: acceptance for a single draft.'),
      verification: text('With proposal: how to verify a single draft.'),
      draftTasks: {
        type: 'array', minItems: 1,
        description: 'With proposal: ordered drafts P1, P2, ... Supply acceptance and verification per draft.',
        items: object({
          title: text('Proposed task title.'),
          scope: text('Comma-separated relative paths, defaults to the request scope.'),
          acceptance: text('Expected result.'),
          verification: text('How to check the result.'),
          dependsOn: { type: 'array', items: text('Existing task ID or earlier draft key, e.g. P1.') },
          exit: { type: 'integer', minimum: 1, description: 'Exit index on the explicitly requested milestone.' }
        }, ['title'])
      },
      limit: { type: 'integer', minimum: 0, description: 'Items per group (inbox/approval 5, requirement 10, 0 for all).' }
    }),
    run: (args) => projectContext(dirOf(args), {
      role: args.role, inbox: args.inbox, approval: args.approval, requirement: args.requirement, scope: args.scope, milestone: args.milestone, limit: args.limit,
      proposal: args.proposal, exit: args.exit, acceptance: args.acceptance, verification: args.verification,
      draftTasks: args.draftTasks, extend: args.extend, fromProposal: args.fromProposal, fromDecision: args.fromDecision, edits: args.edits,
      decision: args.decision, reconcile: args.reconcile
    })
  },
  {
    name: 'trellis_guide',
    description: 'Read the native stage guide (method and review checklist) for a gate or artifact; omit topic to list guides.',
    inputSchema: object({ topic: text('Gate or artifact, e.g. G1 or RESEARCH.') }),
    run: (args) => args.topic ? readGuide(args.topic) : { guides: listGuides() }
  },
  {
    name: 'trellis_report',
    description: 'Progress and gaps: gate/task counts, blocking checks, blocked tasks, unproven done tasks, stale leases and the next command.',
    inputSchema: object({ dir: dirProp }),
    run: (args) => projectReport(dirOf(args))
  },
  {
    name: 'trellis_doc_list',
    description: 'List the document artifacts with path, stage, existence and status.',
    inputSchema: object({ dir: dirProp }),
    run: (args) => listDocs(dirOf(args))
  },
  {
    name: 'trellis_doc_show',
    description: 'Print one document artifact (text, front-matter and path).',
    inputSchema: object({ dir: dirProp, id: text('Artifact id, e.g. PROJECT or ARCHITECTURE.') }, ['id']),
    run: (args) => showDoc(dirOf(args), args.id)
  },
  {
    name: 'trellis_plan_coverage',
    description: 'Map PROJECT acceptance and ROADMAP exits to task Source; validate linked RESEARCH and ADR anchors.',
    inputSchema: object({ dir: dirProp }),
    run: (args) => planCoverage(dirOf(args))
  },
  {
    name: 'trellis_doc_check',
    description: 'Run the structural checks for one document artifact.',
    inputSchema: object({ dir: dirProp, id: text('Artifact id, e.g. ROADMAP.') }, ['id']),
    run: (args) => checkDoc(dirOf(args), args.id)
  },
  {
    name: 'trellis_task_list',
    description: 'The task board with scope, dependencies, acceptance and status.',
    inputSchema: object({
      dir: dirProp,
      full: { type: 'boolean', description: 'Return every field. Default: cards only.' },
      limit: { type: 'integer', minimum: 0, description: 'Maximum tasks. Defaults to 200; 0 means all.' }
    }),
    run: async (args) => {
      const { tasks } = await parseTasks(dirOf(args));
      const page = paginate(tasks, { limit: args.limit === undefined ? undefined : args.limit });
      const sources = sourceMap(tasks);
      const cards = page.items.map((task) => {
        const options = {
          effectiveSource: sources.get(task.id) ?? null,
          children: childrenOf(tasks, task.id)
        };
        return args.full ? fullTask(task, options) : taskCard(task, options);
      });
      return { tasks: cards, total: page.total, truncated: page.truncated };
    }
  },
  {
    name: 'trellis_task_show',
    description: 'Show one task; with context, include the read set, parent/children, evidence and leases.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        context: { type: 'boolean', description: 'Include the read set and roll-up context.' }
      },
      ['task']
    ),
    run: (args) => taskShow(dirOf(args), args.task, { context: Boolean(args.context) })
  },
  {
    name: 'trellis_evidence_list',
    description: 'Evidence records, optionally for one task.',
    inputSchema: object({
      dir: dirProp, task: text('Task id, e.g. T-001.'),
      limit: { type: 'integer', minimum: 0, description: 'Items to return; 0 for all (default 200).' }
    }),
    run: async (args) => {
      const all = await evidenceFor(dirOf(args), args.task ?? null);
      const page = paginate(all, { limit: args.limit });
      return { items: page.items, total: page.total, truncated: page.truncated };
    }
  },
  {
    name: 'trellis_verify',
    description: 'Verify the evidence for one task.',
    inputSchema: object({ dir: dirProp, task: text('Task id, e.g. T-001.') }, ['task']),
    run: (args) => verifyTask(dirOf(args), args.task)
  },
  {
    name: 'trellis_lease_status',
    description: 'Held write leases.',
    inputSchema: object({ dir: dirProp }),
    run: (args) => leaseStatus(dirOf(args))
  },
  {
    name: 'trellis_export_a2a',
    description: 'Read-only A2A view of the task board: Trellis statuses projected onto the A2A task lifecycle.',
    inputSchema: object({ dir: dirProp }),
    run: async (args) => exportA2A(dirOf(args), { state: await loadState(dirOf(args)) })
  },
  {
    name: 'trellis_profile_list',
    description: 'The available profiles and their required artifacts.',
    inputSchema: object(),
    run: () => ({ profiles: listProfiles() })
  },
  {
    name: 'trellis_search',
    description: 'Find related records and tasks by text. Use when you need what a previous session established; not for listing everything (use trellis_record_list). Chinese-friendly: it matches character bigrams, which SQLite FTS5 unicode61 does not.',
    inputSchema: object({
      dir: dirProp,
      query: text('Words or a phrase.'),
      limit: { type: 'integer', minimum: 1, description: 'Maximum hits. Defaults to 10.' }
    }, ['query']),
    run: (args) => searchProject(dirOf(args), args.query, { limit: args.limit ?? 10 })
  },
  {
    name: 'trellis_record_list',
    description: 'List persisted gaps and decisions as summaries. Use when scanning; not for reading one record in full (use trellis_record_show). Text is truncated to 160 characters unless full is set.',
    inputSchema: object({
      dir: dirProp,
      open: { type: 'boolean' },
      kind: text('gap or decision.'),
      from: text('Source task id.'),
      status: text('open or resolved.'),
      severity: text('high, medium or low.'),
      related: text('Records that name this task id.'),
      full: { type: 'boolean', description: 'Return full text instead of a summary.' },
      limit: { type: 'integer', minimum: 0, description: 'Maximum records. Defaults to 200; 0 means all.' }
    }),
    run: async (args) => {
      const records = await listRecords(dirOf(args), {
        openOnly: Boolean(args.open), kind: args.kind ?? null,
        fromTask: args.from ?? null, status: args.status ?? null,
        severity: args.severity ?? null, related: args.related ?? null
      });
      const page = paginate(records, { limit: args.limit === undefined ? undefined : args.limit });
      return {
        items: args.full ? page.items : page.items.map(recordCard),
        total: page.total,
        truncated: page.truncated
      };
    }
  },
  {
    name: 'trellis_record_show',
    description: 'Read one record in full. Use after trellis_record_list shows a summary; not for listing (use trellis_record_list).',
    inputSchema: object({
      dir: dirProp, record: text('Record id.'),
      proposal: { type: 'boolean', description: 'Recover the saved proposal, resolution and version history.' },
      compareTo: text('Compare to this decision by direct revision mapping or displayed draft key.')
    }, ['record']),
    run: (args) => args.proposal === true || args.compareTo !== undefined
      ? showProposal(dirOf(args), args.record, args.compareTo) : getRecord(dirOf(args), args.record)
  },
  {
    name: 'trellis_task_reports',
    description: 'List archived narrative reports for a task. Use when you need what a previous agent wrote; not for changing status (use trellis_task_report) and not for reading one report body (use trellis_task_report_show).',
    inputSchema: object({
      dir: dirProp,
      task: text('Task id.'),
      all: { type: 'boolean', description: 'Include superseded reports.' }
    }),
    run: (args) => listTaskReports(dirOf(args), { taskId: args.task ?? null, includeSuperseded: Boolean(args.all) })
  },
  {
    name: 'trellis_task_report_show',
    description: 'Read one archived task report.',
    inputSchema: object({ dir: dirProp, report: text('Report id.') }, ['report']),
    run: (args) => readTaskReport(dirOf(args), args.report)
  },
];

const writeTools = [
  {
    name: 'trellis_adr_new',
    description: 'Create the next ADR from the template and audit it. Human or architect only.',
    inputSchema: object(
      {
        dir: dirProp,
        title: text('The decision, one line.'),
        status: text('proposed, accepted or superseded. Defaults to proposed.'),
        by: text('Actor as role:name.')
      },
      ['title', 'by']
    ),
    run: (args) =>
      createAdr(dirOf(args), { title: args.title, status: args.status ?? 'proposed', by: args.by })
  },
  {
    name: 'trellis_init',
    description: 'Create .trellis/ and the agent skill in a project that does not have them. Never overwrites files.',
    inputSchema: object(
      {
        dir: text('Project directory to initialise.'),
        profile: text('generic (default), web-app, library or cli.'),
        name: text('Display name. Defaults to the directory name.')
      },
      ['dir']
    ),
    run: (args) => initProject({ dir: args.dir, name: args.name ?? null, profile: args.profile ?? 'generic' })
  },
  {
    name: 'trellis_task_add',
    description:
      'Add one task or register a confirmed batch with fromDecision (or proposal and decision), change, by and optional dir.',
    inputSchema: {
      ...object({
        dir: dirProp,
        proposal: { type: 'object', description: 'Complete intake.proposal from trellis_context.' },
        fromDecision: text('Register a saved, human-confirmed proposal by decision ID.'),
        decision: text('Global decision ID for the exact proposal, resolved by a human with followUp required.'),
        title: text('What must be done.'),
        scope: text('Comma-separated write paths.'),
        acceptance: text('What makes it done.'),
        verification: text('How it is checked.'),
        role: text('Role that owns it. Defaults to executor.'),
        milestone: text('Milestone id from ROADMAP. Defaults to the first milestone.'),
        dependsOn: text('Comma-separated task ids.'),
        priority: { type: 'string', enum: ['high', 'medium', 'low'], description: 'Scheduling priority; defaults to medium.' },
        followUpOf: text('Parent task id for in-scope execution work. Signed G4 graph changes require reapproval.'),
        parent: text('Parent task id for containment: this task is part of that parent.'),
        source: text('Document source, e.g. ROADMAP#M2/exit-1.'),
        change: text('Open change ID such as C-001. With a confirmed proposal only, pass "new" to open a change from the reviewed tasks in the same call.'),
        force: { type: 'boolean', description: 'Human only: exceed TRELLIS_MAX_OPEN.' },
        by: text('Actor as role:name.')
      }, ['by']),
      oneOf: [
        { required: ['title', 'scope', 'acceptance', 'verification'] },
        { required: ['proposal', 'decision', 'change'] },
        { required: ['fromDecision', 'change'] }
      ]
    },
    run: (args) => {
      if (args.proposal !== undefined || args.fromDecision !== undefined) {
        const extra = Object.keys(args).find((key) => !['dir', 'proposal', 'decision', 'fromDecision', 'change', 'by'].includes(key));
        if (extra) throw new UsageError(`proposal cannot be combined with ${extra}`);
        return registerProposal(dirOf(args), args.proposal, {
          decision: args.decision, fromDecision: args.fromDecision, change: args.change, by: args.by
        });
      }
      if (args.decision !== undefined) throw new UsageError('decision needs proposal');
      return addTask(dirOf(args), {
        title: args.title,
        role: args.role ?? 'executor',
        scope: args.scope,
        milestone: args.milestone ?? null,
        acceptance: args.acceptance,
        verification: args.verification,
        priority: args.priority ?? 'medium',
        dependsOn: args.dependsOn ?? [],
        followUpOf: args.followUpOf ?? null,
        parent: args.parent ?? null,
        source: args.source ?? null,
        change: args.change ?? null,
        force: Boolean(args.force),
        by: args.by
      });
    }
  },
  {
    name: 'trellis_task_ask',
    description:
      'Record a decision a task needs from a human. It does not change the task status and does not block a claim; status, report and G6 surface the open record. Only a human may answer it.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        question: text('The one question that blocks the task.'),
        by: text('Actor as role:name.')
      },
      ['task', 'question', 'by']
    ),
    run: (args) => askTask(dirOf(args), args.task, { question: args.question, by: args.by })
  },
  {
    name: 'trellis_task_answer',
    description: 'Resolve a decision record as a human. required means a follow-up task must carry RECORD#R-NNN in Source; none closes it. The task status does not change.',
    inputSchema: object(
      {
        dir: dirProp,
        question: text('Decision record id, e.g. R-001.'),
        decision: text('The answer.'),
        followUp: text('required or none.'),
        by: text('Actor as human:<name>.')
      },
      ['question', 'decision', 'by']
    ),
    run: (args) => answerTask(dirOf(args), args.question, { decision: args.decision, by: args.by, followUp: args.followUp ?? null })
  },
  {
    name: 'trellis_task_claim',
    description: 'Claim a task and acquire the lease over its write scope.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        by: text('Actor as role:name.'),
        paths: text('Comma-separated subset of the task scope to lease.'),
        dryRun: { type: 'boolean', description: 'Validate conflicts without acquiring the lease.' }
      },
      ['task', 'by']
    ),
    run: (args) =>
      claimTask(dirOf(args), args.task, { by: args.by, paths: args.paths ?? null, dryRun: Boolean(args.dryRun), now: Date.now() })
  },
  {
    name: 'trellis_task_start',
    description: 'Claim a task only if next names it for this role, then return its work package. Refuses TASK_NOT_IN_NEXT otherwise; the lease, scope and dependency checks are the same as claim.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        by: text('Actor as role:name.'),
        paths: text('Comma-separated subset of the task scope to lease.')
      },
      ['task', 'by']
    ),
    run: (args) => startTask(dirOf(args), args.task, { by: args.by, paths: args.paths ?? null, now: Date.now() })
  },
  {
    name: 'trellis_task_report',
    description: 'Change a task status (todo, ready, in_progress). Use when moving a task; not for reading archived reports (use trellis_task_reports) and not for finishing one (use trellis_task_finish, which records a verification run).',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        state: text('todo, ready or in_progress.'),
        by: text('Actor as role:name.'),
        note: text('Short note or the one question when blocked.'),
        dryRun: { type: 'boolean', description: 'Validate the transition without writing.' }
      },
      ['task', 'state']
    ),
    run: (args) =>
      reportTask(dirOf(args), args.task, {
        state: args.state,
        note: args.note ?? null,
        by: args.by ?? null,
        dryRun: Boolean(args.dryRun),
        allowDone: false
      })
  },
  {
    name: 'trellis_record_add',
    description: 'Persist a gap or decision. Supply proposal and by for a recoverable global review.',
    inputSchema: {
      ...object({
        dir: dirProp,
        proposal: { type: 'object', description: 'Complete intake.proposal. Omit kind, text, from and global.' },
        kind: text('gap or decision.'),
        text: text('What the gap or decision is.'),
        from: text('Source task id.'),
        severity: text('high, medium or low.'),
        owner: text('Actor responsible.'),
        global: { type: 'boolean', description: 'Create a project-level record instead of linking a task.' },
        by: text('Actor as role:name.')
      }, ['by']),
      oneOf: [{ required: ['proposal'] }, { required: ['kind', 'text'] }]
    },
    run: (args) => addRecord(dirOf(args), {
      proposal: args.proposal, kind: args.kind, text: args.text, fromTask: args.from ?? null,
      severity: args.severity ?? 'medium', owner: args.owner ?? null, by: args.by,
      global: args.global === true
    })
  },
  {
    name: 'trellis_record_resolve',
    description: 'Decisions require a human to resolve the record and specify followUp (required or none).',
    inputSchema: object({
      dir: dirProp,
      record: text('Record id.'),
      resolution: text('What was decided or done.'),
      followUp: text('required or none.'),
      by: text('Actor as role:name.')
    }, ['record', 'resolution', 'by']),
    run: (args) => resolveRecord(dirOf(args), args.record, { resolution: args.resolution, by: args.by, followUp: args.followUp ?? null })
  },
  {
    name: 'trellis_task_report_save',
    description: 'Archive a narrative task report with a link back to its task.',
    inputSchema: object({
      dir: dirProp,
      task: text('Task id.'),
      text: text('The report body.'),
      file: text('Path to a report file.'),
      title: text('Optional report title.'),
      supersedes: text('Optional report id this replaces.'),
      by: text('Actor as role:name.')
    }, ['task', 'text', 'by']),
    run: (args) => saveTaskReport(dirOf(args), {
      taskId: args.task, text: args.text ?? null, sourcePath: args.file ?? null, actor: args.by,
      title: args.title ?? null, supersedes: args.supersedes ?? null
    })
  },
  {
    name: 'trellis_evidence_add',
    description: 'Record an evidence record for a task.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        kind: text('Evidence kind, e.g. test, build, review.'),
        uri: text('File path, URL or commit.'),
        verdict: text('pass, fail or inconclusive.'),
        by: text('Producer as role:name.'),
        note: text('Optional note.'),
        proves: text('Optional: which acceptance clause this evidence proves.'),
        supersedes: text('Comma-separated evidence ids this record invalidates (human/reviewer/verifier).')
      },
      ['task', 'kind', 'uri', 'verdict', 'by']
    ),
    run: (args) =>
      addTaskEvidence(dirOf(args), {
        taskId: args.task,
        kind: args.kind,
        uri: args.uri,
        verdict: args.verdict,
        by: args.by,
        note: args.note ?? null,
        proves: args.proves ?? null,
        supersedes: args.supersedes ?? null
      })
  },
  {
    name: 'trellis_evidence_retract',
    description:
      'Retract an evidence record with a reason. Retracted evidence stays in the ledger but no longer blocks done; only human, reviewer and verifier may retract.',
    inputSchema: object(
      {
        dir: dirProp,
        id: text('Evidence id, e.g. EV-abc123.'),
        by: text('Actor as role:name; must be human, reviewer or verifier.'),
        reason: text('Why the record is no longer valid.')
      },
      ['id', 'by', 'reason']
    ),
    run: (args) => retractEvidence(dirOf(args), args.id, { by: args.by, reason: args.reason })
  },
  {
    name: 'trellis_lease_release',
    description: 'Release a held lease when a task is abandoned or blocked.',
    inputSchema: object({ dir: dirProp, task: text('Task id.'), by: text('Actor as role:name.') }, ['task', 'by']),
    run: async (args) => {
      const released = await releaseLease(dirOf(args), args.task, args.by);
      if (!released) throw new RefusedError('LEASE_NOT_HELD', `no held lease for ${args.task}`, { task: args.task });
      return { taskId: args.task, released: true };
    }
  },
  {
    name: 'trellis_task_edit',
    description:
      'Edit task fields through the board validator. Structural edits (dependencies) can stale plan gates; prose edits surface as content drift.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        title: text('New title.'),
        acceptance: text('New acceptance criteria.'),
        verification: text('New verification method.'),
        dependsOn: text('Comma-separated dependency ids.'),
        scope: text('New scope paths (comma separated).'),
        priority: text('high, medium or low.'),
        parent: text('Parent task id (containment); empty or - detaches.'),
        source: text('Document source, e.g. ROADMAP#M2/exit-1.'),
        by: text('Actor as role:name.')
      },
      ['task', 'by']
    ),
    run: (args) =>
      editTask(dirOf(args), args.task, {
        title: args.title,
        acceptance: args.acceptance,
        verification: args.verification,
        dependsOn: args.dependsOn,
        parent: args.parent,
        source: args.source,
        scope: args.scope,
        priority: args.priority,
        by: args.by
      })
  },
  {
    name: 'trellis_task_finish',
    description:
      'Run a verification command, record passing evidence and move the task to done. Requires a disposition: clear, or a gap/decision record. A non-zero exit records failing evidence and refuses done. Use when finishing; not for changing status without evidence (use trellis_task_report).',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        run: text('Command to run in the project root.'),
        disposition: text('clear, or leave empty and pass gap or decision.'),
        gap: text('Record a gap when finishing.'),
        decision: text('Record a decision when finishing.'),
        report: text('Archive a narrative report in the same call.'),
        reportFile: text('Path to a report file to archive.'),
        by: text('Producer as role:name.')
      },
      ['task', 'run', 'by']
    ),
    run: (args) =>
      finishTask(dirOf(args), args.task, {
        run: args.run,
        by: args.by,
        disposition: args.disposition ?? null,
        gap: args.gap ?? null,
        decision: args.decision ?? null,
        report: args.report ?? null,
        reportFile: args.reportFile ?? null
      })
  },
  {
    name: 'trellis_task_cancel',
    description:
      'Cancel work that is no longer needed. Terminal; only human or coordinator; releases the lease; canceled tasks do not satisfy dependencies.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        by: text('Actor as human:<name> or coordinator:<name>.'),
        reason: text('Why the task is canceled.'),
        cascade: { type: 'boolean', description: 'Cancel open child tasks first.' }
      },
      ['task', 'by', 'reason']
    ),
    run: (args) => cancelTask(dirOf(args), args.task, { by: args.by, reason: args.reason, cascade: Boolean(args.cascade) })
  },
  {
    name: 'trellis_task_recover',
    description:
      'Return an in_progress task with no lease to ready or todo. Only human or coordinator; refuses while a lease is held; records task.recovered.',
    inputSchema: object(
      {
        dir: dirProp,
        task: text('Task id.'),
        by: text('Actor as human:<name> or coordinator:<name>.'),
        reason: text('Why the task is being recovered.'),
        to: { type: 'string', enum: ['ready', 'todo'], description: 'Target status; defaults to ready.' }
      },
      ['task', 'by', 'reason']
    ),
    run: (args) =>
      recoverTask(dirOf(args), args.task, {
        to: args.to ?? 'ready',
        by: args.by,
        reason: args.reason
      })
  },
  {
    name: 'trellis_reindex',
    description: 'Rebuild the state ledger from the artifacts.',
    inputSchema: object({ dir: dirProp }),
    run: (args) => reindex(dirOf(args))
  },
  {
    name: 'trellis_compact',
    description:
      'Fold the evidence event log into one record per id and rotate the audit stream when it exceeds 5 MB. Observable state is unchanged.',
    inputSchema: object({
      dir: dirProp,
      dryRun: { type: 'boolean', description: 'Report sizes without writing.' },
      archiveRetractedDays: { type: 'integer', minimum: 0, description: 'Archive retracted evidence older than this many days.' }
    }),
    run: (args) =>
      compact(dirOf(args), {
        dryRun: args.dryRun === true,
        archiveRetractedDays: args.archiveRetractedDays ?? 0
      })
  }
];

// `annotations` is what tells a client whether a tool writes. Without it the
// spec default (destructiveHint: true) marks every read as destructive.
const hinted = (list, readOnlyHint) =>
  list.map((tool) => ({
    ...tool,
    annotations: tool.annotations ?? (readOnlyHint
      ? { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
      : { readOnlyHint: false, destructiveHint: true, idempotentHint: false })
  }));

// Optional smaller surface for hosts with a tight tool budget. Progressive
// discovery is the MCP recommendation; the core set is the reading loop plus
// the writes needed to claim, record evidence and close a task.
const CORE_TOOLS = new Set([
  'trellis_status', 'trellis_check', 'trellis_next', 'trellis_brief', 'trellis_context', 'trellis_guide', 'trellis_report',
  'trellis_task_list', 'trellis_task_show', 'trellis_evidence_list',
  'trellis_record_list', 'trellis_record_show', 'trellis_verify',
  'trellis_lease_status', 'trellis_search',
  'trellis_task_add', 'trellis_task_edit', 'trellis_task_claim', 'trellis_task_finish',
  'trellis_task_report', 'trellis_task_ask', 'trellis_task_answer',
  'trellis_evidence_add', 'trellis_record_add', 'trellis_record_resolve',
  'trellis_lease_release'
]);
// The daily loop is the default surface. A host that wants the whole protocol
// (documents, plans, adr/init/compact, report-save, …) must ask for it.
const TOOLSET_REQUEST = String(process.env.TRELLIS_MCP_TOOLSET ?? '').trim().toLowerCase();
const TOOLSET = TOOLSET_REQUEST === 'full' || TOOLSET_REQUEST === 'all' ? 'full' : 'core';
const allTools = WRITE_ENABLED
  ? [...hinted(readTools, true), ...hinted(writeTools, false)]
  : hinted(readTools, true);
const tools = TOOLSET === 'core' ? allTools.filter((tool) => CORE_TOOLS.has(tool.name)) : allTools;

function ok(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function fail(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

async function callTool(id, params) {
  const tool = tools.find((candidate) => candidate.name === params.name);
  if (!tool) {
    const disabled = writeTools.find((candidate) => candidate.name === params.name);
    if (disabled) {
      // A disabled tool exists; the call is a tool failure, not an unknown
      // method. -32601 tells the model the tool does not exist, so it retries
      // with another name instead of reading the reason.
      return ok(id, {
        content: [{ type: 'text', text: `tool '${params.name}' is disabled; start the server with TRELLIS_MCP_WRITE=1` }],
        isError: true
      });
    }
    return fail(id, -32602, `unknown tool '${params.name}'`);
  }
  try {
    const data = await tool.run(params.arguments ?? {});
    return ok(id, {
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      structuredContent: data
    });
  } catch (error) {
    const message =
      error instanceof ProtocolError ? `${error.code}: ${error.message}` : `INTERNAL: ${error.message}`;
    return ok(id, { content: [{ type: 'text', text: message }], isError: true });
  }
}

async function dispatch(message) {
  const { id, method, params } = message;
  if (id === undefined) return null; // notification
  switch (method) {
    case 'initialize':
      return ok(id, {
        // Echoing the client's version claims support we may not have. Reply
        // with the version this server actually speaks; a client that needs a
        // different one will report the mismatch itself.
        protocolVersion: PROTOCOL_FALLBACK,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO
      });
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, {
        tools: tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations }))
      });
    case 'tools/call':
      return callTool(id, params ?? {});
    default:
      return fail(id, -32601, `method not found: ${method}`);
  }
}

async function main() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (line.trim() === '') continue;
    let response;
    try {
      response = await dispatch(JSON.parse(line));
    } catch (error) {
      response = fail(null, -32700, `parse error: ${error.message}`);
    }
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}

export { main, tools, readTools, writeTools };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error.stack ?? error.message}\n`);
    process.exit(1);
  });
}
