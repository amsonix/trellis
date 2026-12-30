// Codex app-server v2, JSON-RPC over stdio. Thread and turn IDs only live
// inside this attempt. The runtime owns process lifetime and board checks.
function requireHost(condition, code = 'HOST_PROTOCOL') {
  if (!condition) throw Object.assign(Error(code), { code });
}

function parse(text) {
  try { return JSON.parse(text); } catch { requireHost(false); }
}

const nonempty = value => typeof value === 'string' && value.trim().length > 0;

export async function codexAdapter(ctx) {
  const { model, prompt, signal, emit, maxRounds } = ctx;
  requireHost(nonempty(prompt) && nonempty(model) && Number.isInteger(maxRounds) && maxRounds > 0);
  signal.throwIfAborted();
  let sequence = 0, rounds = 0, pending, threadId, turnId, finalText, completed = false;
  const turns = new Set();
  const requests = new Set();

  function request(io, method, params) {
    requireHost(!pending);
    pending = { id: ++sequence, method };
    io.send({ ...pending, params });
  }

  function startTurn(io, text) {
    requireHost(++rounds <= maxRounds, 'ROUND_LIMIT');
    signal.throwIfAborted();
    finalText = null;
    request(io, 'turn/start', { threadId, input: [{ type: 'text', text, text_elements: [] }] });
  }

  async function pause(reason) {
    await emit('question', { text: reason, needsUser: true });
    requireHost(false, 'NEEDS_USER');
  }

  async function response(io, { id, result, error }) {
    requireHost(pending && id === pending.id && result && !error);
    const { method } = pending;
    pending = null;
    if (method === 'initialize') {
      requireHost(nonempty(result.userAgent));
      io.send({ method: 'initialized', params: {} });
      request(io, 'thread/start', { cwd: ctx.root, model, ephemeral: true });
    } else if (method === 'thread/start') {
      threadId = result.thread?.id;
      requireHost(nonempty(threadId));
      // A selected model is not a receipt. Never send task material to an
      // unexpected route, or forward arbitrary host strings as model IDs.
      const matched = result.model === model;
      await emit('started', { resolved: matched ? model : null, verified: false });
      if (!matched) return pause('Model selection changed');
      startTurn(io, prompt);
    } else {
      turnId = result.turn?.id;
      requireHost(nonempty(turnId) && !turns.has(turnId) && result.turn.status === 'inProgress');
      turns.add(turnId);
    }
  }

  async function answer(text) {
    requireHost(nonempty(text));
    const reply = await emit('question', { text });
    signal.throwIfAborted();
    requireHost(reply?.kind === 'reply' && nonempty(reply.payload?.text));
    return reply.payload.text;
  }

  async function serverRequest(io, { id, method, params }) {
    requireHost((nonempty(id) || Number.isSafeInteger(id)) && !requests.has(id));
    requests.add(id);
    if (method !== 'item/tool/requestUserInput') return pause('Host approval required');
    requireHost(turnId && params.threadId === threadId && params.turnId === turnId);
    const { questions } = params;
    requireHost(Array.isArray(questions) && questions.length > 0);
    if (questions.some(q => q.isSecret !== false)) return pause('Private input required');
    const answers = Object.create(null);
    for (const question of questions) {
      requireHost(nonempty(question.id) && nonempty(question.question) && !Object.hasOwn(answers, question.id));
      const choices = question.options?.map(option => option.label).join(' / ');
      const text = choices ? question.question + '\n' + choices : question.question;
      answers[question.id] = { answers: [await answer(text)] };
    }
    io.send({ id, result: { answers } });
  }

  async function notification(io, { method, params }) {
    // Even a retriable turn error must not cause a paid retry here.
    requireHost(method !== 'error');
    if (method === 'model/rerouted') {
      requireHost(turnId && params.threadId === threadId && params.turnId === turnId);
      return pause('Model rerouted');
    }
    if (method === 'item/completed' && params.item?.type === 'agentMessage') {
      requireHost(turnId && params.threadId === threadId && params.turnId === turnId);
      if (['commentary', 'partial_answer'].includes(params.item.phase)) return;
      requireHost(params.item.phase == null || params.item.phase === 'final_answer');
      requireHost(!finalText && nonempty(params.item.text) && Buffer.byteLength(params.item.text) <= 65536);
      finalText = params.item.text;
    }
    if (method !== 'turn/completed') return;
    requireHost(turnId && params.threadId === threadId && params.turn?.id === turnId &&
      params.turn.status === 'completed' && !params.turn.error && finalText);
    turnId = null;
    const output = parse(finalText);
    if (output?.kind === 'question') {
      if (output.needsUser !== false || (output.type && output.type !== 'question')) return pause('Decision required');
      requireHost(rounds < maxRounds, 'ROUND_LIMIT');
      startTurn(io, await answer(output.text));
      return;
    }
    if (output?.needsUser === true) return pause('Decision required');
    requireHost(output?.kind === 'result' && !output.needsUser);
    completed = true;
    io.end();
  }

  await ctx.process({
    command: 'codex', args: ['app-server', '--listen', 'stdio://'],
    env: process.env.CODEX_HOME ? { CODEX_HOME: process.env.CODEX_HOME } : {},
    onStart(io) {
      request(io, 'initialize', {
        clientInfo: { name: 'trellis', version: '1' },
        capabilities: { experimentalApi: true, requestAttestation: false }
      });
    },
    async onLine(line, io) {
      signal.throwIfAborted();
      const packet = parse(line);
      requireHost(packet && typeof packet === 'object' && !Array.isArray(packet) &&
        (packet.jsonrpc === undefined || packet.jsonrpc === '2.0'));
      if (!('method' in packet)) return response(io, packet);
      requireHost(nonempty(packet.method) && packet.params && !('result' in packet) && !('error' in packet));
      if ('id' in packet) return serverRequest(io, packet);
      await notification(io, packet);
    },
    onStop(io) {
      if (turnId) io.send({ id: ++sequence, method: 'turn/interrupt', params: { threadId, turnId } });
      else if (!completed) io.end();
    }
  });
  signal.throwIfAborted();
  requireHost(completed);
  await emit('result', { verified: false });
}
