import { createRuntimeControl } from './control.mjs';
import { runtimeNext } from './coordinator.mjs';

const root = process.cwd();
const maxConcurrency = Number(process.argv[2]);
if (!process.send || ![1,2,3].includes(maxConcurrency)) throw Error('Worker IPC required');
const control = createRuntimeControl(root,{ project:{ maxConcurrency } });
let closing, queue = Promise.resolve();
function close() {
  return closing ??= control.close().catch(() => { process.exitCode = 1; });
}
function disconnect() {
  void close();
  if (process.connected) process.disconnect();
}
process.once('disconnect',close);
process.once('SIGINT',disconnect);
process.once('SIGTERM',disconnect);

async function handle({ action,payload }) {
  if (action === 'close') return close();
  if (closing) throw Error('Worker closed');
  if (action === 'status') {
    const next = await runtimeNext(root,maxConcurrency);
    const candidates = next.kind === 'tasks' && next.source === 'ready' && !next.needsUser ? next.tasks.map(t => t.id) : [];
    return { ...control.status(),candidates };
  }
  return control.request(action,payload);
}

// Serialize control transitions. The actual run continues independently after start.
process.on('message',message => {
  queue = queue.then(async () => {
    const reply = { id:message.id };
    try { reply.value = await handle(message); }
    catch (error) { reply.error = /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'RUNTIME_REFUSED'; }
    if (process.connected) process.send(reply,err => { if (err) disconnect(); });
  });
});
