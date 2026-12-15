/**
 * Acceptance criteria may be structured: `A1: build passes; A2: tests pass`.
 * Matching evidence names the criterion with `proves: 'A1'`. Tasks without
 * labels keep the legacy free-text acceptance and are not changed.
 */
export function parseAcceptanceCriteria(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { explicit: false, items: [], error: null };
  const parts = raw.split(';').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return { explicit: false, items: [], error: null };
  let labeled = 0;
  const items = [];
  const seen = new Set();
  for (const part of parts) {
    const match = /^([Aa]\d+)\s*:\s*(.+)$/.exec(part);
    if (!match) continue;
    labeled += 1;
    const id = match[1].toUpperCase();
    if (seen.has(id)) return { explicit: false, items: [], error: 'duplicate' };
    seen.add(id);
    items.push({ id, text: match[2].trim() });
  }
  if (labeled === 0) return { explicit: false, items: [], error: null };
  if (labeled !== parts.length) return { explicit: false, items: [], error: 'mixed' };
  return { explicit: true, items, error: null };
}

/** The criterion ids named by an evidence `proves` value. */
export function parseProvesIds(proves) {
  return [...new Set(
    String(proves ?? '')
      .split(',')
      .map((part) => part.trim().toUpperCase())
      .filter((part) => /^A\d+$/.test(part))
  )];
}

/** Per-criterion coverage from the task's active evidence. */
export function acceptanceCoverage(acceptance, evidence = []) {
  const parsed = parseAcceptanceCriteria(acceptance);
  if (!parsed.explicit) return { explicit: false, items: [], covered: 0, total: 0 };
  const passes = evidence.filter((item) => !item.retracted && item.verdict === 'pass');
  const items = parsed.items.map((criterion) => {
    const proving = passes
      .filter((item) => parseProvesIds(item.proves).includes(criterion.id))
      .map((item) => item.id);
    return { ...criterion, covered: proving.length > 0, evidence: proving };
  });
  return {
    explicit: true,
    items,
    covered: items.filter((item) => item.covered).length,
    total: items.length
  };
}
