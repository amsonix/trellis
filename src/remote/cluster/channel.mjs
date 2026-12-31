import { fork } from 'node:child_process';

// Only the supervisor has the inherited IPC handle. Worker traffic goes over TLS.
export function serve(start) {
  if (!process.send) throw new Error('supervisor required');
  let handle;
  process.on('disconnect',() => process.exit(0));
  process.on('message',async ({ id,action,data }) => {
    try {
      let value;
      if (!handle && action === 'start') {
        const service = await start(data);
        handle = service.handle;
        value = service.ready;
      } else value = await handle(action,data);
      process.send({ id,value });
    } catch (error) { process.send({ id,error:error.code || 'CHILD_FAILED' }); }
  });
}

export function launch(name,cwd) {
  const child = fork(new URL('./'+name+'.mjs',import.meta.url),[],{
    cwd,execArgv:[],env:{ PATH:process.env.PATH },stdio:['ignore','ignore','ignore','ipc']
  });
  const pending = new Map();
  let sequence = 0;
  child.on('message',({ id,value,error }) => {
    const waiter = pending.get(id);
    if (waiter) error ? waiter.reject(new Error(error)) : waiter.resolve(value);
  });
  const fail = () => { for (const item of pending.values()) item.reject(new Error('PROCESS_LOST')); };
  child.on('error',fail);
  const closed = new Promise(resolve => {
    const finish = (code,signal) => { fail(); resolve({ code,signal }); };
    child.once('exit',finish);
    child.once('close',finish);
  });
  return {
    pid:child.pid,live:() => child.connected,
    async stop(signal) {
      if (signal && child.exitCode === null && !child.signalCode) child.kill(signal);
      else if (child.connected) child.disconnect();
      return closed;
    },
    async call(action,data) {
      const id = ++sequence;
      let timer;
      try {
        return await new Promise((resolve,reject) => {
          timer = setTimeout(() => reject(new Error('IPC_TIMEOUT')),30000);
          pending.set(id,{ resolve,reject });
          child.send({ id,action,data },err => { if (err) reject(new Error('IPC_FAILED')); });
        });
      } finally { clearTimeout(timer); pending.delete(id); }
    }
  };
}
