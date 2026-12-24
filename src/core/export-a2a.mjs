/**
 * Read-only A2A view of the task board.
 *
 * Trellis keeps six statuses; A2A has a smaller task lifecycle. The mapping is
 * lossy on purpose — the Trellis status, scope and dependencies are preserved
 * under `metadata.trellis` so nothing is hidden by the projection.
 */
import { parseTasks } from './tasks.mjs';
import { listEvidence } from './evidence.mjs';
import { listRecords } from './records.mjs';
import { leaseStatus } from './lease.mjs';
import { computeStage, firstUnsatisfiedProjectGate, gateStatus, staleGates } from './gates.mjs';
import { GATE_DEFS } from './constants.mjs';
import { nowIso } from './util.mjs';

export const A2A_STATES = {
  todo: 'submitted',
  ready: 'submitted',
  in_progress: 'working',
  review: 'working',
  pending: 'input-required',
  blocked: 'input-required',
  done: 'completed',
  canceled: 'canceled'
};

export function mapTaskState(status) {
  return A2A_STATES[status] ?? 'submitted';
}

// The same operational strings the CLI surfaces use, derived from the row so a
// runtime that speaks A2A does not have to reconstruct them.
function taskCommands(task) {
  const role = task.role || 'executor';
  return {
    show: `trellis task show ${task.id} --context`,
    start: `trellis task start ${task.id} --by ${role}:<name>`,
    claim: `trellis task claim ${task.id} --by ${role}:<name>`,
    finish: `trellis task finish ${task.id} --run "${task.verification}" --clear --by ${role}:<name>`
  };
}

export async function exportA2A(root, { state } = {}) {
  if (!state) throw new TypeError('exportA2A needs the loaded state');
  const { tasks } = await parseTasks(root);
  const byTask = new Map();
  for (const record of await listEvidence(root)) {
    if (!byTask.has(record.taskId)) byTask.set(record.taskId, []);
    byTask.get(record.taskId).push(record);
  }
  const records = await listRecords(root);
  const held = await leaseStatus(root);
  const leasesByTask = new Map(held.map((lease) => [lease.taskId, lease]));
  const stale = await staleGates(root, state);
  const gateId = firstUnsatisfiedProjectGate(state, stale);
  const count = (status) => tasks.filter((task) => task.status === status).length;
  return {
    kind: 'a2a.tasks',
    version: 1,
    contextId: state.project.name,
    generatedAt: nowIso(),
    // A compact projection of the same facts `trellis context` reads. It is
    // derived on every call, not stored, and the full detail stays in Trellis.
    context: {
      stage: computeStage(state, tasks, stale),
      gate: gateId
        ? {
            id: gateId,
            title: GATE_DEFS[gateId]?.title ?? gateId,
            status: gateStatus(state.gates?.[gateId]),
            ...(stale.some((item) => item.gate === gateId) ? { stale: true } : {})
          }
        : null,
      tasks: {
        total: tasks.length,
        todo: count('todo'),
        ready: count('ready'),
        inProgress: count('in_progress'),
        done: count('done'),
        canceled: count('canceled')
      },
      records: { open: records.filter((record) => record.status === 'open').length },
      leases: { held: held.length }
    },
    tasks: tasks.map((task) => ({
      id: task.id,
      contextId: state.project.name,
      status: { state: mapTaskState(task.status) },
      ...(leasesByTask.has(task.id)
        ? {
            leases: [{
              id: leasesByTask.get(task.id).id,
              actor: leasesByTask.get(task.id).actor,
              domains: leasesByTask.get(task.id).domains,
              heartbeatAt: leasesByTask.get(task.id).heartbeatAt ?? null
            }]
          }
        : {}),
      artifacts: (byTask.get(task.id) ?? []).map((record) => ({
        artifactId: record.id,
        name: record.uri,
        parts: [
          {
            kind: 'text',
            text: `${record.kind}: ${record.verdict}${record.retracted ? ' (retracted)' : ''}${record.note ? ` — ${record.note}` : ''}`
          }
        ]
      })),
      metadata: {
        trellis: {
          status: task.status,
          role: task.role,
          milestone: task.milestone,
          scope: task.scope,
          dependsOn: task.dependsOn,
          acceptance: task.acceptance,
          verification: task.verification,
          commands: taskCommands(task)
        }
      }
    }))
  };
}
