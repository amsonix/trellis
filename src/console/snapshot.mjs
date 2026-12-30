import { readObservations } from '../runtime/observations.mjs';
import path from 'node:path';
import { consoleView } from '../core/console-view.mjs';
import { headCommit } from '../core/git.mjs';
import { fileSha256, listDirStrict, statIfExists } from '../core/util.mjs';

// Compare content, including membership. This detects overlapping normal writes,
// not an arbitrary edit and reversal between reads (no transaction or lock).
async function manifest(root) {
  const dir = path.join(root, '.trellis');
  const locked = () => statIfExists(path.join(dir, '.lock'));
  if (await locked()) return null;
  const files = ['state.json','PROJECT.md','records.jsonl','changes.jsonl','leases.json',
    'evidence.json','evidence.jsonl','reports/index.jsonl','trust.json'];
  for (const sub of ['docs','docs/adr','evidence']) {
    for (const name of await listDirStrict(path.join(dir, sub))) {
      if (name.endsWith(sub === 'evidence' ? '.jsonl' : '.md')) files.push(path.join(sub, name));
    }
  }
  const entries = [];
  const head = await headCommit(root);
  files.sort();
  for (let i = 0; i < files.length; i += 32) {
    entries.push(...await Promise.all(files.slice(i, i + 32).map(async name => {
      try { return [name, await fileSha256(path.join(dir, name))]; }
      catch (error) { if (error.code !== 'ENOENT') throw error; return [name, null]; }
    })));
  }
  return await locked() ? null : { head, digest: JSON.stringify([head, entries]) };
}

export async function snapshot(directory, { afterRead } = {}) {
  const root = path.resolve(directory);
  const deadline = performance.now() + 2000;
  let code = 'SNAPSHOT_BUSY';
  for (let attempt = 0; attempt < 2 && performance.now() < deadline; attempt++) {
    code = 'SNAPSHOT_BUSY';
    try {
      const before = await manifest(root);
      if (!before) continue;
      const view = await consoleView(root, before.head);
      const attempts = await readObservations(root);
      await afterRead?.();
      if ((await manifest(root))?.digest !== before.digest || performance.now() >= deadline) continue;
      return { version: 1, sampledAt: new Date().toISOString(), ...view, attempts: attempts.filter(a => view.tasks.some(t => t.id === a.taskId)) };
    } catch {
      code = 'SNAPSHOT_UNAVAILABLE';
    }
  }
  throw Object.assign(new Error(code), { code });
}
