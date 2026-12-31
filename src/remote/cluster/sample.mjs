import path from 'node:path';
import { readFile,writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const projectId = 'local-demo';
export const machines = ['alpha','bravo','charlie'];
export const jobs = new Map([['T-001','alpha.txt'],['T-002','bravo.txt'],['T-003','charlie.txt']]);
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const content = id => 'Trellis sample ' + id + '\n';
export const binding = ({ leaseId,attemptId,fencingToken,workerId }) => ({ leaseId,attemptId,fencingToken,workerId });

// Identical synthetic author metadata lets the center reproduce the object
// without importing a pack, a repository path, a command or an executable.
export function git(cwd,args,input) {
  const env = { PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const role of ['AUTHOR','COMMITTER']) {
    env['GIT_'+role+'_DATE'] = '2025-01-01T00:00:00Z';
    env['GIT_'+role+'_NAME'] = 'Local fixture';
    env['GIT_'+role+'_EMAIL'] = 'fixture@example.invalid';
  }
  return execFileSync('git',args,{ cwd,env,input,stdio:'pipe',encoding:'utf8',timeout:10000 }).trim();
}

export function checks(root) {
  const base = git(root,['rev-parse','HEAD']);
  const expected = new Map();
  for (const [id,file] of jobs) {
    const blob = git(root,['hash-object','-w','--stdin'],content(id));
    const tree = git(root,['mktree'],'100644 blob '+blob+'\t'+file+'\n');
    const ref = git(root,['commit-tree',tree,'-p',base,'-m',id]);
    expected.set(ref,{ id,file });
  }
  return {
    verifyCommit(ref,parent,domains,paths) {
      const file = expected.get(ref)?.file;
      return parent === base && domains.length === 1 && domains[0] === file && paths.length === 1 && paths[0] === file &&
        git(root,['diff','--name-only',base,ref]) === file;
    },
    inspectArtifact(item,ref) {
      const expectedItem = expected.get(ref);
      if (!expectedItem || item.path !== expectedItem.file) return false;
      const bytes = content(expectedItem.id);
      return item.size === Buffer.byteLength(bytes) && item.sha256 === hash(bytes);
    },
    verifyEvidence({ taskId,commitRef,report,evidence }) {
      const [proof] = evidence;
      return expected.get(commitRef)?.id === taskId && report === 'Verified ' + taskId && evidence.length === 1 &&
        proof.kind === 'test' && proof.uri === commitRef && proof.proves === 'A1';
    }
  };
}

// The only host in this exercise writes one known file. No user commands,
// shell, model adapters, inherited model credentials or project checkout.
export async function execute({ cwd,taskPackage:{ taskId,task } }) {
  const file = jobs.get(taskId);
  if (!file || task.scope.length !== 1 || task.scope[0] !== file) throw new Error('scope');
  await writeFile(path.join(cwd,file),content(taskId),{ flag:'wx',mode:0o644 });
  git(cwd,['add','--',file]);
  git(cwd,['commit','-qm',taskId]);
  return git(cwd,['rev-parse','HEAD']);
}

export async function collect({ cwd,result:commitRef,taskPackage:task }) {
  const { taskId,attemptId,baseRef,lease } = task;
  const file = jobs.get(taskId);
  const bytes = await readFile(path.join(cwd,file));
  if (bytes.toString() !== content(taskId)) throw new Error('comparison failed');
  return { projectId:task.projectId,taskId,attemptId,baseRef,commitRef,leaseId:lease.leaseId,workerId:lease.workerId,
    fencingToken:lease.fencingToken,report:'Verified '+taskId,
    artifacts:[{ path:file,size:bytes.length,sha256:hash(bytes) }],
    evidence:[{ taskId,kind:'test',uri:commitRef,verdict:'pass',proves:'A1' }] };
}
