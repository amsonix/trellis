// Deterministic local substitute. Ambiguity stays a question. Candidate labels
// are matched as data, never parsed as instructions or executable patterns.
export function offlineProposal({ goal, candidates }) {
  const text = goal.trim().replace(/[。.!！]+$/u, '');
  const ids = candidates.map(c => c.id);
  const clarify = { kind: 'clarify', reason: '请指定任务编号、完整标题，或明确要求安排全部候选。' };
  const plan = taskIds => ({ kind: 'plan', taskIds, reason: '建议处理 ' + taskIds.join('、') + '，等待预览和确认。' });
  if (/审批|发布|合并代码|创建任务|远程执行|跳过授权|绕过|直接启动|自动确认/u.test(text)) {
    return { kind: 'blocked', reason: '该操作超出本机规划权限。' };
  }
  const arrange = /安排|处理|分配|执行|并行|调度/u.test(text);
  if (/不要|暂不|取消|停止|暂停|排除|除了|不执行|别执行|不处理/u.test(text)) return clarify;
  if (/[?？]$/u.test(text) || (!arrange && /进度|状态|有哪些|哪些任务|查看|查询|列出|^status$/iu.test(text))) {
    return { kind: 'answer', reason: '当前可规划 ' + ids.length + ' 项任务，编号为 ' + ids.join('、') + '。' };
  }
  if (/^(批准|同意|确认|授权|继续|开始|start|confirm)$/iu.test(text)) return clarify;
  const target = text.replace(/^(?:请|帮我)?(?:只|仅|先)?(?:安排|处理|分配|执行|调度)?(?:任务)?\s*/u, '');
  const references = target.split(/[、,，\s]+|和|与/u);
  if (references.every(id => /^T-[\da-f]+$/u.test(id))) {
    if (references.some(id => !ids.includes(id))) return { kind: 'blocked', reason: '指定任务不在当前候选中。' };
    return new Set(references).size === references.length ? plan(references) : clarify;
  }
  const matches = candidates.filter(c => c.title && (text === c.title || target === c.title));
  if (matches.length) return matches.length === 1 ? plan([matches[0].id]) : clarify;
  if (!arrange || /T-[\da-f]+/u.test(text)) return clarify;
  if (/^(?:请|帮我)?(?:只|仅|优先|先)?(?:处理|安排|分配|执行)高优先级(?:的)?任务$/u.test(text)) {
    const high = candidates.filter(c => c.priority === 'high').map(c => c.id);
    return high.length ? plan(high) : { kind: 'blocked', reason: '当前没有高优先级候选。' };
  }
  // A compound request may contain a status question and a priority hint.
  // Never broaden the selection if another clause is not understood.
  const clauses = text.split(/[，,。；;]/u).map(part => part.trim()).filter(Boolean);
  const actions = clauses.filter(part => !/^(?:查看|看看|查询|列出).*(?:进度|状态|哪些任务)$/u.test(part) &&
    !/^优先(?:处理|安排)?高优先级(?:的)?任务$/u.test(part));
  if (actions.length !== 1) return clarify;
  const action = actions[0].replace(/^(?:请|帮我)/u, '');
  const numbered = /^并行(?:处理|安排|执行)(一|两|二|三|[123])项(?:任务)?$/u.exec(action);
  if (numbered) {
    const count = ({ 一: 1, 两: 2, 二: 2, 三: 3 })[numbered[1]] ?? Number(numbered[1]);
    return ids.length === count ? plan(ids) : clarify;
  }
  const all = /^(?:并行)?(?:安排|处理|分配|执行|调度)(?:全部|所有)(?:就绪|可执行|候选)?(?:的)?(?:任务|候选)$/u;
  const parallel = /^(?:可以|能|可)并行的(?:任务)?(?:安排|处理|分配|执行)(?:一下)?$/u;
  if (all.test(action) || parallel.test(action)) return plan(ids);
  return clarify;
}
