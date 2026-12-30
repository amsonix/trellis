import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { snapshot } from './snapshot.mjs';
import { loadState } from '../core/store.mjs';
import { UnavailableError } from '../core/errors.mjs';

const HOST = '127.0.0.1';
const files = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/app.js', 'app.mjs'], ['/view.mjs', 'view.mjs'], ['/style.css', 'style.css']
]);
const types = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript' };
function send(res, status, body, type = 'application/json') {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': type + '; charset=utf-8', 'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
  });
  res.end(text);
}

function trusted(req, expected) {
  const { host, origin, 'sec-fetch-site': site } = req.headersDistinct;
  return host?.length === 1 && host[0] === expected &&
    (!origin || (origin.length === 1 && origin[0] === 'http://' + expected)) &&
    (!site || (site.length === 1 && ['same-origin', 'none'].includes(site[0])));
}

function createConsoleServer(root) {
  // Share even a timed-out read until it settles, never queue further scans.
  let reading;
  async function sample() {
    reading ??= snapshot(root).finally(() => { reading = null; });
    let timer;
    const budget = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(Error(), { code: 'SNAPSHOT_TIMEOUT' })), 2000);
    });
    try { return await Promise.race([reading, budget]); }
    finally { clearTimeout(timer); }
  }
  const server = http.createServer(async (req, res) => {
    try {
      if (!trusted(req, HOST + ':' + server.address().port)) return send(res, 403, { error: 'UNTRUSTED_ORIGIN' });
      if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, { error: 'READ_ONLY' });
      if (req.url === '/api/v1/snapshot') {
        if (req.headers['x-trellis-console'] !== '1') return send(res, 403, { error: 'CONSOLE_HEADER_REQUIRED' });
        return send(res, 200, await sample());
      }
      const file = files.get(req.url);
      if (!file) return send(res, 404, { error: 'NOT_FOUND' });
      const body = await readFile(new URL(file, import.meta.url), 'utf8');
      send(res, 200, body, types[path.extname(file)]);
    } catch (error) {
      const busy = ['SNAPSHOT_BUSY', 'SNAPSHOT_TIMEOUT'].includes(error.code);
      send(res, busy ? 503 : 500, { error: busy ? error.code : 'SNAPSHOT_UNAVAILABLE' });
    }
  });
  return server;
}

export async function startConsole({ root, port = 0 } = {}) {
  const absolute = path.resolve(root);
  try { await loadState(absolute); }
  catch { throw new UnavailableError('no protocol state readable, check --dir and .trellis/state.json'); }
  const server = createConsoleServer(absolute);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  return { server, host: HOST, port: address.port, url: 'http://' + HOST + ':' + address.port };
}
