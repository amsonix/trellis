export function taskView(tasks, { selected, status, query = '' }) {
  const text = query.trim().toLowerCase();
  const rows = tasks.filter(t => {
    if (status && t.status !== status) return false;
    if (!text) return true;
    return [t.id, t.title, t.milestone, t.role, t.priority, t.acceptance, t.lease?.actor,
      ...(t.scope ?? []), ...(t.reports ?? []), ...(t.evidence ?? []).map(e => e.id)]
      .some(value => value?.toLowerCase().includes(text));
  });
  const current = rows.find(t => t.id === selected) ?? rows[0] ?? null;
  const downstream = current ? tasks.filter(t => t.dependsOn.includes(current.id)).map(t => t.id) : [];
  return { rows, selected: current, downstream };
}

export function inboxRows({ inbox, gate }) {
  const rows = [];
  if (gate && !gate.preview && gate.id !== 'G5') {
    rows.push({ label: gate.id + (gate.blocked ? ' blocked' : ' approval'), ids: [] });
  }
  for (const [group, title] of [['decisions','Decision'],['checks','Check'],['gaps','Gap'],['followUps','Follow-up']]) {
    for (const item of inbox[group] ?? []) {
      const label = [title, item.id, item.gate, item.code, item.record, item.artifact].filter(Boolean).join(' · ');
      rows.push({ label, ids: item.task ? [item.task] : [] });
    }
  }
  for (const conflict of inbox.leaseConflicts ?? []) {
    rows.push({ label: 'Scope conflict', ids: [conflict.id, ...conflict.heldBy], conflict: true });
  }
  if (inbox.reviews?.length) rows.push({ label: 'G5 review', ids: inbox.reviews });
  return rows;
}

export function acceptanceRows({ acceptance, criteria, evidence }) {
  if (!criteria?.items.length) return [{ text: acceptance, proofs: evidence }];
  const rows = criteria.items.map(row => ({ ...row, proofs: evidence.filter(e => e.proves.includes(row.id)) }));
  const other = evidence.filter(e => !rows.some(row => row.proofs.includes(e)));
  if (other.length) rows.push({ text: 'Other evidence', proofs: other });
  return rows;
}

export function runtimeRows(attempts, taskId, now = Date.now()) {
  return attempts.filter(row => row.taskId === taskId && row.expiresAt > now);
}
