import { isDeepStrictEqual } from 'node:util';
import { parseAcceptanceCriteria } from './acceptance.mjs';
import { isChangeTask } from './changes.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { isTaskId } from './tasks.mjs';
import { assertMaxLength, parseActor, sha256 } from './util.mjs';

function editFields(id, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length) {
    throw new UsageError(`${id} needs fields to update`);
  }
  const fields = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'dependsOn') {
      if (!Array.isArray(value) || value.some((ref) => typeof ref !== 'string' || !(isTaskId(ref) || /^P[1-9]\d*$/.test(ref)))) {
        throw new UsageError(`${id}.dependsOn needs task IDs or new draft keys`);
      }
      fields.dependsOn = [...new Set(value)];
      continue;
    }
    if (!['acceptance', 'verification'].includes(key)) throw new UsageError(`Cannot change ${id}.${key} in an extension`);
    if (typeof value !== 'string' || !value.trim() || /[|\r\n]/.test(value) || value.trim() === 'TBD') {
      throw new UsageError(`${id}.${key} needs a complete Markdown cell`);
    }
    fields[key] = assertMaxLength(value.trim(), key, 2000);
  }
  if (parseAcceptanceCriteria(fields.acceptance).error) throw new UsageError(`Invalid numbered acceptance for ${id}`);
  return fields;
}

// An extension references registered work without superseding its decision.
// Build the same before-image at preview and under the registration lock.
export function buildExtension(decision, edits, drafts, { records, tasks, leases, milestones }) {
  const record = records.find((item) => item.id === decision);
  const linked = tasks.filter((task) => task.status !== 'canceled' && task.source?.split(',').includes(`RECORD#${decision}`));
  if (!record?.hasProposal || record.kind !== 'decision' || record.fromTask || record.status !== 'resolved' ||
      record.followUp !== 'required' || !record.resolvedBy || parseActor(record.resolvedBy).role !== 'human' || !linked.length) {
    throw new RefusedError('PROPOSAL_UNCONFIRMED', `${decision} needs a confirmed proposal with registered, non-canceled work`);
  }
  if (!edits || typeof edits !== 'object' || Array.isArray(edits)) throw new UsageError('--edits needs an object keyed by task IDs');
  const available = new Set(tasks.filter((task) => task.status !== 'canceled').map((task) => task.id));
  for (const draft of drafts) available.add(draft.key);
  const updates = [];
  for (const [id, patch] of Object.entries(edits)) {
    const task = linked.find((item) => item.id === id);
    if (!task || !isChangeTask(task) || !['todo', 'ready'].includes(task.status)) {
      throw new RefusedError('PROPOSAL_STALE', `${id} must be a todo or ready change task directly linked to ${decision}`);
    }
    if (leases.some((lease) => lease.taskId === id)) {
      throw new RefusedError('TASK_LEASE_HELD', `${id} holds a lease. Release it before updating the task.`, { task: id });
    }
    const fields = editFields(id, patch);
    for (const ref of fields.dependsOn ?? []) {
      if (!available.has(ref) || ref === id) throw new UsageError(`${id} cannot depend on ${ref}`);
    }
    if (Object.keys(fields).every((key) => isDeepStrictEqual(fields[key], task[key]))) {
      throw new RefusedError('PROPOSAL_STALE', `${id} already has all proposed values. Check the board and regenerate the extension.`);
    }
    const { title, status, milestone, scope, source, parent, role, acceptance, verification, dependsOn } = task;
    const target = milestones.find((item) => item.id === milestone);
    const refs = source.split(',').filter((ref) => ref.startsWith(`ROADMAP#${milestone}/exit-`));
    const exits = target?.criteria.filter((item) => refs.includes(`ROADMAP#${milestone}/exit-${item.index}`)) ?? [];
    if (!exits.length || exits.length !== refs.length || target.declared === 'done' || exits.some((item) => item.checked)) {
      throw new RefusedError('PROPOSAL_STALE', `${id} needs open ROADMAP exits on ${milestone}`);
    }
    const before = { title, status, milestone, scope, source, parent, role, acceptance, verification, dependsOn };
    updates.push({ id, before, fields, exits });
  }
  const keep = linked.map((task) => task.id).filter((id) => !Object.hasOwn(edits, id));
  return { decision, hash: sha256(record.text), keep, updates };
}

export function reviewedExtension(extension) {
  if (extension === undefined) return;
  const taskId = (value) => typeof value === 'string' && isTaskId(value);
  if (typeof extension?.decision !== 'string' || typeof extension.hash !== 'string' ||
      !/^R-\d+$/.test(extension?.decision) || !/^[a-f0-9]{64}$/.test(extension.hash) ||
      !Array.isArray(extension.keep) || !extension.keep.every(taskId) || !Array.isArray(extension.updates)) {
    throw new UsageError('Malformed proposal extension');
  }
  const seen = new Set(extension.keep);
  for (const update of extension.updates) {
    if (!taskId(update?.id) || seen.has(update.id) || !Array.isArray(update.before?.scope) ||
        !Array.isArray(update.before.dependsOn) || !Array.isArray(update.exits) || !update.exits.length ||
        !isDeepStrictEqual(editFields(update.id, update.fields), update.fields)) {
      throw new UsageError('Malformed proposal update');
    }
    seen.add(update.id);
  }
  return extension;
}

export function extensionUpdates(extension, drafts, context, ids, refs) {
  const edits = Object.fromEntries(extension.updates.map(({ id, fields }) => [id, fields]));
  const live = buildExtension(extension.decision, edits, drafts, context);
  if (!isDeepStrictEqual(live, extension)) {
    throw new RefusedError('PROPOSAL_STALE', 'Registered work changed since review. Regenerate the extension for fresh confirmation.');
  }
  return live.updates.map(({ id, before, fields }) => {
    const source = [...new Set([...before.source.split(','), ...refs])].join(',');
    const patch = { ...fields, source };
    if (fields.dependsOn) patch.dependsOn = fields.dependsOn.map((ref) => ids[ref] ?? ref);
    return { id, ...patch };
  });
}
