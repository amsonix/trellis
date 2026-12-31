import { constants } from 'node:fs';
import { access, open, realpath } from 'node:fs/promises';
import { delimiter, isAbsolute, join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';
import { fileSha256 } from '../../src/core/util.mjs';
import { executionRoutes } from '../../src/orchestrator/plan.mjs';
import { configuration,requireValid } from '../../src/remote/deployment/config.mjs';
import { initializeCenter,startCenter,startDemo } from '../../src/remote/deployment/center.mjs';
import { startProjectCenter } from '../../src/remote/deployment/project.mjs';
import { runWorker,waitForJob } from '../../src/remote/deployment/client.mjs';

const reply = value => console.log(JSON.stringify({ ok:value.kind !== 'blocked',...value }));
const refused = () => console.log(JSON.stringify({ ok:false,error:'REFUSED' }));
// Only operator-selected files outside the checkout supply execution policy
// and receipt summaries. A task or conversation cannot set these options.
async function privateArray(root,file) {
  requireValid(process.getuid && relative(root,await realpath(file)).startsWith('..'+sep));
  const fd = await open(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await fd.stat();
    requireValid(info.isFile() && info.uid === process.getuid() && !(info.mode & 0o077) && info.nlink === 1 && info.size <= 262144);
    const rows = JSON.parse(await fd.readFile('utf8'));
    requireValid(Array.isArray(rows));
    return rows;
  } finally { await fd.close(); }
}

async function project(directory,args) {
  requireValid(directory);
  const capacity = /^[123]$/.test(args[0]) ? Number(args.shift()) : 3;
  const files = new Map();
  for (let i=0;i<args.length;i+=2) {
    const flag = args[i];
    requireValid(['--routes','--receipts'].includes(flag) && !files.has(flag) && args[i+1]);
    files.set(flag,args[i+1]);
  }
  const root = await realpath(directory);
  const options = {};
  if (files.has('--receipts')) options.readReceipts = () => privateArray(root,files.get('--receipts'));
  if (files.has('--routes')) {
    const read = () => privateArray(root,files.get('--routes'));
    const entries = await read();
    requireValid(entries.length && entries.length <= 3);
    options.routes = entries.map(({ launcherSha256,...route }) => {
      requireValid(typeof launcherSha256 === 'string' && /^[a-f0-9]{64}$/.test(launcherSha256) &&
        Object.values(executionRoutes).some(preset => isDeepStrictEqual(route,preset)));
      return route;
    });
    // Match Runtime's first executable on the Worker's inherited PATH. Pins
    // identify operator-configured launchers, not the model actually served.
    const search = process.env.PATH.split(delimiter).filter(isAbsolute);
    options.readRoute = async host => {
      if (!isDeepStrictEqual(entries,await read())) return null;
      const index = options.routes.findIndex(route => route.host === host);
      if (index < 0) return null;
      for (const dir of search) {
        const file = join(dir,host);
        try { await access(file,constants.X_OK); } catch { continue; }
        const hash = await fileSha256(await realpath(file));
        if (entries.some(row => row.host === host && row.launcherSha256 !== hash)) return null;
        return options.routes[index];
      }
      return null;
    };
  }
  return interactive(await startProjectCenter(root,capacity,options));
}

async function main([action,file,leaseId,...extra]) {
  if (!action || action === '--help') {
    console.log('node examples/remote-deployment/main.mjs center [CONFIG] | project DIRECTORY [1-3] [--routes FILE] [--receipts FILE] | check|init|worker|wait|receipt CONFIG [LEASE_ID]');
    console.log('项目模式可输入目标、确认执行 <nonce>、暂停派发、取消运行、结果 [runId] [taskId]、status 或 quit。');
    console.log('默认离线规划。自然语言启动需用 --routes 指定项目外的私有 JSON 数组文件（权限 0600），按候选位置轮换预配置启动器。');
    console.log(JSON.stringify(Object.values(executionRoutes).map(route => ({ ...route,launcherSha256:'<SHA-256>' }))));
    console.log('--receipts 只读取脱敏回执数组，按 runId、taskId、host 和 attemptRef 关联。请提供 source、responseRef、modelSha256 和可选的 reportedModel、effort。配置和导入记录均不自动证明实际模型。');
    return;
  }
  if (action === 'project') return project(file,leaseId === undefined ? [] : [leaseId,...extra]);
  requireValid(!extra.length);
  requireValid(action === 'receipt' ? !!leaseId : leaseId === undefined);
  if (action === 'center' && file === undefined) return interactive(await startDemo());
  const config = await configuration(file);
  if (action === 'check') return reply(config.info);
  if (config.role === 'worker') {
    if (action === 'wait') return reply(await waitForJob(config));
    requireValid(action === 'worker' || action === 'receipt');
    return reply(await runWorker(config,leaseId));
  }
  if (action === 'init') {
    await initializeCenter(config);
    return reply({ initialized:true });
  }
  requireValid(action === 'center');
  return interactive(await startCenter(config));
}
async function interactive(center) {
  const input = createInterface({ input:process.stdin,terminal:false });
  const stop = () => input.close();
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  try {
    reply({ mode:center.mode,url:center.url,port:center.port,outstanding:center.outstanding,
      ...(center.mode === 'project' && { help:'可输入「有哪些任务？」「安排全部任务」或任务编号。核对预览后按 confirmCommand 确认。用「暂停派发」「取消运行」「结果 [runId] [taskId]」控制和查询，quit 退出。' }) });
    for await (const line of input) {
      if (line.trim() === 'quit') break;
      try { reply(await center.command(line)); } catch { refused(); }
    }
  } finally { input.close(); await center.close(); }
}
process.umask(0o077);
try { await main(process.argv.slice(2)); }
catch { refused(); process.exitCode = 1; }
