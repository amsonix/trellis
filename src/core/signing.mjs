/**
 * Optional Ed25519 signatures for gate approvals and waivers.
 *
 * A private key comes from TRELLIS_SIGNING_KEY (PEM text or a path to a PEM
 * file); trusted public keys live in .trellis/trust.json, added by a human
 * through `trellis trust add`. Signed records are tamper-evident and `check` /
 * `doctor` verify them; unsigned records remain the asserted model.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { ROLES, STATE_DIR } from './constants.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { identityMetadata } from './identity.mjs';
import { ensureDir, nowIso, parseActor, readJson, readText, writeJson } from './util.mjs';

const TRUST_FILE = `${STATE_DIR}/trust.json`;
const SIGNING_KEY_ENV = 'TRELLIS_SIGNING_KEY';

function normalizePem(value) {
  return `${String(value ?? '').trim()}\n`;
}

function keyIdForPublicKey(publicKeyPem) {
  return crypto.createHash('sha256').update(normalizePem(publicKeyPem)).digest('hex').slice(0, 16);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === 'proof' || key === 'type' || key === 'retracted') continue;
      out[key] = canonical(value[key]);
    }
    return out;
  }
  return value;
}

function proofPayload(record) {
  return JSON.stringify(canonical(record));
}

/** Load the optional signing key; null when TRELLIS_SIGNING_KEY is unset. */
export async function loadSigningKey() {
  const source = process.env[SIGNING_KEY_ENV];
  if (!source || String(source).trim() === '') return null;
  const raw = String(source);
  let pem;
  if (raw.includes('-----BEGIN')) pem = raw;
  else {
    try {
      pem = await readText(path.resolve(raw));
    } catch (error) {
      throw new UsageError(`${SIGNING_KEY_ENV} cannot be read: ${error.message}`);
    }
  }
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(normalizePem(pem));
  } catch (error) {
    throw new UsageError(`${SIGNING_KEY_ENV} is not a valid private key: ${error.message}`);
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new UsageError(`${SIGNING_KEY_ENV} must be an Ed25519 private key`);
  }
  const publicKeyPem = normalizePem(crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }));
  return { privateKey, publicKeyPem, keyId: keyIdForPublicKey(publicKeyPem) };
}

/** Return a copy of the gate record with an Ed25519 proof attached. */
export function withProof(record, signingKey) {
  // Re-approving or re-waiving without a key must not leave an old signature
  // attached to a record whose content changed.
  const clean = { ...record };
  delete clean.proof;
  if (!signingKey) return clean;
  const value = crypto
    .sign(null, Buffer.from(proofPayload(clean), 'utf8'), signingKey.privateKey)
    .toString('base64');
  return { ...clean, proof: { alg: 'ed25519', keyId: signingKey.keyId, value } };
}

export function identityForSigning(actor, signingKey = null) {
  const identity = identityMetadata(actor);
  return signingKey ? { ...identity, mode: 'signed' } : identity;
}

function trustPath(root) {
  return path.join(root, TRUST_FILE);
}

async function readTrustedKeys(root) {
  let data;
  try {
    data = await readJson(trustPath(root));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw new RefusedError('TRUST_CORRUPT', `cannot read ${TRUST_FILE}: ${error.message}`, { file: trustPath(root) });
  }
  if (!data || !Array.isArray(data.keys)) {
    throw new RefusedError('TRUST_CORRUPT', `${TRUST_FILE} has no keys array`, { file: trustPath(root) });
  }
  return data.keys;
}

/** Trusted public keys (with performance of full PEMs; callers may redact). */
export async function listTrustedKeys(root) {
  return readTrustedKeys(root);
}

