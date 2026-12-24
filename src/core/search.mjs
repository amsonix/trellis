import { listRecords } from './records.mjs';
import { parseTasks } from './tasks.mjs';

// SQLite FTS5 is not an option here: `node:sqlite` needs Node > 22 and its
// unicode61 tokenizer treats a whole run of Chinese as one token, so
// "破坏性" never matches "五项破坏性变更". Character bigrams are dependency
// free and survive that case. Latin runs are kept as whole words.
function tokenize(text) {
  const raw = String(text ?? '').toLowerCase();
  const tokens = [];
  const latin = raw.match(/[a-z0-9][a-z0-9_-]*/g) ?? [];
  tokens.push(...latin);
  for (const run of raw.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g) ?? []) {
    if (run.length === 1) {
      tokens.push(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i += 1) tokens.push(run.slice(i, i + 2));
  }
  return tokens;
}

const K1 = 1.2;
const B = 0.75;

export function rankDocuments(docs, query, limit = docs.length) {
  const queryTokens = [...new Set(tokenize(query))];
  if (queryTokens.length === 0) return [];
  const docTokens = docs.map((doc) => tokenize(doc.text));
  const avgLength = docTokens.reduce((sum, tokens) => sum + tokens.length, 0) / Math.max(1, docTokens.length);
  const docFreq = new Map();
  for (const token of queryTokens) {
    let count = 0;
    for (const tokens of docTokens) if (tokens.includes(token)) count += 1;
    docFreq.set(token, count);
  }
  const total = docTokens.length;
  const scored = docs.map((doc, index) => {
    const tokens = docTokens[index];
    const length = tokens.length;
    let score = 0;
    for (const token of queryTokens) {
      const freq = tokens.filter((item) => item === token).length;
      if (freq === 0) continue;
      const df = docFreq.get(token);
      const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));
      score += idf * ((freq * (K1 + 1)) / (freq + K1 * (1 - B + (B * length) / Math.max(1, avgLength))));
    }
    return { ...doc, score: Number(score.toFixed(3)) };
  });
  return scored
    .filter((doc) => doc.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id, 'en', { numeric: true }))
    .slice(0, limit);
}

export async function searchProject(root, query, { limit = 10 } = {}) {
  const records = (await listRecords(root)).map((record) => ({
    id: record.id,
    type: 'record',
    kind: record.kind,
    status: record.status,
    text: `${record.text} ${record.resolution ?? ''}`,
    title: record.text,
    resolution: record.resolution ?? null
  }));
  const { tasks } = await parseTasks(root);
  const taskDocs = tasks.map((task) => ({
    id: task.id,
    type: 'task',
    status: task.status,
    text: `${task.title} ${task.acceptance ?? ''}`,
    title: task.title,
    resolution: null
  }));
  return rankDocuments([...records, ...taskDocs], query, limit);
}
