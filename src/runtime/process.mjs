import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

// Only trusted adapters provide command/argv and additional environment keys.
// Neither stream is logged. Transport lines can exceed the smaller v1 envelope.
export function runProcess({ command, args = [], env, onStart, onLine, onStop }, { root, attemptId, signal }) {
  signal.throwIfAborted();
  const inherited = {};
  for (const key of ['PATH', 'SystemRoot', 'ComSpec']) {
    if (process.env[key]) inherited[key] = process.env[key];
  }
  const child = spawn(command, args, {
    cwd: root, shell: false, stdio: 'pipe', windowsHide: true, detached: process.platform !== 'win32',
    env: { ...inherited, ...env, TRELLIS_SESSION: attemptId, TRELLIS_AGENT: attemptId }
  });
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder();
    let pending = '', bytes = 0, closed = false, settled = false, failure, treeKillPending = 0, treeKillConfirmed = false;
    let work = Promise.resolve();
    const timers = [];
    const io = {
      send(value) {
        if (child.stdin.destroyed || child.stdin.writableEnded) throw Error('Closed stdin');
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        if (Buffer.byteLength(text) > 65536) throw Error('Oversize input');
        child.stdin.write(text + '\n');
      },
      end() { child.stdin.end(); }
    };
    function finish(code) {
      if (settled) return;
      settled = true;
      for (const timer of timers) clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (code) reject(Object.assign(Error(code), { code }));
      else resolve();
    }
    function abort() { stop(signal.reason.code); }
    function groupAlive() {
      if (process.platform === 'win32' || !child.pid) return false;
      try { process.kill(-child.pid,0); return true; }
      catch (error) { return error.code !== 'ESRCH'; }
    }
    function confirmStopped() {
      if (!failure || !closed || settled) return;
      if (process.platform === 'win32') {
        if (treeKillPending === 0 && treeKillConfirmed) finish(failure);
      } else if (!groupAlive()) finish(failure);
    }
    function stop(code) {
      if (failure || settled) return;
      failure = code;
      // A requested interrupt or a delivered signal is not a confirmed exit.
      if (onStop) Promise.resolve().then(() => onStop(io)).catch(() => {});
      const signalTree = signal => {
        if (process.platform === 'win32') {
          treeKillPending += 1;
          const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio:'ignore', windowsHide:true });
          killer.once('error',() => { treeKillPending -= 1; child.kill(signal); confirmStopped(); });
          killer.once('close',code => {
            treeKillPending -= 1;
            if (code === 0) treeKillConfirmed = true;
            else child.kill('SIGKILL');
            confirmStopped();
          });
          return;
        }
        try { process.kill(-child.pid, signal); }
        catch (error) { if (error.code !== 'ESRCH') child.kill(signal); }
      };
      timers.push(setTimeout(() => signalTree(process.platform === 'win32' ? 'SIGKILL' : 'SIGTERM'), onStop ? 250 : 0));
      timers.push(setTimeout(() => signalTree('SIGKILL'), 750));
      timers.push(setInterval(confirmStopped,50));
      timers.push(setTimeout(() => {
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        finish('STOP_UNCONFIRMED');
      }, 2000));
      confirmStopped();
    }
    function enqueue(handler) {
      work = work.then(() => { if (!failure) return handler(); }).catch(() => stop('HOST_PROTOCOL'));
    }
    function account(chunk) {
      bytes += chunk.length;
      if (bytes > 8 * 1024 * 1024) stop('OUTPUT_LIMIT');
    }
    signal.addEventListener('abort', abort, { once: true });
    child.on('error', () => stop('HOST_START'));
    for (const stream of child.stdio) stream.on('error', () => stop('HOST_IO'));
    child.stderr.on('data', account);
    child.stdout.on('data', chunk => {
      account(chunk);
      if (failure) return;
      const lines = (pending + decoder.write(chunk)).split('\n');
      pending = lines.pop();
      if (Buffer.byteLength(pending) > 1024 * 1024) return stop('OUTPUT_LIMIT');
      for (const line of lines) {
        if (Buffer.byteLength(line) > 1024 * 1024) return stop('OUTPUT_LIMIT');
        if (line.trim()) enqueue(() => onLine(line.replace(/\r$/, ''), io));
      }
    });
    child.once('close', code => {
      closed = true;
      if (failure) return confirmStopped();
      if (code !== 0) return finish('HOST_EXIT');
      if ((pending + decoder.end()).trim()) return finish('HOST_PROTOCOL');
      work.then(() => finish(failure));
    });
    enqueue(() => onStart?.(io));
  });
}
