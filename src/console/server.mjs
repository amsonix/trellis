import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { snapshot } from './snapshot.mjs';
import { loadState } from '../core/store.mjs';
import { UnavailableError } from '../core/errors.mjs';
import { createRuntimeControl } from '../runtime/control.mjs';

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
  const control = createRuntimeControl(root);
  let nonce = randomBytes(32).toString('hex');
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
      const expectedHost = HOST + ':' + server.address().port;
      if (!trusted(req, expectedHost)) {
        if (req.url?.startsWith('/api/v1/control/')) await control.note('request','refused',{ reason:'UNTRUSTED_ORIGIN' });
        return send(res, 403, { error: 'UNTRUSTED_ORIGIN' });
      }
      if (req.url === '/api/v1/control/session' && ['GET','HEAD'].includes(req.method)) {
        if (req.headers['x-trellis-console'] !== '1') return send(res,403,{error:'CONSOLE_HEADER_REQUIRED'});
        return send(res,200,{version:1,csrfNonce:nonce});
      }
      if (req.url === '/api/v1/control/status' && ['GET','HEAD'].includes(req.method)) {
        if (req.headers['x-trellis-console'] !== '1') return send(res,403,{error:'CONSOLE_HEADER_REQUIRED'});
        return send(res,200,await control.status());
      }
      const controlMatch = /^\/api\/v1\/control\/(preview|start|pause|cancel)$/.exec(req.url ?? '');
      if (controlMatch) {
        const csrf = req.headers['x-trellis-console-csrf'];
        const origin = req.headers.origin;
        const expectedOrigin = 'http://' + expectedHost;
        if (req.method !== 'POST' || origin !== expectedOrigin || req.headers['x-trellis-console'] !== '1' ||
            typeof csrf !== 'string' || Buffer.byteLength(csrf) !== Buffer.byteLength(nonce) ||
            !timingSafeEqual(Buffer.from(csrf),Buffer.from(nonce))) {
          await control.note(controlMatch[1],'refused',{reason:'CONTROL_REQUEST_REJECTED'});
          return send(res,403,{error:'CONTROL_REQUEST_REJECTED'});
        }
        nonce = randomBytes(32).toString('hex');
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 16384) {
            res.setHeader('x-trellis-console-csrf',nonce);
            await control.note(controlMatch[1],'refused',{reason:'BODY_TOO_LARGE'});
            return send(res,413,{error:'BODY_TOO_LARGE'});
          }
        }
        let payload;
        try { payload = body ? JSON.parse(body) : {}; }
        catch {
          res.setHeader('x-trellis-console-csrf',nonce);
          await control.note(controlMatch[1],'refused',{reason:'INVALID_JSON'});
          return send(res,400,{error:'INVALID_JSON'});
        }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          res.setHeader('x-trellis-console-csrf',nonce);
          await control.note(controlMatch[1],'refused',{reason:'INVALID_PAYLOAD'});
          return send(res,400,{error:'INVALID_PAYLOAD'});
        }
        res.setHeader('x-trellis-console-csrf',nonce);
        try { return send(res,200,await control.request(controlMatch[1],payload)); }
        catch (error) { return send(res,403,{error:error.code ?? 'CONTROL_REFUSED'}); }
      }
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
