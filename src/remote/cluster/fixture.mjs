import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdir,readFile,rm,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { initProject } from '../../core/project.mjs';
import { approveGate } from '../../core/gates.mjs';
import { git,jobs,machines } from './sample.mjs';

async function certificates(dir) {
  await mkdir(dir,{ mode:0o700 });
  const openssl = (...args) => execFileSync('openssl',args,{ cwd:dir,stdio:'pipe',timeout:10000,env:{ PATH:process.env.PATH } });
  const pem = name => readFile(path.join(dir,name),'utf8');
  const keys = ['-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes'];
  openssl('req','-x509','-new',...keys,'-days','1','-subj','/CN=LocalDemoCA','-keyout','ca.key','-out','ca.crt',
    '-addext','basicConstraints=critical,CA:TRUE');
  const ca = await pem('ca.crt');
  const peers = {}, pins = {};
  for (const name of ['center',...machines]) {
    openssl('req','-new',...keys,'-keyout','peer.key','-out','req','-subj','/CN='+name);
    await writeFile(path.join(dir,'ext'),name === 'center' ? 'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' : 'extendedKeyUsage=clientAuth\n');
    openssl('x509','-req','-in','req','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-days','1','-extfile','ext','-out','peer.crt');
    const cert = await pem('peer.crt');
    peers[name] = { ca,cert,key:await pem('peer.key') };
    if (name !== 'center') pins[name] = new X509Certificate(cert).fingerprint256;
  }
  await rm(dir,{ recursive:true });
  if (new Set(Object.values(pins)).size !== machines.length) throw new Error('certificate provisioning failed');
  return { peers,pins };
}

export async function createSampleBoard(dir) {
  const root = path.join(dir,'board');
  await mkdir(root,{ mode:0o700 });
  await initProject({ dir:root,name:'Local cluster fixture',profile:'generic' });
  const board = path.join(root,'.trellis/docs/TASKS.md');
  const rows = [...jobs].map(([id,file]) => '| '+id+' | M0 | Generate '+file+' | executor | '+file+
    ' | - | A1: Verify the sample bytes | compare bytes | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2 |');
  const template = await readFile(board,'utf8');
  await writeFile(board,template.replace(/^\| T-001 .*$/m,rows.join('\n')));
  git(root,['init','-q']);
  git(root,['commit','--allow-empty','-qm','base']);
  // Fixture gates are confined to this new temporary board.
  for (const [n,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G'+n,{ by:role+':fixture' });
  }
  return root;
}

export async function fixture(dir) {
  const root = await createSampleBoard(dir);
  const mirrors = {};
  for (const name of machines) {
    mirrors[name] = path.join(dir,'mirror-'+name);
    git(dir,['clone','--quiet','--bare','--no-local',root,mirrors[name]]);
    git(mirrors[name],['remote','remove','origin']);
  }
  return { root,mirrors,directory:path.join(dir,'anchor'),...await certificates(path.join(dir,'pki')) };
}
