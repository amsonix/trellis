// DSH headless consumes one prompt per process. runProcess frames UTF-8 lines,
// bounds both pipes, and resolves only after zero exit and both pipes close.
const progress = new Set(['status', 'text', 'thinking', 'tool_call', 'tool_result']);
const approvalErrors = new Set(['APPROVAL_REJECTED', 'APPROVAL_CANCELLED', 'APPROVAL_UNAVAILABLE',
  'AUTO_REVIEW_DENIED', 'AUTO_REVIEW_FAILED']);
const sessionFormat = /^session-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function check(condition, code = 'HOST_PROTOCOL') {
  if (!condition) throw Object.assign(Error(code), { code });
}

function parse(line) {
  try { return JSON.parse(line); } catch { check(false); }
}

function environment() {
  const env = {};
  for (const key of ['DSH_HOME', 'DEEPSEEK_API_KEY']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

async function turn(ctx, input, resume) {
  check(Buffer.byteLength(input) <= 65536, 'OUTPUT_LIMIT');
  let session, output;
  const args = ['headless', '--json'];
  if (resume) args.push('--session-id', resume);
  args.push('-');
  await ctx.process({
    command: 'dsh', args, env: environment(),
    onStart(io) {
      ctx.signal.throwIfAborted();
      io.send(input);
      io.end();
    },
    async onLine(line) {
      ctx.signal.throwIfAborted();
      const event = parse(line);
      check(event && !output);
      if (!session) {
        check(event.type === 'session' && !event.truncated && typeof event.sessionId === 'string' &&
          sessionFormat.test(event.sessionId) && (!resume || event.sessionId === resume));
        session = event.sessionId;
        if (!resume) await ctx.emit('started', { verified: false });
        return;
      }
      // An unavailable approval has no live reply channel in headless mode.
      if (event.type === 'tool_result' && approvalErrors.has(event.error?.code)) {
        await ctx.emit('question', { text: 'Host approval required', needsUser: true });
        check(false, 'NEEDS_USER');
      }
      // Neither intermediate text nor tool results are commands or answers.
      if (progress.has(event.type)) return;
      check(event.type === 'final' && !event.truncated && event.sessionId === session &&
        event.reason?.kind === 'completed' && typeof event.text === 'string');
      check(Buffer.byteLength(event.text) <= 65536, 'OUTPUT_LIMIT');
      output = parse(event.text);
      check(output?.kind === 'result' || output?.kind === 'question');
    }
  });
  ctx.signal.throwIfAborted();
  check(output);
  return { session, output };
}

export async function dshAdapter(ctx) {
  // The headless CLI has no per-run model flag and no model receipt. Accept
  // only explicit use of the operator's configured route. Keep its identity
  // unknown even if the assistant supplies a model name in its answer.
  check(ctx.model === 'configured' && typeof ctx.prompt === 'string' && ctx.prompt.trim());
  const { signal, emit, maxRounds } = ctx;
  let resume, input = ctx.prompt;
  for (let round = 1; round <= maxRounds; round++) {
    signal.throwIfAborted();
    const { session, output } = await turn(ctx, input, resume);
    if (output.kind === 'result' && !output.needsUser) {
      await emit('result', { verified: false });
      return;
    }
    if (output.needsUser !== false || (output.type && output.type !== 'question')) {
      await emit('question', { text: 'Decision required', needsUser: true });
      check(false, 'NEEDS_USER');
    }
    check(round < maxRounds, 'ROUND_LIMIT');
    check(typeof output.text === 'string' && output.text.trim());
    const reply = await emit('question', { text: output.text });
    signal.throwIfAborted();
    check(reply?.kind === 'reply' && typeof reply.payload?.text === 'string' && reply.payload.text.trim());
    resume = session;
    input = reply.payload.text;
  }
  check(false, 'ROUND_LIMIT');
}
