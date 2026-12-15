import path from 'node:path';
import { PROTOCOL_VERSION } from './constants.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { loadState } from './store.mjs';
import { copyTree, ensureDir, exists, nowIso, removeTree, writeText } from './util.mjs';

export async function backup(root, { out } = {}) {
  if (!out) throw new UsageError('backup needs --out <directory>');
  const target = path.resolve(out);
  if (await exists(target)) {
    throw new RefusedError('BACKUP_EXISTS', `${target} already exists; choose a new directory`, { out: target });
  }
  const state = await loadState(root);
  const source = path.join(root, '.trellis');
  await ensureDir(target);
  await copyTree(source, path.join(target, '.trellis'));
  const manifest = {
    createdAt: nowIso(),
    protocol: PROTOCOL_VERSION,
    schemaVersion: state.schemaVersion,
    project: state.project.name
  };
  await writeText(path.join(target, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { out: target, schemaVersion: state.schemaVersion, project: state.project.name };
}

export async function restore(root, { from, force = false } = {}) {
  if (!from) throw new UsageError('restore needs --from <directory>');
  const source = path.join(path.resolve(from), '.trellis');
  if (!(await exists(path.join(source, 'state.json')))) {
    throw new UsageError(`${path.resolve(from)} does not look like a Trellis backup (no .trellis/state.json)`);
  }
  const destination = path.join(root, '.trellis');
  if (await exists(destination)) {
    if (!force) {
      throw new RefusedError('RESTORE_EXISTS', `${destination} already exists; pass --force to replace it`, {
        root
      });
    }
    await removeTree(destination);
  }
  await copyTree(source, destination);
  const state = await loadState(root);
  return { root, restoredFrom: path.resolve(from), project: state.project.name };
}
