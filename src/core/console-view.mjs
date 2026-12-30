import { consoleInputs } from './project.mjs';
import { acceptanceCoverage, parseProvesIds } from './acceptance.mjs';
import { listTaskReports } from './reports.mjs';
import { isSafeDomain } from './util.mjs';

function index(items, key) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item[key])) groups.set(item[key], []);
    groups.get(item[key]).push(item);
  }
  return groups;
}

// Only display identifiers and selected board prose. Never send log lines,
// verification commands, report bodies, identity metadata or evidence URIs.
export async function consoleView(root, head) {
  const { brief, next, inbox, reviews, tasks, leases, counts, gates, evidence } = await consoleInputs(root, head);
  const reports = index(await listTaskReports(root), 'taskId');
  const proofs = index(evidence, 'taskId');
  const holders = new Map(leases.map(l => [l.taskId, { actor: l.actor, domains: l.domains.filter(isSafeDomain) }]));
  const children = index(tasks, 'parent');
  const records = group => group.items.map(({ id, fromTask, code, blocksG6 }) => ({ id, task: fromTask, code, blocksG6 }));
  const gate = brief.gate;
  const view = {
    project: brief.project, stage: brief.stage, counts,
    gates: Object.values(gates).map(({ id, title, status, stale }) => ({ id, title, status, stale })),
    gate: gate && { id: gate.id, status: gate.status, task: gate.task, preview: gate.preview, blocked: gate.blocked },
    next: { kind: next.kind, needsUser: next.needsUser, source: next.source, tasksTotal: next.tasksTotal,
      tasks: next.tasks?.map(t => t.id) ?? [], truncated: next.truncated,
      reason: next.checks?.find(c => ['fail','unavailable'].includes(c.severity))?.code ?? next.attention?.[0]?.code },
    inbox: {
      reviews, decisions: records(inbox.decisions), gaps: records(inbox.gaps), followUps: records(inbox.followUps),
      checks: [...(inbox.gate?.blockers.items ?? []), ...inbox.checks.items].map(
        ({ code, severity, task, gate, artifact, record }) => ({ code, severity, task, gate, artifact, record })),
      leaseConflicts: inbox.leaseConflicts.items.map(({ id, heldBy }) => ({ id, heldBy }))
    },
    tasks: tasks.map(({ id, title, role, priority, status, milestone, scope, parent, dependsOn, acceptance }) => {
      const items = proofs.get(id) ?? [];
      return {
        id, title, role, priority, status, milestone, scope: scope.filter(isSafeDomain), parent, dependsOn,
        children: (children.get(id) ?? []).map(t => t.id), lease: holders.get(id) ?? null,
        reports: (reports.get(id) ?? []).map(r => r.id), acceptance, criteria: acceptanceCoverage(acceptance, items),
        evidence: items.map(item => ({ id: item.id, proves: parseProvesIds(item.proves),
          verdict: item.retracted ? 'retracted' : item.verdict, stale: Boolean(item.commit && head && item.commit !== head) }))
      };
    })
  };
  // Defense in depth for accidental paths and common credentials in user prose.
  return JSON.parse(JSON.stringify(view, (_, value) => typeof value === 'string' ? value
    .replaceAll(root, '[project]')
    .replace(/(?:[A-Za-z]:[\/\\]|\/(?:Users|home|private|tmp)\/)[^\s,;]+/gi, '[path]')
    .replace(/(?:\b(?:[\w-]*(?:api[_-]?key|token|secret|password))\s*[:=]\s*|Bearer\s+|\bsk-)[^\s,;]+/gi, '[redacted]') : value));
}
