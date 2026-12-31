import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const executable = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Usage: node scripts/desktop/worker-smoke.mjs <packaged-electron-executable>');
const resources = process.platform === 'darwin' ? resolve(dirname(executable), '../Resources') : join(dirname(executable), 'resources');
const child = join(resources, 'app.asar', 'scripts/desktop/worker-smoke-child.mjs');
const result = await new Promise((resolveResult, reject) => {
  const worker = fork(child, [], { execPath: executable, env: Object.fromEntries(['PATH','SystemRoot','WINDIR','ComSpec','TEMP','TMP','HOME'].filter(key => process.env[key]).map(key => [key, process.env[key]]).concat([['ELECTRON_RUN_AS_NODE','1']])), stdio: ['ignore', 'ignore', 'ignore', 'ipc'], timeout: 10000, windowsHide: true });
  let received;
  worker.once('message', value => { received = value; });
  worker.once('error', reject);
  worker.once('exit', (code, signal) => code === 0 ? resolveResult({ value: received, code, signal }) : reject(new Error('Packaged worker exited with code ' + code + ' signal ' + signal)));
});
assert.equal(result.value?.electronAsNode, true, 'packaged Electron did not run the IPC child as Node');
assert.match(result.value.node, /^v\d+\./);
console.log(JSON.stringify({ ok: true, executable, child, workerNode: result.value.node, exitCode: result.code }));
