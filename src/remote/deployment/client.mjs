import https from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { launch } from '../cluster/channel.mjs';
import { requireValid } from './config.mjs';

function post({ host,port,tls,projectId },action,body,token) {
  return new Promise((resolve,reject) => {
    const req = https.request({ ...tls,host,port,path:'/v1/'+projectId+'/'+action,method:'POST',agent:false,
      signal:AbortSignal.timeout(20000),headers:{ 'content-type':'application/json',...(token ? { authorization:'Bearer '+token } : {}) }
    },res => {
      res.on('error',reject);
      let raw = '';
      res.setEncoding('utf8');
      res.on('data',part => {
        raw += part;
        if (Buffer.byteLength(raw) > 32768) res.destroy(new Error('oversize response'));
      });
      res.on('end',() => {
        try { requireValid(res.statusCode === 200); resolve(JSON.parse(raw)); }
        catch (error) { reject(error); }
      });
    });
    req.on('error',reject);
    req.end(JSON.stringify(body));
  });
}

// Only advertise availability. One explicit offer ends polling, even on error.
export async function waitForJob(config) {
  for (;;) {
    const { offered } = await post(config,'presence',{ workerId:config.workerId });
    if (offered === true) return runWorker(config);
    requireValid(offered === false);
    await delay(2000);
  }
}

export async function runWorker(config,leaseId) {
  const { workerId,projectId,data } = config;
  const { token } = await post(config,'session',{ workerId,leaseId });
  requireValid(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token));
  if (leaseId) {
    const { state,board } = await post(config,'receipt',{ workerId },token);
    return { state,board };
  }
  const pack = await post(config,'claim',{ workerId },token);
  requireValid(pack.projectId === projectId && pack.lease.workerId === workerId && pack.lease.expiresAt > Date.now());
  const host = launch('../deployment/host',data);
  let submission;
  try { submission = await host.call('start',pack); }
  finally {
    const exit = await host.stop();
    requireValid(exit.code === 0 && !exit.signal);
  }
  requireValid(pack.lease.expiresAt > Date.now());
  const result = await post(config,'stage',submission,token);
  requireValid(result.state === 'staged' && result.workerId === workerId && result.leaseId === pack.lease.leaseId &&
    result.attemptId === pack.attemptId && result.taskId === pack.taskId);
  return { state:'staged',workerId,taskId:pack.taskId,leaseId:pack.lease.leaseId,attemptId:pack.attemptId };
}
