import { mkdtemp,mkdir,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { executeWorkerTask } from '../worker.mjs';
import { execute,collect,git } from '../cluster/sample.mjs';
import { serve } from '../cluster/channel.mjs';

// Independent deterministic seed. No network, keys or board path in this
// process. The only IPC payload is the scheduler's minimal task package.
serve(async taskPackage => {
  const dir = await mkdtemp(join(process.cwd(),'attempt-'));
  const repository = join(dir,'seed');
  try {
    await mkdir(repository,{ mode:0o700 });
    git(repository,['init','-q']);
    git(repository,['commit','--allow-empty','-qm','base']);
    if (git(repository,['rev-parse','HEAD']) !== taskPackage.baseRef) throw new Error('wrong seed');
    const ready = await executeWorkerTask({ taskPackage,repository,workspaceRoot:join(dir,'checkout'),
      centerRoot:join(dir,'unmounted'),execute,collect });
    return { ready };
  } finally { await rm(dir,{ recursive:true,force:true }); }
});
