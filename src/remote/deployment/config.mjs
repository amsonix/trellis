import { X509Certificate,createPrivateKey } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { constants } from 'node:fs';
import { open,realpath,lstat } from 'node:fs/promises';
import { isAbsolute,join,relative,sep } from 'node:path';
import { git } from '../cluster/sample.mjs';
import { workerSettings } from '../placement.mjs';

export function centerPolicy({ localWorker,remoteWorkers,scheduler,tls }) {
  return workerSettings({ localWorker,remoteWorkers:remoteWorkers === undefined ? { enabled:!!tls } : remoteWorkers,scheduler });
}

export const remoteId = id => machineId(id) && !['auto','local','remote'].includes(id);

export function requireValid(ok) {
  if (!ok) throw new Error('REFUSED');
}

export const machineId = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id);
const privateOwner = info => info.uid === process.getuid() && !(info.mode & 0o077);

async function privateFile(file) {
  const fd = await open(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await fd.stat();
    requireValid(stat.isFile() && stat.nlink === 1 && privateOwner(stat) && stat.size <= 65536);
    return await fd.readFile('utf8');
  } finally { await fd.close(); }
}

export async function privateFolder(dir) {
  requireValid(typeof dir === 'string' && isAbsolute(dir));
  const stat = await lstat(dir);
  requireValid(stat.isDirectory() && privateOwner(stat));
  return realpath(dir);
}

function privateAddress(host) {
  if (typeof host !== 'string' || !isIPv4(host)) return false;
  const [a,b] = host.split('.').map(Number);
  return host === '127.0.0.1' || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

// The managed exercise accepts a single private CA, directly issued leaf
// certificates and distinct POSIX service directories. No ambient trust roots.
export async function configuration(file) {
  requireValid(['darwin','linux'].includes(process.platform) && Number(process.versions.node.split('.')[0]) >= 20);
  const config = JSON.parse(await privateFile(file));
  const { role,version,projectId,host,port,workerId } = config;
  const center = role === 'center';
  const names = ['role','version','projectId','host','port','keys','data',center ? 'anchor' : 'workerId'];
  const optional = center ? ['localWorker','remoteWorkers','scheduler'] : [];
  if (center) centerPolicy(config);
  requireValid(Object.keys(config).every(key => names.includes(key) || optional.includes(key)) && names.every(name => Object.hasOwn(config,name)) &&
    (center || (role === 'worker' && remoteId(workerId))) && version === 1 && machineId(projectId) &&
    privateAddress(host) && Number.isInteger(port) && port <= 65535 &&
    (port >= 1024 || (center && host === '127.0.0.1' && port === 0)));
  const folders = [];
  for (const key of center ? ['keys','data','anchor'] : ['keys','data']) {
    const folder = await privateFolder(config[key]);
    for (const prior of folders) {
      requireValid(relative(prior,folder).startsWith('..'+sep) && relative(folder,prior).startsWith('..'+sep));
    }
    config[key] = folder;
    folders.push(folder);
  }
  const tls = { minVersion:'TLSv1.3',rejectUnauthorized:true };
  for (const name of ['ca','cert','key']) tls[name] = await privateFile(join(config.keys,name+'.pem'));
  const ca = new X509Certificate(tls.ca),leaf = new X509Certificate(tls.cert);
  const current = cert => Date.parse(cert.validFrom) <= Date.now() && Date.now() < Date.parse(cert.validTo);
  requireValid(tls.ca.split('-----BEGIN CERTIFICATE-----').length === 2 && ca.ca && !leaf.ca && current(ca) && current(leaf) &&
    leaf.checkIssued(ca) && leaf.verify(ca.publicKey) && leaf.checkPrivateKey(createPrivateKey({ key:tls.key,passphrase:'' })) &&
    leaf.keyUsage?.includes('1.3.6.1.5.5.7.3.'+(center ? '1' : '2')) && (!center || leaf.checkIP(host) === host));
  const gitVersion = git(config.data,['--version']).match(/^git version ([0-9]+)[.]([0-9]+)[.]([0-9]+)/);
  requireValid(gitVersion && (+gitVersion[1] > 2 || (+gitVersion[1] === 2 && +gitVersion[2] >= 29)));
  const info = { role,version,projectId,workerId,node:process.versions.node,git:gitVersion.slice(1).join('.'),
    os:process.platform,arch:process.arch,tls:process.versions.openssl,fingerprint:leaf.fingerprint256 };
  return { ...config,tls,info };
}
