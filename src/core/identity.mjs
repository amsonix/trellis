import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Attribution, not authentication.
 *
 * `TRELLIS_AGENT` lets a runtime name the process behind an action (a subagent
 * id, a worker name). It is recorded on leases, evidence and audit entries so a
 * reviewer can see who did what; it is NOT a credential and never grants access.
 */
export function currentAgent() {
  const value = process.env.TRELLIS_AGENT;
  if (!value) return null;
  const trimmed = String(value).trim();
  if (trimmed === '') return null;
  return trimmed.slice(0, 120);
}

// Embedded CLI calls can overlap. Pointers use the full session id while audit
// and evidence retain their existing length limit.
const sessions = new AsyncLocalStorage();

export function withSession(session, operation) {
  return sessions.run(session?.trim() || process.env.TRELLIS_SESSION?.trim() || null, operation);
}

export function sessionId() {
  const local = sessions.getStore();
  if (local !== undefined) return local;
  return process.env.TRELLIS_SESSION?.trim() || null;
}

// Which agent session produced an event. Without it an audit log cannot answer
// "did this session re-do what the last one did", which is the only way to
// prove a coordination change worked.
export function currentSession() {
  return sessionId()?.slice(0, 120) ?? null;
}

/** What the ledger can say about an actor today: the name is self-declared. */
function currentOsUser() {
  const value = process.env.USER ?? process.env.USERNAME ?? null;
  return value ? String(value).slice(0, 120) : null;
}

export function identityMetadata(actor) {
  return {
    mode: 'asserted',
    principal: actor.raw,
    osUser: currentOsUser(),
    agent: currentAgent(),
    session: currentSession()
  };
}
