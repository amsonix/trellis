import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { createInterface } from 'node:readline';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';

// The MCP layer is what an agent actually calls, and it had the same wiring bug
// as the CLI: `trellis_task_finish` declared no disposition and passed none, so
// every call failed while every library test passed.
process.env.TRELLIS_MCP_WRITE = '1';
process.env.TRELLIS_MCP_TOOLSET = 'full';
const { tools } = await import('../src/mcp/server.mjs');

const bin = fileURLToPath(new URL('../bin/trellis-mcp.mjs', import.meta.url));

function startClient(env = {}) {
  const child = spawn(process.execPath, [bin], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...env }
  });
  const pending = new Map();
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      waiter(message);
    }
  });
  let nextId = 1;
  function request(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      setTimeout(() => {
        if (pending.delete(id)) reject(new Error(`timeout waiting for ${method}`));
      }, 5000).unref();
    });
  }
  return { request, stop: () => child.kill() };
}

async function withClient(env, run) {
  const client = startClient(env);
  try {
    await run(client);
  } finally {
    client.stop();
  }
}

const call = (client, name, args = {}) => client.request('tools/call', { name, arguments: args });
const payload = (response) => JSON.parse(response.result.content[0].text);

test('every MCP tool reads exactly the arguments its schema declares', () => {
  assert.ok(tools.length > 30, `expected the full tool surface, got ${tools.length}`);
  for (const tool of tools) {
    const declared = Object.keys(tool.inputSchema.properties ?? {});
    const used = [...tool.run.toString().matchAll(/args\.([A-Za-z0-9_]+)/g)].map((match) => match[1]);
    for (const key of used) {
      assert.ok(declared.includes(key), `${tool.name} reads args.${key}, but the schema does not declare it`);
    }
    for (const key of declared) {
      // `dir` is consumed inside dirOf(args), which the source scan cannot see.
      assert.ok(used.includes(key) || key === 'dir', `${tool.name} declares '${key}' but never reads it`);
    }
  }
});

test('a full write lifecycle works through MCP', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-mcp-wiring-'));
  await initProject({ dir, name: 'wiring', profile: 'generic' });
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });

    await withClient({ TRELLIS_MCP_WRITE: '1' }, async (client) => {
      await client.request('initialize', { protocolVersion: '2025-06-18' });

      const added = await call(client, 'trellis_task_add', {
        dir, title: 'Wire MCP', scope: 'scripts/m', acceptance: 'works', verification: 'true', by: 'coordinator:kim'
      });
      assert.equal(added.result.isError, undefined, JSON.stringify(added.result));
      const taskId = payload(added).task.id;

      const claimed = await call(client, 'trellis_task_claim', { dir, task: taskId, by: 'executor:w1' });
      assert.equal(claimed.result.isError, undefined, JSON.stringify(claimed.result));

      const gap = await call(client, 'trellis_record_add', {
        dir, kind: 'gap', text: 'left open', from: taskId, by: 'executor:w1'
      });
      assert.equal(gap.result.isError, undefined, JSON.stringify(gap.result));

      const finished = await call(client, 'trellis_task_finish', {
        dir, task: taskId, run: 'true', disposition: 'clear', report: 'done via mcp', by: 'executor:w1'
      });
      assert.equal(finished.result.isError, undefined, JSON.stringify(finished.result));

      const shown = await call(client, 'trellis_task_show', { dir, task: taskId });
      const data = payload(shown);
      assert.equal(data.task.status, 'done');
      assert.equal(data.reports.count, 1);
      assert.ok(data.records.length >= 1);

      const search = await call(client, 'trellis_search', { dir, query: 'left open' });
      assert.equal(search.result.isError, undefined, JSON.stringify(search.result));
      assert.ok(payload(search).length >= 1);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CLI and MCP return the same card shape', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-parity-'));
  await initProject({ dir, name: 'parity', profile: 'generic' });
  try {
    const cli = (args) =>
      execFileAsync(process.execPath, [fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url)), ...args, '--dir', dir])
        .then((result) => JSON.parse(result.stdout));

    await withClient({ TRELLIS_MCP_WRITE: '1' }, async (client) => {
      await client.request('initialize', { protocolVersion: '2025-06-18' });

      const cliTasks = (await cli(['task', 'list', '--json'])).data.tasks;
      const mcpTasks = payload(await call(client, 'trellis_task_list', { dir })).tasks;
      assert.deepEqual(Object.keys(mcpTasks[0]).sort(), Object.keys(cliTasks[0]).sort(),
        'the two surfaces drifted: task cards must carry the same fields');

      const cliRecords = (await cli(['record', 'list', '--json'])).data;
      const mcpRecords = payload(await call(client, 'trellis_record_list', { dir })).items;
      if (cliRecords.length > 0) {
        assert.deepEqual(Object.keys(mcpRecords[0]).sort(), Object.keys(cliRecords[0]).sort(),
          'record cards must carry the same fields');
      }
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
