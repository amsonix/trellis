import { startLocalCluster } from '../src/remote/cluster/supervisor.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--check','--panel'].includes(args[0])) {
  console.log('Usage: node examples/local-cluster.mjs --check | --panel');
  if (args.length && (args.length !== 1 || args[0] !== '--help')) process.exitCode = 2;
} else {
  let stop;
  const stopped = new Promise(resolve => { stop = resolve; });
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
  let cluster;
  try {
    const exercise = args[0] === '--check';
    cluster = await startLocalCluster({ exercise });
    if (exercise) console.log(JSON.stringify(await cluster.check()));
    else {
      console.log('Local sample cluster: '+cluster.url+' (Ctrl+C to stop)');
      await stopped;
    }
  } catch (error) {
    const code = error.code || error.message;
    console.error('Cluster check failed',/^[A-Z0-9_]+$/.test(code) ? code : 'CHECK_FAILED');
    process.exitCode = 1;
  } finally { await cluster?.close(); }
}
