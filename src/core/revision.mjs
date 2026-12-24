import { RefusedError, UsageError } from './errors.mjs';
import { parseActor, sha256 } from './util.mjs';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Keep the original keys until every reference to a removed row has been checked.
export function editRows(base, edits, decision) {
  if (!isObject(edits)) throw new UsageError('--edits needs a JSON object keyed by original draft IDs');
  const keys = {};
  let count = 0;
  for (const { key } of base.tasks) keys[key] = edits[key] === null ? null : `P${++count}`;
  for (const [key, patch] of Object.entries(edits)) {
    if (!Object.hasOwn(keys, key)) throw new UsageError(`Unknown draft key ${key}`);
    if (patch !== null && !isObject(patch)) throw new UsageError(`${key} needs an object or null to remove it`);
  }
  if (!count) throw new UsageError('A revision must retain at least one task');
  const draftTasks = [];
  for (const { key, title, scope, acceptance, verification, dependsOn, exit } of base.tasks) {
    if (!keys[key]) continue;
    const row = { title, scope: scope.join(','), acceptance, verification, dependsOn, exit, ...edits[key] };
    if (!Array.isArray(row.dependsOn)) throw new UsageError(`${key}.dependsOn needs an array`);
    row.dependsOn = row.dependsOn.map((id) => {
      if (typeof id !== 'string' || !Object.hasOwn(keys, id)) return id;
      if (!keys[id]) throw new UsageError(`${key} still needs removed ${id}. Edit ${key}.dependsOn using original keys or []`);
      return keys[id];
    });
    draftTasks.push(row);
  }
  return { draftTasks, revision: { base, keys, decision } };
}

function globalDecision(record) {
  return record.kind === 'decision' && !record.fromTask;
}

// Only the reserved first line binds revisions in the existing text ledger.
// Quoting another proposal in the body must never supersede it.
const revisionPrefix = 'Revision of ';
const extensionPrefix = 'Extension of ';
const baseRef = ({ decision, hash }) => `${decision ? 'RECORD#' + decision : 'draft'}@sha256:${hash}`;

export function revisionHeader(bases) {
  return revisionPrefix + bases.map(baseRef).join(', ');
}

export function extensionHeader(extension) {
  return extensionPrefix + baseRef(extension);
}

function required(record) {
  return record.status === 'resolved' && record.followUp === 'required' && record.resolvedBy &&
    parseActor(record.resolvedBy).role === 'human';
}

