import { mkdtemp,rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch,serve } from '../cluster/channel.mjs';
import { requireValid } from '../deployment/config.mjs';

// One private subdirectory and a new fixed host per attempt. Removing an
// empty directory after observing exit also checks that no checkout remains.
async function isolated(pack) {
  const cwd = await mkdtemp(join(process.cwd(),'slot-'));
  const host = launch('../deployment/host',cwd);
  const timeout = setTimeout(() => host.stop('SIGKILL'),Math.min(25000,Math.max(1,pack.lease.expiresAt-Date.now())));
  try {
    let result;
    try { result = await host.call('start',pack); }
    finally {
      const exit = await host.stop();
      requireValid(exit.code === 0 && !exit.signal);
    }
    await rmdir(cwd);
    return result;
  } finally { clearTimeout(timeout); }
}

serve(async capacity => {
  let active = 0,failed = false;
  return { ready:process.pid,async handle(action,pack) {
    requireValid(action === 'execute' && !failed && active < capacity && pack.lease.expiresAt > Date.now());
    active++;
    try { return await isolated(pack); }
    catch (error) { failed = true; throw error; }
    finally { active--; }
  } };
});
