import { RefusedError } from '../core/errors.mjs';

const id = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value);
const record = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

function validate(ok) {
  if (!ok) throw new RefusedError('WORKER_POLICY_INVALID', 'invalid worker settings, placement request or inventory');
}

function fields(value, names) {
  validate(record(value) && Object.keys(value).every(name => names.includes(name)));
}

// Only the three policy sections of a center configuration belong here.
// Turning off the local worker never implicitly enables remote access.
export function workerSettings(settings = {}) {
  fields(settings, ['localWorker', 'remoteWorkers', 'scheduler']);
  const { localWorker = {}, remoteWorkers = {}, scheduler = {} } = settings;
  fields(localWorker, ['enabled', 'maxConcurrency']);
  fields(remoteWorkers, ['enabled']);
  fields(scheduler, ['preferLocal']);
  const { enabled: localEnabled = true, maxConcurrency = 3 } = localWorker;
  const { enabled: remoteEnabled = false } = remoteWorkers;
  const { preferLocal = true } = scheduler;
  validate([localEnabled, remoteEnabled, preferLocal].every(flag => typeof flag === 'boolean'));
  validate(Number.isInteger(maxConcurrency) && maxConcurrency >= 1 && maxConcurrency <= 3);
  return { localEnabled, remoteEnabled, maxConcurrency, preferLocal };
}

// The center supplies its authorized inventory and still has to reserve the
// selected worker atomically. An explicit target never falls back to auto.
export function selectWorker(workers, options = {}) {
  fields(options, ['target', 'capability', 'preferLocal']);
  const { target = 'auto', capability = 'synthetic', preferLocal = true } = options;
  validate(Array.isArray(workers) && id(target) && id(capability) && typeof preferLocal === 'boolean');
  const seen = new Set();
  const eligible = [];
  for (const worker of workers) {
    validate(record(worker));
    const { workerId, online, load, capacity, capabilities } = worker;
    validate(id(workerId) && !['auto', 'remote'].includes(workerId) && !seen.has(workerId));
    seen.add(workerId);
    validate(typeof online === 'boolean' && Array.isArray(capabilities) && capabilities.every(id));
    validate(Number.isSafeInteger(load) && load >= 0 && Number.isSafeInteger(capacity) && capacity >= 0);
    validate(workerId !== 'local' || capacity <= 3);
    if (!online || load >= capacity || !capabilities.includes(capability)) continue;
    if (target === 'remote' && workerId === 'local') continue;
    if (target !== 'auto' && target !== 'remote' && workerId !== target) continue;
    eligible.push(worker);
  }
  if (!eligible.length) throw new RefusedError('WORKER_UNAVAILABLE', 'no matching online worker has available capacity');
  if (target === 'auto' && preferLocal && eligible.some(w => w.workerId === 'local')) return 'local';
  // Compare utilization across different capacities. A stable identifier tie
  // break keeps a preview independent of registration order.
  return eligible.reduce((best, next) => {
    const load = next.load / next.capacity;
    const current = best.load / best.capacity;
    if (load < current || (load === current && next.workerId < best.workerId)) return next;
    return best;
  }).workerId;
}