function readHeader(text, byId, digests) {
  if (typeof text !== 'string') return null;
  const extension = text.startsWith(extensionPrefix);
  if (!extension && !text.startsWith(revisionPrefix)) return null;
  const [header, title] = text.split('\n', 2);
  if (!title?.startsWith('Draft for review: ')) return null;
  const bases = [];
  const prefix = extension ? extensionPrefix : revisionPrefix;
  for (const token of header.slice(prefix.length).split(', ')) {
    const match = /^(?:RECORD#(R-\d+)|draft)@sha256:([a-f0-9]{64})$/.exec(token);
    if (!match) return null;
    const [, decision, hash] = match;
    if (decision) {
      const base = byId.get(decision);
      if (!base) return null;
      if (!digests.has(decision)) digests.set(decision, sha256(base.text));
      if (digests.get(decision) !== hash) return null;
    }
    bases.push({ decision: decision ?? null, hash });
  }
  if (extension) {
    if (bases.length !== 1 || !bases[0].decision) return null;
    return { bases: [], extends: bases[0].decision, title };
  }
  return { bases, title };
}

function revisionHeaders(records) {
  const byId = new Map(records.filter(globalDecision).map((record) => [record.id, record]));
  const digests = new Map();
  const versions = new Map();
  for (const record of byId.values()) {
    const parsed = readHeader(record.text, byId, digests);
    if (parsed) versions.set(record.id, parsed);
  }
  return { byId, versions };
}

// Every generated revision carries the full ancestry, including versions
// reviewed only as drafts. Equal prose alone does not join two decisions.
export function proposalFamilies(records, versions) {
  const links = new Map();
  const connect = (id, other) => {
    if (!links.has(id)) links.set(id, []);
    links.get(id).push(other);
  };
  for (const [id, version] of versions) {
    if (version.extends) {
      connect(id, version.extends);
      connect(version.extends, id);
    }
    for (const base of version.bases) {
      const key = base.decision ?? baseRef(base);
      connect(id, key);
      connect(key, id);
    }
  }
  // A reconciliation can join separate branches. Traverse each group once,
  // then append decisions in ledger order, including text-only versions.
  const families = new Map();
  for (const record of records.filter(globalDecision)) {
    if (!record.hasProposal && !links.has(record.id) && !record.text.startsWith('Draft for review: ')) continue;
    if (!families.has(record.id)) {
      const members = [];
      const pending = [record.id];
      while (pending.length) {
        const key = pending.pop();
        if (families.has(key)) continue;
        families.set(key, members);
        for (const peer of links.get(key) ?? []) pending.push(peer);
      }
    }
    families.get(record.id).push(record);
  }
  for (const key of families.keys()) if (key.startsWith('draft@')) families.delete(key);
  return families;
}

export function proposalHistory(records, id) {
  const family = proposalFamilies(records, revisionHeaders(records).versions).get(id) ?? [];
  return family.map((record) => ({
    id: record.id, status: record.status, followUp: record.followUp, hasProposal: Boolean(record.hasProposal)
  }));
}

// A revision names all its ancestors. Only current, human-required versions
// compete for the same required Source. Compute this before inbox pagination.
export function revisionIndex(records, tasks) {
  const { byId, versions } = revisionHeaders(records);
  const successors = new Map();
  for (const [id, parsed] of versions) {
    parsed.supersededBy = [];
    parsed.conflictsWith = new Set();
    if (!required(byId.get(id))) continue;
    for (const { decision } of parsed.bases) {
      if (!decision) continue;
      if (!successors.has(decision)) successors.set(decision, new Set());
      successors.get(decision).add(id);
    }
  }
  const linked = new Set();
  for (const task of tasks) {
    for (const ref of (task.source ?? '').split(',')) linked.add(ref.trim());
  }
  const outstanding = (id) => !linked.has(`RECORD#${id}`);
  for (const [id, children] of successors) {
    const latest = [...children].filter((child) => !successors.has(child));
    if (!versions.has(id)) versions.set(id, { bases: [], supersededBy: [], conflictsWith: new Set() });
    versions.get(id).supersededBy = latest;
    if (latest.length < 2 || !outstanding(id) || !required(byId.get(id))) continue;
    const candidates = latest.filter(outstanding);
    for (const child of candidates) {
      const { conflictsWith } = versions.get(child);
      for (const peer of candidates) {
        if (peer !== child) conflictsWith.add(peer);
      }
    }
  }
  for (const version of versions.values()) version.conflictsWith = [...version.conflictsWith];
  return versions;
}

export function checkRevision(record, records, tasks) {
  const version = revisionIndex(records, tasks).get(record.id);
  if (!version) return;
  const { supersededBy, conflictsWith } = version;
  if (supersededBy.length) {
    throw new RefusedError('PROPOSAL_SUPERSEDED', `${record.id} was revised. Review ${supersededBy.join(', ')} before registering work`,
      { decision: record.id, revision: supersededBy.at(-1), supersededBy });
  }
  if (conflictsWith.length) {
    throw new RefusedError('PROPOSAL_CONFLICT', `${record.id} and ${conflictsWith.join(', ')} require the same earlier follow-up`,
      { decision: record.id, conflictsWith });
  }
}

function reconcileVersions(bases, records, tasks) {
  const versions = revisionIndex(records, tasks);
  const peers = versions.get(bases[0].decision)?.conflictsWith;
  if (!peers?.length) throw new UsageError('--reconcile needs a current decision with conflicting required revisions. Check context --inbox');
  const seen = new Set(bases.map(baseRef));
  const byId = new Map(records.map((record) => [record.id, record]));
  for (const decision of peers) {
    const peer = { decision, hash: sha256(byId.get(decision).text) };
    for (const ref of [peer, ...versions.get(decision).bases]) {
      if (seen.has(baseRef(ref))) continue;
      seen.add(baseRef(ref));
      bases.push(ref);
    }
  }
  return peers;
}

function changedFields(task, next) {
  const fields = {};
  for (const field of ['title', 'scope', 'acceptance', 'verification', 'source', 'exitText', 'dependsOn']) {
    const before = task?.[field] ?? null;
    const after = next?.[field] ?? null;
    if (JSON.stringify(before) !== JSON.stringify(after)) fields[field] = { before, after };
  }
  return fields;
}

// Edits retain order and may delete rows. Only the first base supplies the
// key mapping, even when a revision also settles competing decisions.
function revisionPairs(parentId, parent, child) {
  const base = child.revision?.bases[0];
  if (base?.decision !== parentId || base.hash !== sha256(parent.text)) return null;
  const pairs = [];
  let index = 0;
  for (const task of parent.tasks) {
    const key = child.revision.keys[task.key];
    const next = key === null ? null : child.tasks[index++];
    if (key !== null && (!next || next.key !== key)) return null;
    pairs.push([task, next]);
  }
  return index === child.tasks.length ? pairs : null;
}

// Extension draft keys start again at P1. An earlier P1 was already
// registered, so comparing those keys would make unrelated work look replaced.
function extensionPairs(parentId, child) {
  if (child.extension?.decision !== parentId) return null;
  const pairs = child.extension.updates.map(({ id, before, fields }) => [
    { ...before, key: id }, { ...before, ...fields, key: id }
  ]);
  for (const task of child.tasks) pairs.push([null, task]);
  return pairs;
}

function displayedTasks(proposal) {
  const rows = new Map(proposal.tasks.map((task) => [task.key, task]));
  for (const { id, before, fields } of proposal.extension?.updates ?? []) {
    rows.set(id, { ...before, ...fields, key: id });
  }
  return rows;
}

export function compareProposals(record, before, other, after) {
  const extended = extensionPairs(record.id, after) ??
    extensionPairs(other.id, before)?.map(([right, left]) => [left, right]);
  const mapped = revisionPairs(record.id, before, after) ??
    revisionPairs(other.id, after, before)?.map(([right, left]) => [left, right]);
  let pairs = extended ?? mapped;
  if (!pairs) {
    const left = displayedTasks(before);
    const right = displayedTasks(after);
    const keys = new Set([...left.keys(), ...right.keys()]);
    pairs = [...keys].map((key) => [left.get(key), right.get(key)]);
  }
  const changes = [];
  for (const [left, right] of pairs) {
    const fields = changedFields(left, right);
    if (left?.key === right?.key && !Object.keys(fields).length) continue;
    changes.push({ key: left?.key ?? right.key, newKey: right?.key ?? null, fields });
  }
  const summary = ({ id, status, followUp, resolution }, { requirement }) => ({ id, status, followUp, resolution, requirement });
  const comparedBy = extended ? 'extension' : mapped ? 'revision' : 'key';
  return { before: summary(record, before), after: summary(other, after), comparedBy, changes };
}

export function revisionDiff({ base, keys, decision, reconcile }, tasks, records, board) {
  const matches = records.filter((item) => globalDecision(item) && item.text === base.text);
  if (decision !== undefined && !matches.some((item) => item.id === decision)) {
    throw new UsageError('--decision must name a global decision for this exact base draft');
  }
  if (decision === undefined && matches.length > 1) throw new UsageError('Multiple matching decisions. Select one with --decision');
  const parent = { hash: sha256(base.text), decision: decision ?? matches[0]?.id ?? null };
  const bases = [parent, ...base.bases];
  const reconciles = reconcile ? reconcileVersions(bases, records, board) : null;
  const changes = [];
  const current = new Map(tasks.map((task) => [task.key, task]));
  const original = new Map(Object.entries(keys).map(([before, after]) => [after, before]));
  for (const task of base.tasks) {
    const key = task.key;
    const next = current.get(keys[key]);
    // A replacement may reuse a deleted prerequisite's number.
    const fields = changedFields(task, next && { ...next, dependsOn: next.dependsOn.map((id) => original.get(id) ?? id) });
    if (Object.keys(fields).length || key !== keys[key]) changes.push({ key, fields });
  }
  if (!changes.length && !reconciles) throw new UsageError('No task or ROADMAP exit changed. Edit a field or remove a draft');
  return { bases, keys, changes, ...(reconciles ? { reconciles } : {}) };
}

// These are the only revision fields used to derive Source. Each pair is
// visible in the review and checked against the live ledger under the lock.
export function reviewedBases(revision) {
  if (revision === undefined) return [];
  if (!Array.isArray(revision?.bases) || !revision.bases.length || !isObject(revision.keys) ||
      !Array.isArray(revision.changes)) throw new UsageError('Malformed proposal revision');
  const seen = new Set();
  for (const base of revision.bases) {
    if (typeof base?.hash !== 'string' || !/^[a-f0-9]{64}$/.test(base.hash) ||
        !(base.decision === null || (typeof base.decision === 'string' && /^R-\d+$/.test(base.decision)))) {
      throw new UsageError('Invalid revision base digest or decision');
    }
    if (seen.has(baseRef(base))) throw new UsageError('Duplicate revision base');
    seen.add(baseRef(base));
  }
  const { reconciles } = revision;
  if (reconciles !== undefined) {
    const ids = new Set(revision.bases.slice(1).map((base) => base.decision));
    if (!Array.isArray(reconciles) || !reconciles.length || reconciles.some((id) => !id || !ids.delete(id))) {
      throw new UsageError('Reconciled decisions must appear in the reviewed bases');
    }
  } else if (!revision.changes.length) {
    throw new UsageError('Malformed proposal revision');
  }
  return revision.bases;
}

export function carriedDecisions(bases, records) {
  const refs = [];
  for (const { hash, decision } of bases) {
    if (!decision) continue;
    const record = records.find((item) => item.id === decision);
    if (!record || !globalDecision(record) || sha256(record.text) !== hash) {
      throw new RefusedError('PROPOSAL_STALE', `${decision} does not match the reviewed base draft`);
    }
    if (record.status !== 'resolved' || !record.resolvedBy || parseActor(record.resolvedBy).role !== 'human') {
      throw new RefusedError('PROPOSAL_UNCONFIRMED', `A human must resolve the earlier decision ${decision} first`);
    }
    if (record.followUp === 'required') refs.push(`RECORD#${decision}`);
  }
  return refs;
}
