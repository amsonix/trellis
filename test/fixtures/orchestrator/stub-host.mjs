// Serialized into a private executable. Both adapters use their actual wire
// protocols, but the only work here is a local file and two board commands.
export function offlineHost(cli, mode, marker, arrived, host, parallel) {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  const sessionId = 'session-12345678-1234-1234-1234-123456789abc';
  const send = event => console.log(JSON.stringify(event));
  const record = (event, taskId) => fs.appendFileSync(marker,
    JSON.stringify({ event, taskId, host, pid: process.pid, at: Date.now() }) + '\n');

  function work({ actor, taskId, board, workspace }) {
    record('start', taskId);
    assert.equal(board, '../../..');
    assert.equal(workspace, '.trellis/worktrees/' + taskId);
    assert.equal(require('node:path').basename(process.cwd()), taskId);
    const file = { 'T-001': 'alpha.txt', 'T-002': 'bravo.txt' }[taskId];
    assert.ok(file);
    if (mode === 'hang') return setInterval(() => {}, 1000);
    if (parallel) {
      // A sequential dispatcher cannot pass this barrier.
      fs.writeFileSync(arrived + '-' + taskId, 'ready');
      const deadline = Date.now() + 45000;
      while (!fs.existsSync(arrived + '-T-001') || !fs.existsSync(arrived + '-T-002')) {
        if (Date.now() >= deadline) throw Error('peer host did not reach barrier');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    }
    if (mode === 'fail' && taskId === 'T-001') process.exit(1);
    if (mode !== 'question') {
      const call = args => require('node:child_process').execFileSync(process.execPath,
        [cli, 'task', ...args, '--by', actor, '--dir', board], { stdio: 'pipe' });
      call(['start', taskId]);
      fs.writeFileSync(file, host + ' ' + taskId);
      if (mode !== 'no-evidence') call(['finish', taskId, '--clear', '--proves', 'A1', '--report',
        'Offline fixture ' + workspace + '/' + file, '--run', 'cd ' + workspace + ' && test -s ' + file]);
    }
    record('finish', taskId);
    const text = JSON.stringify(mode === 'question' ? { kind: 'question', needsUser: true } : { kind: 'result' });
    if (host === 'dsh') return send({ type: 'final', sessionId, reason: { kind: 'completed' }, text });
    send({ method: 'item/completed', params: { threadId: 'thread', turnId: 'turn', item: { type: 'agentMessage', text } } });
    send({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } } });
  }

  if (host === 'dsh') {
    assert.equal(process.argv[2], 'headless');
    send({ type: 'session', sessionId });
    work(JSON.parse(fs.readFileSync(0, 'utf8')));
    return;
  }
  assert.equal(process.argv[2], 'app-server');
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { id, method, params } = JSON.parse(line);
    if (method === 'initialize') send({ id, result: { userAgent: 'fixture' } });
    if (method === 'thread/start') {
      assert.equal(params.model, 'gpt-6.3-astra');
      send({ id, result: { thread: { id: 'thread' }, model: params.model } });
    }
    if (method === 'turn/start') {
      send({ id, result: { turn: { id: 'turn', status: 'inProgress' } } });
      work(JSON.parse(params.input[0].text));
    }
  });
}
