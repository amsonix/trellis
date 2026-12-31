import { timingSafeEqual } from 'node:crypto';
import { appendAudit, loadState, saveState } from '../core/store.mjs';
import { withLock } from '../core/lock.mjs';
import { runCommand } from './run.mjs';

const same = (a,b) => {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left,right);
};
const text = value => typeof value === 'string' && value.length <= 4096 ? value : '';

export function createRuntimeControl(root, { project } = {}) {
  let preview = null, current = null, previewing = false, completion;
  const state = { phase:'idle', runId:null, tasks:[], scopes:[], pause:null, result:null };

  async function audit(action, outcome, details = {}) {
    await withLock(root, async () => {
      const ledger = await loadState(root);
      appendAudit(ledger, `runtime.control.${action}`, 'operator:local', {
        outcome, runId:state.runId, taskIds:state.tasks.slice(0,64), scope:state.scopes.slice(0,64),
        ...state.plan, ...details
      });
      await saveState(root,ledger);
    });
  }

  async function request(action, payload = {}) {
    let outcome = 'refused';
    try {
      let result;
      if (action === 'preview') {
        if (current || previewing || state.phase === 'unknown') throw Error('Runtime unavailable');
        preview = null;
        // A center review can shorten, never extend, the Runtime ticket lifetime.
        const { previewDigest, expiresAt } = payload;
        if (previewDigest !== undefined || expiresAt !== undefined) {
          if (!project || typeof previewDigest !== 'string' || !/^[a-f0-9]{64}$/.test(previewDigest) ||
              !Number.isSafeInteger(expiresAt)) throw Error('Invalid review');
          if (expiresAt <= Date.now()) throw Object.assign(Error('Review expired'),{ code:'CONFIRMATION_EXPIRED' });
        }
        previewing = true;
        const options = { assign:text(payload.assign), 'max-rounds':payload.maxRounds, 'timeout-ms':payload.timeoutMs, json:true };
        try { result = await runCommand(root,options,{ project }); }
        finally { previewing = false; }
        if (result.phase !== 'preview' || !result.confirmation || !result.assignments.length) throw Error('No authorized candidate assignments to preview');
        const { assignments, maxRounds, timeoutMs, planDigest } = result;
        preview = { assign:options.assign, maxRounds, timeoutMs, confirmation:result.confirmation,
          tasks:assignments.map(item => item.taskId), expiresAt };
        state.plan = {
          planDigest, maxRounds, timeoutMs, ...result.project, ...(previewDigest && { previewDigest }),
          assignments:assignments.map(({taskId,host,requested}) => ({taskId,host,requested}))
        };
        state.result = null;
        state.phase = 'preview';
        state.tasks = [...preview.tasks];
        state.scopes = result.assignments.map(item => ({taskId:item.taskId, scope:item.writeDomains}));
        state.runId = null;
        outcome = 'previewed';
        return result;
      }
      if (action === 'start') {
        const confirmation = text(payload.confirmation);
        if (!preview || state.phase !== 'preview' || !same(confirmation,preview.confirmation)) throw Error('No matching unconsumed preview');
        if (current) throw Error('A runtime run is already active');
        const selected = preview;
        preview = null;
        if (selected.expiresAt !== undefined && Date.now() >= selected.expiresAt) {
          state.phase = 'failed';
          state.result = { error:'CONFIRMATION_EXPIRED' };
          throw Object.assign(Error('Review expired'),{ code:'CONFIRMATION_EXPIRED' });
        }
        const aborter = new AbortController();
        current = aborter;
        state.phase = 'starting';
        state.tasks = [...selected.tasks];
        state.result = null;
        let readyResolve;
        const ready = new Promise(resolve => { readyResolve = resolve; });
        const run = runCommand(root,{ assign:selected.assign, 'max-rounds':selected.maxRounds, 'timeout-ms':selected.timeoutMs, authorize:confirmation, json:true },{
          project, signal:aborter.signal,
          onControl:controls => { state.pause = controls.pause; state.runId = controls.runId ?? null; state.phase = 'running'; readyResolve(); }
        }).then(value => { state.result = value; state.phase = value.phase; return value; })
          .catch(error => { state.phase = aborter.signal.aborted ? 'unknown' : 'failed'; state.result = { error:error.code ?? 'RUNTIME_FAILED' }; return state.result; })
          .finally(() => { state.pause = null; current = null; });
        completion = run;
        await Promise.race([ready,run]);
        if (!state.runId) throw Object.assign(Error('Start refused'),{code:state.result?.error});
        outcome = 'started';
        return { phase:state.phase, runId:state.runId, tasks:[...state.tasks] };
      }
      if (action === 'pause') {
        if (state.phase !== 'running' || typeof state.pause !== 'function' || payload.runId !== state.runId) throw Error('No matching active run');
        state.pause();
        state.phase = 'pausing';
        outcome = 'pause-requested';
        return { phase:state.phase, runId:state.runId };
      }
      if (action === 'cancel') {
        if (!current || !['running','pausing'].includes(state.phase) || !state.runId || payload.runId !== state.runId) throw Error('No matching active run');
        current.abort(Object.assign(Error('Canceled from local console'),{ code:'CANCELED' }));
        outcome = 'cancel-requested';
        state.phase = 'canceling';
        return { phase:state.phase, runId:state.runId };
      }
      if (action === 'status') {
        return { phase:state.phase, runId:state.runId, tasks:[...state.tasks], result:state.result };
      }
      throw Error('Unknown runtime control action');
    } catch (error) {
      outcome = 'refused';
      throw error;
    } finally {
      const requestedRunId = typeof payload.runId === 'string' && /^run-[a-f0-9]{16}$/.test(payload.runId) ? payload.runId : null;
      await audit(action,outcome,{ requestedRunId });
    }
  }
  return {
    request,
    async close() {
      preview = null;
      if (current && !current.signal.aborted) {
        if (state.runId) await request('cancel',{ runId:state.runId });
        else current.abort();
      }
      await completion;
      if (state.phase === 'unknown') throw Object.assign(Error('Stop unconfirmed'),{ code:'STOP_UNCONFIRMED' });
    },
    status:() => ({ phase:state.phase, runId:state.runId, tasks:[...state.tasks], result:state.result }),
    note:(action,outcome,details) => audit(action,outcome,details)
  };
}
