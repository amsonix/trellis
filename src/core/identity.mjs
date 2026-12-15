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

// Which agent session produced an event. Without it an audit log cannot answer
// "did this session re-do what the last one did", which is the only way to
// prove a coordination change worked.
export function currentSession() {
  const value = process.env.TRELLIS_SESSION;
  if (!value) return null;
  const trimmed = String(value).trim();
  if (trimmed === '') return null;
  return trimmed.slice(0, 120);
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
