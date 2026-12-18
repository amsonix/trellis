/**
 * One definition of the `Source` reference grammar and its resolution rules.
 *
 * `TASKS.md` Source cells, `plan coverage`, `plan trace` and the gate checks all
 * ask the same question: does this reference name a real upstream node? The
 * rules live here so they cannot drift apart; callers build a snapshot from the
 * artifacts they already read and pass it in.
 *
 * This module is pure: no filesystem, no state, no clock.
 */

function parseSourceRef(ref) {
  const raw = String(ref ?? '').trim();
  if (!raw) return null;
  const match = /^([A-Z]+)#(.+)$/.exec(raw);
  if (!match) return null;
  return { raw, prefix: match[1], value: match[2].trim() };
}

export function referenceSnapshot({
  acceptanceIds = [],
  researchQuestionIds = [],
  researchFindingIds = [],
  adrIds = [],
  milestones = [],
  knownArtifacts = null
} = {}) {
  return {
    acceptanceIds: new Set(acceptanceIds),
    researchQuestionIds: new Set(researchQuestionIds),
    researchFindingIds: new Set(researchFindingIds),
    adrIds: new Set(adrIds),
    milestones: new Map(milestones.map((item) => [item.id, (item.criteria ?? []).length])),
    knownArtifacts: knownArtifacts ? new Set(knownArtifacts) : null
  };
}

/**
 * Returns `{ valid: true }` or `{ valid: false, reason }`. `reason` completes
 * the sentence `task T-001 source 'X' <reason>`.
 */
export function validateSourceRef(ref, snapshot = {}) {
  const parsed = parseSourceRef(ref);
  if (!parsed) return { valid: false, reason: 'must look like ROADMAP#M2/exit-1' };
  const { prefix, value } = parsed;

  if (prefix === 'ROADMAP') {
    const [milestoneId, criterion] = value.split('/');
    const milestone = snapshot.milestones?.get(milestoneId);
    if (milestone === undefined) {
      return { valid: false, reason: `names unknown milestone '${milestoneId}'` };
    }
    if (criterion) {
      const exit = /^exit-(\d+)$/.exec(criterion);
      if (!exit || Number(exit[1]) < 1 || Number(exit[1]) > milestone) {
        return { valid: false, reason: 'names no exit criterion' };
      }
    }
    return { valid: true };
  }

  if (prefix === 'PROJECT' && /^AC-/i.test(value)) {
    const id = value.toUpperCase();
    if (!/^AC-[1-9]\d*$/.test(id) || (snapshot.acceptanceIds && !snapshot.acceptanceIds.has(id))) {
      return { valid: false, reason: 'names no PROJECT acceptance criterion' };
    }
    return { valid: true };
  }

  if (prefix === 'RESEARCH' && /^[FQ](?:-|\d)/i.test(value)) {
    const id = value.toUpperCase();
    const known = id.startsWith('F') ? snapshot.researchFindingIds : snapshot.researchQuestionIds;
    if (!/^[FQ][1-9]\d*$/.test(id) || (known && !known.has(id))) {
      return { valid: false, reason: 'names no RESEARCH question or finding' };
    }
    return { valid: true };
  }

  if (prefix === 'ADR') {
    const id = value.toUpperCase();
    if (!/^\d{4}$/.test(id) || (snapshot.adrIds && !snapshot.adrIds.has(id))) {
      return { valid: false, reason: 'names no ADR' };
    }
    return { valid: true };
  }

  if (prefix === 'RECORD') {
    return /^R-\d+$/.test(value)
      ? { valid: true }
      : { valid: false, reason: 'names no record' };
  }

  if (prefix === 'CHANGE') {
    return /^C-\d+$/.test(value)
      ? { valid: true }
      : { valid: false, reason: 'names no change' };
  }

  if (snapshot.knownArtifacts && !snapshot.knownArtifacts.has(prefix)) {
    return { valid: false, reason: `names unknown artifact '${prefix}'` };
  }
  return { valid: true };
}
