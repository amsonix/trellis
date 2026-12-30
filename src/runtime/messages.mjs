import { randomUUID } from 'node:crypto';

// One channel per attempt. The caller binds the pipe, never the message.
export function messageChannel({ runId, attemptId, taskId }) {
  const seen = new Set();
  let pending, terminal, started = false;
  function make(kind, payload, messageId = randomUUID(), replyTo) {
    return { version: 1, runId, attemptId, taskId, messageId, kind, payload, replyTo };
  }
  function accept(message, sender = 'host') {
    const { messageId, kind, replyTo, payload } = message;
    if (message.version !== 1 || message.runId !== runId || message.attemptId !== attemptId ||
        message.taskId !== taskId || !payload || typeof payload !== 'object' || Array.isArray(payload) ||
        typeof messageId !== 'string' || !messageId.trim() || seen.has(messageId) || terminal ||
        Buffer.byteLength(JSON.stringify(message)) > 65536) throw Error('Invalid envelope');
    if (kind === 'reply') {
      if (!pending || replyTo !== pending || sender !== 'coordinator') throw Error('Unexpected reply');
      pending = null;
    } else {
      if (sender !== 'host' || replyTo != null || pending) throw Error('Unexpected sender or reply');
      if (!started && kind !== 'started') throw Error('Expected started');
      if (kind === 'started' && !started) started = true;
      else if (kind === 'question' && typeof payload.text === 'string') pending = messageId;
      else if (['result', 'failure', 'stopped'].includes(kind)) terminal = kind;
      else throw Error('Invalid event');
    }
    seen.add(messageId);
    return message;
  }
  return { make, accept, get terminal() { return terminal; } };
}
