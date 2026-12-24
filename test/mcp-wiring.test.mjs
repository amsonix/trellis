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
import { addChange, resolveRecord } from '../src/core/mutations.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { completeTask } from './helpers.mjs';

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

      const fields = { title: 'Wire MCP', scope: 'scripts/m', acceptance: 'works', by: 'coordinator:kim' };
      const change = await addChange(dir, fields);
      const args = { ...fields, dir, verification: 'true', milestone: 'M1', source: 'ROADMAP#M1/exit-1' };
      const unknown = await call(client, 'trellis_task_add', { ...args, change: 'C-999' });
      assert.equal(unknown.result.isError, true);
      assert.match(unknown.result.content[0].text, /CHANGE_UNKNOWN/);
      const added = await call(client, 'trellis_task_add', { ...args, change: change.id });
      assert.equal(added.result.isError, undefined, JSON.stringify(added.result));
      const taskId = payload(added).task.id;
      assert.equal(payload(added).task.milestone, 'M1');
      assert.deepEqual(payload(added).task.source.split(',').sort(), ['CHANGE#C-001', 'ROADMAP#M1/exit-1']);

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

test('MCP passes the reviewed context proposal through the same registration checks as CLI', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-mcp-proposal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await initProject({ dir, name: 'proposal', profile: 'generic' });
  const by = 'coordinator:kim';
  for (const [gate, actor] of [
    ['G0', 'human:a'], ['G1', 'architect:b'], ['G2', 'architect:b'], ['G3', 'human:a'], ['G4', by]
  ]) await approveGate(dir, gate, { by: actor });
  await withClient({ TRELLIS_MCP_WRITE: '1', TRELLIS_MCP_TOOLSET: 'core' }, async (client) => {
    const fields = { scope: 'reports', acceptance: 'CSV export' };
    const context = await call(client, 'trellis_context', {
      dir, requirement: 'Export', proposal: true, milestone: 'M1', exit: 1, verification: 'node --test', ...fields
    });
    const { proposal } = payload(context).intake;
    const mixedRecord = await call(client, 'trellis_record_add', { dir, by, proposal, text: 'other' });
    assert.match(mixedRecord.result.content[0].text, /USAGE/);
    const recorded = await call(client, 'trellis_record_add', { dir, by, proposal });
    const decision = payload(recorded).id;
    const stored = await call(client, 'trellis_record_show', { dir, record: decision, proposal: true });
    assert.deepEqual(payload(stored).proposal, proposal);
    const inbox = async () => payload(await call(client, 'trellis_context', { dir, inbox: true, limit: 1 })).inbox;
    assert.equal((await inbox()).decisions.items[0].id, decision);
    const args = { dir, by, proposal, decision, change: 'new' };
    const pending = await call(client, 'trellis_task_add', args);
    assert.match(pending.result.content[0].text, /PROPOSAL_UNCONFIRMED/);
    await resolveRecord(dir, decision, { by: 'human:a', resolution: 'Yes', followUp: 'required' });
    assert.equal((await inbox()).followUps.items[0].id, decision);
    const mixed = await call(client, 'trellis_task_add', { ...args, force: true });
    assert.match(mixed.result.content[0].text, /USAGE/);
    const revised = await call(client, 'trellis_context', {
      dir, fromProposal: proposal, decision, edits: { P1: { scope: 'reports/api' } }
    });
    assert.equal(revised.result.isError, undefined, JSON.stringify(revised));
    const revision = payload(revised).intake.proposal;
    assert.deepEqual(revision.revision.changes[0].fields.scope, { before: ['reports'], after: ['reports/api'] });
    const wrong = await call(client, 'trellis_task_add', { ...args, proposal: revision });
    assert.match(wrong.result.content[0].text, /PROPOSAL_UNCONFIRMED/);
    const updated = await call(client, 'trellis_record_add', { dir, by, proposal: revision });
    const newDecision = payload(updated).id;
    const comparison = await call(client, 'trellis_record_show', { dir, record: decision, compareTo: newDecision });
    assert.deepEqual(payload(comparison).changes[0].fields.scope, { before: ['reports'], after: ['reports/api'] });
    await resolveRecord(dir, newDecision, { by: 'human:a', resolution: 'Narrower scope approved', followUp: 'required' });
    const alternative = await call(client, 'trellis_context', {
      dir, fromProposal: proposal, decision, edits: { P1: { scope: 'reports/ui' } }
    });
    const peer = await call(client, 'trellis_record_add', {
      dir, by, global: true, kind: 'decision', text: payload(alternative).intake.proposal.text
    });
    await resolveRecord(dir, payload(peer).id, { by: 'human:a', resolution: 'Review UI too', followUp: 'required' });
    const conflict = await call(client, 'trellis_task_add', { ...args, proposal: revision, decision: newDecision });
    assert.match(conflict.result.content[0].text, /PROPOSAL_CONFLICT/);
    const progress = async (proposal) => payload(await call(client, 'trellis_status', { dir, proposal })).proposals;
    assert.equal((await progress(decision))[0].status, 'conflict');
    assert.deepEqual((await inbox()).followUps.items[0].revision.conflictsWith, [payload(peer).id]);
    const choice = (await inbox()).followUps.items[0].commands.reconcile;
    assert.equal(choice, `trellis proposal revise ${newDecision} --reconcile --json`);
    const mixedSource = await call(client, 'trellis_context', { dir, fromProposal: revision, fromDecision: newDecision, reconcile: true });
    assert.match(mixedSource.result.content[0].text, /USAGE/);
    const chosen = await call(client, 'trellis_context', { dir, fromDecision: newDecision, reconcile: true });
    const reconciled = payload(chosen).intake.proposal;
    assert.deepEqual(reconciled.revision.reconciles, [payload(peer).id]);
    const review = await call(client, 'trellis_record_add', { dir, by, proposal: reconciled });
    const final = payload(review).id;
    await resolveRecord(dir, final, { by: 'human:a', resolution: 'API alone is sufficient', followUp: 'required' });
    const mixedBatch = await call(client, 'trellis_task_add', { ...args, fromDecision: final });
    assert.match(mixedBatch.result.content[0].text, /USAGE/);
    const result = await call(client, 'trellis_task_add', { dir, by, fromDecision: final, change: 'new' });
    assert.equal(result.result.isError, undefined, JSON.stringify(result));
    assert.deepEqual(payload(result).ids, { P1: 'T-002' });
    assert.equal(payload(result).change.id, 'C-001');
    assert.equal(payload(result).change.acceptance, 'CSV export');
    assert.equal(payload(result).changeCreated, true);
    assert.match(payload(result).nextCommand, /trellis next/);
    assert.equal((await inbox()).followUps.total, 0);
    assert.equal(payload(result).tasks[0].source, 'RECORD#R-004,RECORD#R-002,RECORD#R-001,RECORD#R-003,ROADMAP#M1/exit-1,CHANGE#C-001');
    const family = await progress('T-002');
    assert.equal(family.length, 1);
    assert.deepEqual(family[0].history.map((item) => item.id), [decision, newDecision, payload(peer).id, final]);
    assert.deepEqual(await progress('C-001'), family);
    await completeTask(dir, 'T-002');
    const preview = { dir, proposal: decision, impact: '保留 CSV 并新增 Excel 导出', scope: 'reports/api' };
    const report = payload(await call(client, 'trellis_status', preview));
    assert.deepEqual(report.proposals[0].history, family[0].history);
    assert.deepEqual(report.proposals[0].tasks.map((task) => task.id), ['T-002']);
    assert.equal(report.proposals[0].tasks[0].review.action, 'keep');
    const cli = await execFileAsync(process.execPath, [fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url)),
      'proposal', 'impact', decision, '--requirement', preview.impact, '--scope', preview.scope, '--dir', dir, '--json']);
    assert.deepEqual(report, JSON.parse(cli.stdout).data);
    assert.match(report.proposals[0].next.command, /proposal extend R-004/);
    const addExcel = { dir, extend: final, requirement: preview.impact, draftTasks: [{
      title: 'Excel', scope: 'reports/excel', exit: 1, acceptance: 'Excel download', verification: 'npm test', dependsOn: ['T-002']
    }] };
    const increment = payload(await call(client, 'trellis_context', addExcel)).intake.proposal;
    assert.deepEqual(increment.extension.keep, ['T-002']);
    assert.deepEqual(increment.extension.updates, []);
    const extension = await call(client, 'trellis_record_add', { dir, by, proposal: increment });
    const fromDecision = payload(extension).id;
    assert.equal((await inbox()).decisions.items[0].revision.extends, final);
    await resolveRecord(dir, fromDecision, { by: 'human:a', resolution: 'Keep CSV and add Excel', followUp: 'required' });
    const added = payload(await call(client, 'trellis_task_add', { dir, by, fromDecision, change: 'new' }));
    assert.deepEqual(added.ids, { P1: 'T-003' });
    assert.deepEqual(added.tasks[0].dependsOn, ['T-002']);
    assert.equal((await progress(decision))[0].progress.total, 2);
    const edit = { dir, extend: fromDecision, requirement: '验证 Excel 编码', edits: { 'T-003': { verification: 'npm run excel' } } };
    const patch = payload(await call(client, 'trellis_context', edit)).intake.proposal;
    const reviewPatch = payload(await call(client, 'trellis_record_add', { dir, by, proposal: patch }));
    await resolveRecord(dir, reviewPatch.id, { by: 'human:a', resolution: 'Update verification', followUp: 'required' });
    const edited = payload(await call(client, 'trellis_task_add', { dir, by, fromDecision: reviewPatch.id, change: added.change.id }));
    assert.equal(edited.count, 0);
    assert.equal(edited.updated[0].verification, 'npm run excel');
    for (const invalid of [{ fromDecision }, { decision }, { proposal: false }, { extend: null }]) {
      assert.equal((await call(client, 'trellis_context', { ...addExcel, ...invalid })).result.isError, true);
    }
    for (const invalid of [{ impact: 'change' }, { proposal: decision, scope: 'src' }, { proposal: decision, impact: true }]) {
      assert.equal((await call(client, 'trellis_status', { dir, ...invalid })).result.isError, true);
    }
    assert.equal((await call(client, 'trellis_status', { dir, proposal: true })).result.isError, true);
  });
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