/** Add and persist a trusted Ed25519 public key for one role; humans only. */
export async function addTrustedKey(root, { role, keyPath, by } = {}) {
  if (!by) throw new UsageError('trust add needs --by human:<name>');
  const actor = parseActor(by);
  if (actor.role !== 'human') {
    throw new RefusedError('TRUST_ROLE', 'only a human may trust a signing key', { actor: actor.raw });
  }
  if (!role) throw new UsageError('trust add needs --role <role>');
  if (!ROLES.includes(role)) throw new UsageError(`--role must be one of: ${ROLES.join(', ')}`);
  if (!keyPath) throw new UsageError('trust add needs --key <public-key-file>');
  let raw;
  try {
    raw = await readText(path.resolve(root, String(keyPath)));
  } catch (error) {
    throw new UsageError(`cannot read public key ${keyPath}: ${error.message}`);
  }
  let publicKey;
  try {
    publicKey = crypto.createPublicKey(normalizePem(raw));
  } catch (error) {
    throw new UsageError(`--key is not a valid public key: ${error.message}`);
  }
  if (publicKey.asymmetricKeyType !== 'ed25519') throw new UsageError('--key must be an Ed25519 public key');
  const publicKeyPem = normalizePem(publicKey.export({ type: 'spki', format: 'pem' }));
  const keyId = keyIdForPublicKey(publicKeyPem);
  const keys = await readTrustedKeys(root);
  const existing = keys.find((entry) => entry.keyId === keyId && entry.role === role);
  if (existing) return { ...existing, duplicate: true };
  const entry = { keyId, role, publicKey: publicKeyPem, addedBy: actor.raw, addedAt: nowIso() };
  keys.push(entry);
  await ensureDir(path.dirname(trustPath(root)));
  await writeJson(trustPath(root), { schemaVersion: 1, keys });
  return entry;
}

function roleOf(actor) {
  return String(actor ?? '').split(':')[0] || null;
}

function verifyRecordProof(record, trustedKeys) {
  const proof = record?.proof;
  if (!proof) return { status: 'unsigned' };
  if (proof.alg !== 'ed25519' || !proof.keyId || !proof.value) return { status: 'invalid' };
  const role = roleOf(record.approvedBy ?? record.producedBy);
  const candidates = trustedKeys.filter((key) => key.keyId === proof.keyId && (!role || key.role === role));
  if (candidates.length === 0) return { status: 'untrusted', keyId: proof.keyId, role };
  const payload = Buffer.from(proofPayload(record), 'utf8');
  for (const candidate of candidates) {
    try {
      if (crypto.verify(null, payload, crypto.createPublicKey(candidate.publicKey), Buffer.from(proof.value, 'base64'))) {
        return { status: 'verified', keyId: proof.keyId, role };
      }
    } catch {
      // Try the next key trusted for the role.
    }
  }
  return { status: 'invalid', keyId: proof.keyId, role };
}

/**
 * Summarise the signatures on approved/waived gates and per-task G5 gates.
 * `unsigned` counts those statuses without a proof.
 */
export function signatureSummary(state, trustedKeys = [], evidence = []) {
  const records = [];
  for (const [gateId, gate] of Object.entries(state.gates ?? {})) {
    if (['passed', 'waived'].includes(gate?.status)) records.push({ name: `gate ${gateId}`, record: gate });
  }
  for (const [taskId, gate] of Object.entries(state.taskGates ?? {})) {
    if (['passed', 'waived'].includes(gate?.status)) records.push({ name: `G5 ${taskId}`, record: gate });
  }
  for (const item of evidence) {
    if (item?.proof) records.push({ name: `evidence ${item.id}`, record: item });
  }
  const summary = { signed: 0, verified: 0, invalid: [], untrusted: [], unsigned: 0 };
  for (const { name, record } of records) {
    if (!record.proof) {
      summary.unsigned += 1;
      continue;
    }
    summary.signed += 1;
    const result = verifyRecordProof(record, trustedKeys);
    if (result.status === 'verified') summary.verified += 1;
    else if (result.status === 'untrusted') summary.untrusted.push(name);
    else summary.invalid.push(name);
  }
  return summary;
}
