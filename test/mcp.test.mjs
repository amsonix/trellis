import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';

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

test('the MCP server exposes the core read tools by default and never a gate approval', async () => {
  await withClient({}, async (client) => {
    const init = await client.request('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(init.result.serverInfo.name, 'trellis');
    assert.equal(init.result.protocolVersion, '2025-06-18');

    const list = await client.request('tools/list');
    const names = list.result.tools.map((tool) => tool.name);
    assert.equal(names.length, 15, 'default surface is the 15-tool core read set');
    assert.ok(names.includes('trellis_status'));
    assert.ok(names.includes('trellis_brief'));
    assert.ok(names.includes('trellis_context'));
    assert.ok(names.includes('trellis_report'));
    assert.ok(names.includes('trellis_guide'));
    assert.ok(!names.includes('trellis_export_a2a'), 'rare read tools need TRELLIS_MCP_TOOLSET=full');
    assert.ok(!names.includes('trellis_doc_list'));
    assert.ok(!names.includes('trellis_task_claim'));
    assert.ok(names.every((name) => !name.includes('gate')));

    for (const tool of list.result.tools) {
      assert.equal(tool.inputSchema.type, 'object', `${tool.name} schema type`);
      assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} additionalProperties`);
      for (const key of tool.inputSchema.required ?? []) {
        assert.ok(key in tool.inputSchema.properties, `${tool.name} requires unknown '${key}'`);
      }
    }

    // A disabled tool exists; the call is a tool failure the model can read,
    // not an unknown method, so the model stops retrying other names.
    const disabled = await call(client, 'trellis_task_claim', { task: 'T-001', by: 'executor:w1' });
    assert.equal(disabled.error, undefined);
    assert.equal(disabled.result.isError, true);
    assert.match(disabled.result.content[0].text, /TRELLIS_MCP_WRITE=1/);

    const unknown = await client.request('nope');
    assert.equal(unknown.error.code, -32601);
  });
});

test('read tools answer from the project directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-mcp-read-'));
  await initProject({ dir, name: 'demo', profile: 'generic' });
  try {
    await withClient({}, async (client) => {
      await client.request('initialize', { protocolVersion: '2025-06-18' });
      const status = await call(client, 'trellis_status', { dir });
      assert.equal(payload(status).stage, 'intake');

      const brief = await call(client, 'trellis_brief', { dir, role: 'architect' });
      assert.equal(payload(brief).gate.id, 'G0');
      const context = await call(client, 'trellis_context', { dir, role: 'executor' });
      assert.equal(payload(context).stage, 'intake');
      assert.equal(payload(context).gate.id, 'G0');
      assert.equal(payload(context).next.needsUser, true);
      const inbox = payload(await call(client, 'trellis_context', { dir, inbox: true, limit: 0 })).inbox;
      assert.equal(inbox.gate.id, 'G0');
      assert.deepEqual(inbox.gate.approvers, ['human']);
      assert.equal(inbox.gate.blocked, false);
      const request = payload(await call(client, 'trellis_context', { dir, approval: true, limit: 1 }));
      assert.equal(request.approval.id, inbox.gate.id);
      assert.equal(request.approval.actions[0].command, inbox.gate.command);
      assert.deepEqual(request.approval.artifacts, ['PROJECT']);
      const mixed = await call(client, 'trellis_context', { dir, approval: true, inbox: true });
      assert.equal(mixed.result.isError, true);
      const review = await call(client, 'trellis_context', {
        dir, requirement: 'Bootstrap', scope: 'src/feature', milestone: 'M1', limit: 1
      });
      const assessment = payload(review).intake.assessment;
      assert.deepEqual(assessment.tasks.items[0].reasons, ['text', 'scope']);
      assert.equal(assessment.milestones.items[0].id, 'M1');
      assert.equal(assessment.milestones.truncated, true);
      const proposal = await call(client, 'trellis_context', {
        dir, requirement: 'Bootstrap', proposal: true, acceptance: 'Runs offline', verification: 'npm test'
      });
      const draft = payload(proposal).intake.proposal;
      assert.equal(draft.reuse.id, 'T-001');
      assert.equal(draft.tasks[0].acceptance, 'Runs offline');
      assert.match(draft.text, /npm test/);
      const split = await call(client, 'trellis_context', {
        dir, requirement: 'Reports', proposal: true, draftTasks: [{ title: 'Data' }, { title: 'UI', dependsOn: ['P1'] }]
      });
      assert.deepEqual(payload(split).intake.proposal.tasks[1].dependsOn, ['P1']);
      assert.deepEqual(payload(split).intake.proposal.diff.dependencies, [{ task: 'P2', needs: 'P1', status: 'draft' }]);
      assert.match(payload(split).intake.proposal.text, /P2 needs P1 \[draft\]/);
      const guide = await call(client, 'trellis_guide', { topic: 'RESEARCH' });
      assert.equal(payload(guide).gate, 'G1');
      assert.match(payload(guide).text, /^# G1 Research guide/);
      const guideList = await call(client, 'trellis_guide', {});
      assert.equal(payload(guideList).guides.length, 8);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('write tools appear only with TRELLIS_MCP_WRITE=1 and claim tasks', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-mcp-write-'));
  await initProject({ dir, name: 'demo', profile: 'generic' });
  try {
    await withClient({ TRELLIS_MCP_WRITE: '1', TRELLIS_MCP_TOOLSET: 'full' }, async (client) => {
      await client.request('initialize', { protocolVersion: '2025-06-18' });
      const list = await client.request('tools/list');
      const names = list.result.tools.map((tool) => tool.name);
      assert.ok(names.includes('trellis_task_claim'));
      assert.ok(names.includes('trellis_task_add'));
      assert.ok(names.includes('trellis_task_ask'));
      assert.ok(names.includes('trellis_evidence_retract'));
      assert.ok(names.every((name) => !name.includes('gate')));

    for (const tool of list.result.tools) {
      assert.equal(tool.inputSchema.type, 'object', `${tool.name} schema type`);
      assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} additionalProperties`);
      for (const key of tool.inputSchema.required ?? []) {
        assert.ok(key in tool.inputSchema.properties, `${tool.name} requires unknown '${key}'`);
      }
    }

      const claim = await call(client, 'trellis_task_claim', { dir, task: 'T-001', by: 'executor:w1' });
      assert.equal(claim.result.isError, undefined);

      const tasks = await call(client, 'trellis_task_list', { dir });
      assert.equal(payload(tasks).tasks[0].status, 'in_progress');

      const doneReport = await call(client, 'trellis_task_report', { dir, task: 'T-001', state: 'done', by: 'executor:w1' });
      assert.equal(doneReport.result.isError, true);
      assert.match(doneReport.result.content[0].text, /task finish/);

      // The tool used to pass only run/by, so a disposition could never reach
      // the library and every finish failed.
      const finish = await call(client, 'trellis_task_finish', {
        dir, task: 'T-001', run: 'true', disposition: 'clear', by: 'executor:w1'
      });
      assert.equal(finish.result.isError, undefined, JSON.stringify(finish.result));
      const done = await call(client, 'trellis_task_list', { dir });
      assert.equal(payload(done).tasks[0].status, 'done');
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task start through MCP claims only a next candidate', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-mcp-start-'));
  await initProject({ dir, name: 'demo', profile: 'generic' });
  try {
    await withClient({ TRELLIS_MCP_WRITE: '1', TRELLIS_MCP_TOOLSET: 'full' }, async (client) => {
      await client.request('initialize', { protocolVersion: '2025-06-18' });
      const early = await call(client, 'trellis_task_start', { dir, task: 'T-001', by: 'executor:w1' });
      assert.equal(early.result.isError, true);
      assert.match(early.result.content[0].text, /TASK_NOT_IN_NEXT/);

      for (const [gate, by] of [
        ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
        ['G3', 'human:alice'], ['G4', 'coordinator:kim']
      ]) await approveGate(dir, gate, { by });

      const started = await call(client, 'trellis_task_start', { dir, task: 'T-001', by: 'executor:w1' });
      assert.equal(started.result.isError, undefined, JSON.stringify(started.result));
      assert.equal(payload(started).task.status, 'in_progress');
      assert.equal(payload(started).start.candidate.id, 'T-001');
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the default MCP toolset is core (26 tools with writes); TRELLIS_MCP_TOOLSET=full restores all 43', async () => {
  await withClient({ TRELLIS_MCP_WRITE: '1' }, async (client) => {
    const list = await client.request('tools/list');
    const names = list.result.tools.map((tool) => tool.name);
    assert.equal(names.length, 26, '15 core reads + 11 core writes with TRELLIS_MCP_WRITE=1');
    assert.ok(names.includes('trellis_status'));
    assert.ok(names.includes('trellis_next'));
    assert.ok(names.includes('trellis_context'));
    assert.ok(names.includes('trellis_guide'));
    assert.ok(names.includes('trellis_task_claim'));
    assert.ok(!names.includes('trellis_task_start'), 'task start is a convenience; claim stays the core write');
    assert.ok(!names.includes('trellis_adr_new'), 'rarely used write tools stay out of core');
    assert.ok(!names.includes('trellis_export_a2a'));
  });
  await withClient({ TRELLIS_MCP_TOOLSET: 'full', TRELLIS_MCP_WRITE: '1' }, async (client) => {
    const list = await client.request('tools/list');
    const names = list.result.tools.map((tool) => tool.name);
    assert.equal(names.length, 43);
    assert.ok(names.includes('trellis_task_start'));
    assert.ok(names.includes('trellis_export_a2a'));
    assert.ok(names.includes('trellis_adr_new'));
  });
  await withClient({ TRELLIS_MCP_TOOLSET: 'all' }, async (client) => {
    const list = await client.request('tools/list');
    assert.equal(list.result.tools.length, 23, 'all is an alias of full for reads');
  });
});
