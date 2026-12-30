import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startConsole } from '../src/console/server.mjs';
import { cleanup, makeProject, write } from './helpers.mjs';

const api = '/api/v1/snapshot';
const marker = { 'X-Trellis-Console': '1' };
function request(port, urlPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('Console binds IPv4 loopback and serves only same-origin read routes', async t => {
  const root = await makeProject();
  t.after(() => cleanup(root));
  const { server, port, url } = await startConsole({ root });
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.equal(server.address().address, '127.0.0.1');
  const page = await request(port, '/');
  assert.equal(page.status, 200);
  assert.match(page.body, /Trellis Console/);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  const data = await request(port, api, { ...marker, Origin: url });
  assert.equal(data.status, 200);
  assert.equal(JSON.parse(data.body).version, 1);
  assert.equal(data.headers['cache-control'], 'no-store');
  assert.equal(data.headers['access-control-allow-origin'], undefined);
  for (const headers of [{}, { ...marker, Host: 'evil.test' }, { ...marker, Origin: 'null' },
    { ...marker, Origin: [url, url] }, { ...marker, 'Sec-Fetch-Site': 'cross-site' },
    { ...marker, Origin: 'http://evil.test' }, { ...marker, 'X-Trellis-Console': ['1','1'] }]) {
    assert.equal((await request(port, api, headers)).status, 403);
  }
  for (const route of ['/missing', '/../../package.json', api + '?dir=..']) {
    assert.equal((await request(port, route)).status, 404);
  }
  for (const method of ['PUT','POST','DELETE','OPTIONS']) assert.equal((await request(port, api, {}, method)).status, 405);
  await write(root, '.trellis/.lock', 'busy');
  assert.equal((await request(port, api, marker)).status, 503);
});

test('an uninitialized directory fails without creating files', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'trellis-ui-'));
  t.after(() => cleanup(dir));
  await assert.rejects(startConsole({ root: dir }), /no protocol state/);
  assert.deepEqual(await readdir(dir), []);
});

test('CLI ui accepts a project and rejects malformed ports before listening', async t => {
  const root = await makeProject();
  t.after(() => cleanup(root));
  for (const port of ['0junk', '65536', '1.2']) {
    const { status, stderr } = spawnSync(process.execPath, ['bin/trellis.mjs','ui', root, '--port',port], {timeout:3000, encoding:'utf8'});
    assert.ok(status > 0);
    assert.match(stderr, /--port/);
  }
  const child = spawn(process.execPath, ['bin/trellis.mjs','ui','--dir',root,'--port','0','--json']);
  t.after(() => child.kill());
  const [body] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) });
  const { data } = JSON.parse(body);
  assert.equal((await request(data.port, api, marker)).status, 200);
  const closed = once(child, 'close');
  child.kill();
  await closed;
});
