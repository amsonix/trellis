import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

export function normalizeAsarFiles(text) {
  return text.split(/\r?\n/).filter(Boolean).map(file => '/' + file.replaceAll('\\','/').replace(/^\/+/,''));
}

export function assertPackagedEntries(files) {
  for (const expected of ['/desktop/main.mjs', '/desktop/preload.cjs', '/src/remote/deployment/project.mjs', '/src/runtime/project-worker-child.mjs', '/src/remote/panel-assets/index.html', '/src/remote/panel-assets/panel.mjs', '/src/remote/panel-assets/panel.css']) assert(files.includes(expected), 'packaged application is missing ' + expected);
  for (const forbidden of ['/.trellis/', '/.scratch/', '/node_modules/', '/test/']) assert(!files.some(file => file.startsWith(forbidden)), 'unexpected packaged development content ' + forbidden);
}

export async function removeInstallerSmokeDirectory(path, { remove = rm, attempts = 10, retryDelay = 250 } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await remove(path, { recursive:true, force:true });
      return;
    } catch (error) {
      const transient = ['EBUSY', 'EPERM', 'EMFILE', 'ENFILE'].includes(error?.code);
      if (!transient || attempt >= attempts) throw error;
      await delay(retryDelay);
    }
  }
}
