import https from 'node:https';
import { executeWorkerTask } from '../worker.mjs';
import { serve } from './channel.mjs';
import { execute,collect,projectId } from './sample.mjs';

function post({ port,token },tls,action,data) {
  return new Promise((resolve,reject) => {
    const req = https.request({ ...tls,host:'127.0.0.1',port,agent:false,method:'POST',path:'/v1/'+projectId+'/'+action,
      headers:{ authorization:'Bearer '+token,'content-type':'application/json' }
    },res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data',chunk => { body += chunk; });
      res.on('error',reject);
      res.on('end',() => {
        try {
          const result = JSON.parse(body);
          if (res.statusCode !== 200) reject(Object.assign(new Error('refused'),{ code:result.error }));
          else resolve(result);
        } catch (error) { reject(error); }
      });
    });
    req.on('error',reject);
    req.setTimeout(15000,() => req.destroy(new Error('timeout')));
    req.end(JSON.stringify(data));
  });
}

serve(async ({ tls,workerId,repository,centerRoot,workspaceRoot }) => {
  let pack,grant;
  return { ready:workerId,async handle(action,data) {
    if (action === 'claim' && !pack) {
      const next = await post(data,tls,'claim',{ workerId });
      if (next.lease.workerId !== workerId || next.projectId !== projectId) throw new Error('identity');
      pack = next;
      grant = data;
      return { ...pack.lease,attemptId:pack.attemptId,taskId:pack.taskId };
    }
    if (action !== 'execute' || !pack || Date.now() >= pack.lease.expiresAt) throw new Error('no active package');
    const result = await executeWorkerTask({ taskPackage:pack,repository,centerRoot,workspaceRoot,execute,collect });
    return post(grant,tls,'stage',result);
  } };
});
