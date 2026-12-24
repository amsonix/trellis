export const PROTOCOL_VERSION = '0.33.0';
export const SCHEMA_VERSION = 3;
export const META_DIR = '.trellis';
export const STATE_DIR = META_DIR;
export const AUDIT_FILE = 'audit.jsonl';

const STAGES = [
  'intake',
  'discovery',
  'architecture',
  'plan',
  'ready',
  'executing',
  'integrating',
  'releasing',
  'maintained'
];

export const PROJECT_GATES = ['G0', 'G1', 'G2', 'G3', 'G4', 'G6', 'G7'];
export const ALL_GATES = ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

export const GATE_DEFS = {
  G0: {
    id: 'G0',
    title: 'Scope',
    stage: 'intake',
    approvers: ['human'],
    artifacts: ['PROJECT'],
    reads: ['PROJECT'],
    summary: 'The problem, users, scope, non-goals, constraints and acceptance are explicit.'
  },
  G1: {
    id: 'G1',
    title: 'Research',
    stage: 'discovery',
    approvers: ['architect', 'human'],
    artifacts: ['RESEARCH'],
    reads: ['PROJECT', 'RESEARCH'],
    summary: 'Prior art, unknowns and risks are written down and owned.'
  },
  G2: {
    id: 'G2',
    title: 'Architecture',
    stage: 'architecture',
    approvers: ['architect', 'human'],
    artifacts: ['ARCHITECTURE'],
    reads: ['PROJECT', 'RESEARCH', 'ARCHITECTURE'],
    summary: 'Context, containers, components, data, interfaces, failure modes, security and deployment are described.'
  },
  G3: {
    id: 'G3',
    title: 'Plan',
    stage: 'plan',
    approvers: ['human'],
    artifacts: ['ROADMAP', 'TASKS', 'VERIFICATION'],
    reads: ['ROADMAP', 'TASKS', 'VERIFICATION'],
    summary: 'Every milestone exit is covered, numbered PROJECT acceptance links to tasks, and every task has scope, acceptance and verification.'
  },
  G4: {
    id: 'G4',
    title: 'Ready',
    stage: 'ready',
    approvers: ['coordinator', 'human'],
    artifacts: [],
    reads: ['TASKS'],
    summary: 'The task graph is acyclic, dependencies are satisfied, and concurrent tasks do not share a write domain.'
  },
  G5: {
    id: 'G5',
    title: 'Task review',
    stage: 'executing',
    approvers: ['reviewer'],
    artifacts: [],
    reads: ['TASKS', 'VERIFICATION'],
    perTask: true,
    summary: 'A task is done only when its acceptance is backed by evidence.'
  },
  G6: {
    id: 'G6',
    title: 'Integration',
    stage: 'integrating',
    approvers: ['verifier', 'human'],
    artifacts: ['VERIFICATION'],
    reads: ['TASKS', 'VERIFICATION'],
    summary: 'All tasks are done, their evidence verifies, and the integration checks pass.'
  },
  G7: {
    id: 'G7',
    title: 'Release',
    stage: 'releasing',
    approvers: ['human', 'operator'],
    artifacts: ['OPERATIONS'],
    reads: ['OPERATIONS', 'TASKS'],
    summary: 'Deploy, rollback, monitoring and runbook are written down.'
  }
};

export const ROLES = [
  'human',
  'coordinator',
  'architect',
  'executor',
  'reviewer',
  'verifier',
  'operator'
];

export const TASK_PRIORITIES = ['high', 'medium', 'low'];
export const TASK_PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

export const TASK_STATUSES = [
  'todo',
  'ready',
  'in_progress',
  'done',
  'canceled'
];

export const TASK_TRANSITIONS = {
  todo: ['in_progress', 'ready'],
  ready: ['in_progress'],
  in_progress: ['done', 'todo'],
  done: ['in_progress', 'todo']
};

// Old boards may still carry these statuses; they are read-only. New rows and
// transitions never produce them.
export const LEGACY_TASK_STATUSES = ['pending', 'review', 'blocked'];

export const EVIDENCE_VERDICTS = ['pass', 'fail', 'inconclusive'];
export const EVIDENCE_KINDS = ['test', 'benchmark', 'review', 'approval', 'log', 'screenshot', 'doc'];
export const EVIDENCE_LEVELS = ['asserted', 'machine', 'independent'];

export const SEVERITIES = ['pass', 'warn', 'fail', 'unavailable'];

export const EXIT_CODES = {
  OK: 0,
  USAGE: 2,
  REFUSED: 3,
  UNAVAILABLE: 4
};
