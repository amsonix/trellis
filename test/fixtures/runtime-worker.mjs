// Standalone child process. Only exercise the isolated board passed by the test.
import { createInterface } from 'node:readline';
import { readFile, writeFile } from 'node:fs/promises';
import { startTask, finishTask, askTask } from '../../src/core/mutations.mjs';
import { readTaskReport } from '../../src/core/reports.mjs';

async function worker(mode) {
  const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const { runId, attemptId, taskId, actor, upstream } = await read();
  const root = process.cwd();
  const send = (kind, messageId, payload = {}) => process.stdout.write(JSON.stringify({
    version: 1, runId, attemptId, taskId, kind, messageId, payload
  }) + '\n');
  if (process.env.TRELLIS_SESSION !== attemptId || process.env.RUNTIME_TEST_CREDENTIAL) throw Error('environment');
  const { task } = await startTask(root, taskId, { by: actor });
  send('started', 'start');
  if (mode === 'flood') return process.stdout.write('x'.repeat(2 ** 21));
  if (mode === 'crash') { process.exitCode = 4; return; }
  if (mode === 'hang') {
    process.on('SIGTERM', () => { send('result', 'late'); process.exit(0); });
    await new Promise(() => {});
  }
  if (mode === 'decision') await askTask(root, taskId, { by: actor, question: 'Fixture human decision?' });
  if (mode === 'ask' || mode === 'decision') {
    send('question', 'q1', { type: mode, text: 'fixture-sensitive-question' });
    const reply = await read();
    if (reply.replyTo !== 'q1' || reply.kind !== 'reply' || reply.payload.text !== 'proceed') throw Error('wrong reply');
  }
  if (mode !== 'empty') {
    const [file] = task.scope;
    let value = taskId === 'T-001' ? [2, 3] : 4;
    if (taskId === 'T-003') {
      const [pair, factor] = await Promise.all(upstream.map(async ({ reportId }) => {
        const report = await readTaskReport(root, reportId);
        return JSON.parse(await readFile(report.text, 'utf8'));
      }));
      value = pair.reduce((sum, n) => sum + n, 0) * factor;
    }
    await writeFile(file, JSON.stringify(value));
    await finishTask(root, taskId, {
      by: actor, run: task.verification, disposition: 'clear', report: mode === 'no-report' ? null : file
    });
  }
  send('result', 'result', { secret: 'fixture-host-secret', session: 'fixture-session', verified: true });
}

if (process.argv[2] === '--runtime-worker') {
  try { await worker(process.argv[3]); } finally { process.stdin.unref(); }
}
