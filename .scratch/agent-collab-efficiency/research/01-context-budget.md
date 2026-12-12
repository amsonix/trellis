# 01 — 单次工具返回的上下文预算

> 票据：`issues/01-context-budget.md`
> 调研时间：2026-12-12
> 方法：只采信一手来源（厂商官方文档、源码、PR、规范、论文原始数据、事故复盘）。二手博客与第三方包 README 一律不作为证据，仅在第 7 节标注为"未证实"。
> 结论面向行动：每条给出可执行选择，附置信度与推翻条件。

---

## 0. 决策摘要（先读这一节）

### D1 — 单次工具返回的"显著降级"点

**结论：不存在"开始降级"的阈值，只有三个有据可查的操作性红线。**

| 红线 | 数值 | 依据 | 含义 |
|---|---|---|---|
| 开始变贵 | **10,000 tokens** | Claude Code 固定警告线；Gemini CLI 把默认截断阈值定成 40,000 字符并明说"≈10K tokens，能舒服装进上下文窗口" | 超过它，harness 自己会认为这次返回在浪费预算 |
| 主流硬上限 | **25,000 tokens** | Anthropic 官方默认值 | 超过它，harness 把结果落盘并把内容从对话里换成一个文件路径 |
| 多数模型掉一半 | **32,000 tokens** | NoLiMa：13 个模型中 11 个在 32K 掉到短上下文基线的 50% 以下；RULER：17 个模型只有一半在 32K 维持合格表现 | 超过它，检索类任务的正确率不再可信 |

**置信度：25K 与 32K 为高**（前者是 Anthropic 文档明示的默认值，后者是两篇独立论文的摘要结论）；**10K 为中高**——它不是某一家明示的"降级阈值"，而是两个独立厂商决策的收敛点（Claude Code 的固定警告线 + Gemini 把 40,000 字符自行换算成"~10K tokens"后选作默认值）。收敛本身是强证据，但比单一明示值弱一档。

### D2 — 按 token、按行还是按字段计

**结论：按 token 记账，按字段截断，按字符/字节设后备闸；永远不要按行。**

三条各自的一手证据：

1. **行是唯一被厂商主动删除的单位。** Gemini CLI 的 [`refactor: simplify tool output truncation to single config`](https://github.com/google-gemini/gemini-cli/pull/18446)（2026-02-06 合并）把三个配置项合并成一个，明确 *"Removed `enableToolOutputTruncation` and `truncateToolOutputLines` settings"*、*"Removed `lines` field from `ToolOutputTruncatedEvent` telemetry"*，并把默认阈值 **从 4,000,000 字符砍到 40,000 字符**（100×）。行数作为单位被判定失败。
2. **按字段截断才能保住载荷的可用性。** 同一实现的 [`normalizeFunctionResponse`](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/context/truncation.ts) 不截断整个 JSON blob，而是逐个截断 response 对象里超长的字符串值，注释写明 *"we truncate individual string values that are large. This preserves the schema keys (stdout, stderr, etc)"*。
3. **字符/字节是并行成立的第二本账。** Claude Code 同时用两把尺子：token（25,000 上限、10,000 警告）**和**字符（>50,000 字符无论 token 多少都落盘；Bash 内联 ~30,000 字符；超过 ~11,000 字符的错误结果只保留前 5,000 + 后 5,000）。两把尺子哪把先响哪把生效。

**置信度：高**（源码与官方文档直接可读）。

### D3 — Trellis 每条读命令的硬预算

**结论：三级预算 + 五级降级阶梯 + 强制元数据。全部读命令硬上限 10,000 tokens（≈30,000–40,000 ASCII 字符），绝对值永不越过 25,000 tokens。**

| 级别 | token | ASCII 字符 | 适用 |
|---|---|---|---|
| 目标 | 2,000 | ~6,000 | 大多数命令的默认返回值 |
| 硬上限 | 10,000 | ~30,000–40,000 | 任何读命令超此必须降级 |
| 绝对禁越 | 25,000 | — | 越过即被 host 落盘，内容等于丢失 |

按命令的具体数值见第 4 节，降级次序见第 5 节。

**置信度：中**。数值是类比推导（10K 对齐 Google 的默认值与 Anthropic 的警告线），**未经 Trellis 自身实测**。推翻条件见第 8 节。

### D4 — 真正的瓶颈不是体积

**结论：per-call 体积是次要因子；turn 数才是主因子。Trellis 的首要改造目标应是"一条命令答完一个问题"，其次才是"把返回压小"。**

一篇对 600 条公开编码 agent 轨迹（SWE-agent 与 OpenHands 两个 scaffold、两个模型）的实测（[TurnCost, arXiv:2610.15093](https://arxiv.org/abs/2610.15093)）给出：

- 观测（observation）的**中位数只有 118–286 tokens**，第 90 百分位 749–1,258 tokens。
- **turn 数解释了轨迹成本方差的 84%，平均观测大小只解释 4%**。
- 最贵的轨迹是 turn 最多的，而不是观测最大的。

**置信度：中**（单一论文、单一数据源、作者自陈"未证明能在保持成功率不变的前提下减少 turn"）。但它足以否定"把预算当成唯一杠杆"的直觉。

### D5 — 降级方式

**结论：落盘 + 返回指针 + 带指引，优先于摘要，摘要优先于分页，分页优先于截断；静默截断被所有一手来源否定。**

决定性数据在同一篇 TurnCost 论文（§5.8）：56,164 次观测中截断只触发 518 次（0.92%）。**带恢复指引**的截断之后，下一步动作为"收窄查询"的比例是 **76.9%**；**只给一个截断标记**时只有 **44.0%**；没有任何 agent 原样重跑同一命令。差别就在那句指引上。

**置信度：中高**（有量化对比，但来自单一轨迹语料）。

---

## 1. 单次返回多大开始显著降低成功率

### 1.1 没有阈值，是梯度

Anthropic 自己的表述最准确，出自 [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)：

> "These factors create a **performance gradient rather than a hard cliff**: models remain highly capable at longer contexts but may show reduced precision for information retrieval and long-range reasoning compared to their performance on shorter contexts."

同文定义 "context rot"：*"as the number of tokens in the context window increases, the model's ability to accurately recall information from that context decreases"*，并给出机制解释——注意力是有限的"attention budget"，transformer 的 n² 关系使每个新 token 都在消耗它。

这不是营销措辞，有可复现的测量。Chroma 的 [Context Rot 技术报告](https://research.trychroma.com/context-rot)（2025-07，18 个模型，含 GPT-4.1、Claude 4 家族、Gemini 2.5、Qwen3）的设计前提就是**把任务难度固定、只改输入长度**，结论是：

> "Across all experiments, model performance consistently degrades with increasing input length."

最有说服力的是 Repeated Words 任务——复制一串重复词，天然难度为零。即便如此，Claude Opus 4 在 2,500 词附近开始出现"先评论再决定是否执行"的行为，Gemini 家族在 500–750 词就开始产生输入里不存在的随机词，Qwen3-8B 在 5,000 词开始跑偏。**任务简单到不可能失败时，长度本身仍然造成失败。**

对 Trellis 的直接含义：不要期待"只要装得进窗口就没问题"。mote 的 `TASKS.md` 是 4.41 MB，按 4 字符/token 与 3.03 字符/token 两端估算为 **1.10M–1.46M tokens**。这不是"读得慢"，这是任何模型的窗口都装不下，且远超所有被测模型的失效区间。

### 1.2 32K 是"多数模型掉一半"的那条线

两篇独立论文在同一个数量级上给出了拐点：

- **NoLiMa**（[arXiv:2502.05167](https://arxiv.org/abs/2502.05167)）：把 needle 与问题之间的字面重叠去掉，迫使模型做潜在关联。*"At 32K, for instance, 11 models drop below 50% of their strong short-length baselines. Even GPT-4o ... experiences a reduction from an almost-perfect baseline of 99.3% to 69.7%."*
- **RULER**（[arXiv:2404.06654](https://arxiv.org/abs/2404.06654)，17 个长上下文模型、13 类任务）：*"Despite achieving nearly perfect accuracy in the vanilla NIAH test, almost all models exhibit large performance drops as the context length increases. While these models all claim context sizes of 32K tokens or greater, only half of them can maintain satisfactory performance at the length of 32K."*

注意两篇都强调同一件事：**vanilla NIAH（字面匹配）几乎测不出问题**。也就是说，"我把文档塞进去、模型能背出某一句话"不是有效性证据；真实任务需要的是非字面检索与多跳，那正是最先崩的部分。

**32K 的适用边界**：这两篇测的是检索类任务，不是 coding agent 的工具载荷。把它当作"单次返回的绝对上限"是保守用法，但它已经比厂商默认值（25K）更宽，所以在本议题上不构成约束——**约束来自 25K 与 10K，不是 32K**。

### 1.3 真正的红线来自 harness，不是模型

模型能力是一条平滑曲线，但**harness 的截断是阶跃的**。厂商实际部署的数字：

| Harness | 每结果上限 | 单位 | 超限行为 | 来源 |
|---|---|---|---|---|
| Claude Code (MCP) | **25,000 tokens** | token | 落盘，对话里换成"文件路径"，Claude 需要时自己去读 | [MCP 文档](https://code.claude.com/docs/en/mcp#mcp-output-limits-and-warnings) |
| Claude Code (MCP) | **50,000 字符** | 字符 | 同上，且"与 token 数无关"（`MAX_MCP_OUTPUT_TOKENS` 改不动这条） | 同上 |
| Claude Code (Bash) | **~30,000 字符** | 字符 | 成功：文件路径 + ≤2,000 字符预览；失败：~10,000 字符的首尾摘录，**不给路径** | [工具参考](https://code.claude.com/docs/en/tools-reference#output-limits) |
| Gemini CLI | **40,000 字符** | 字符 | 保留头 20% + `[N characters omitted]` + 尾 80% | [PR #18446](https://github.com/google-gemini/gemini-cli/pull/18446) / [配置参考](https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md) |
| SWE-agent | **100,000 字符** | 字符 | 截断 + 模板提示"换个小输出命令，或用 head/tail/grep/重定向到文件" | [`sweagent/agent/agents.py`](https://github.com/SWE-agent/SWE-agent/blob/main/sweagent/agent/agents.py) |
| OpenHands | **30,000 字符** | 字符 | `max_message_chars` 默认值 | [SDK 配置](https://docs.openhands.dev/sdk/guides/agent-server/api-reference/conversations/batch-get-conversations.md) |
| Codex CLI | **1 MiB** | 字节 | 硬截断（内存保护） | [`codex-rs/utils/pty/src/lib.rs`](https://github.com/openai/codex/blob/main/codex-rs/utils/pty/src/lib.rs) `DEFAULT_OUTPUT_BYTES_CAP = 1024*1024` |
| Aider (repo map) | **1,024 tokens** | token | 二分搜索 tree 规模去逼近预算，容忍 15% 误差 | [`aider/repomap.py`](https://github.com/Aider-AI/aider/blob/main/aider/repomap.py) |

**一个显著的收敛**：25,000 tokens 与 100,000 字符是**同一个预算的两种写法**（按 4 字符/token）。Anthropic 与 SWE-agent 独立选到了同一个数。而 Gemini 的 40,000 字符 ≈ 10,000 tokens，又正好落在 Claude Code 的警告线上。两条独立的厂商决策指向同一个数量级，这比任何单点论证都可靠。

### 1.4 反证：真实编码循环里的载荷远小于上限

必须把这一条放在桌面上，否则预算会被设得过度保守。

TurnCost 论文（[arXiv:2610.15093](https://arxiv.org/abs/2610.15093)）统计 600 条公开轨迹、56,164 次观测：

> "Median observations contain only 118–286 tokens, while the large build logs commonly used to motivate compression occur near the ninety-ninth percentile."

并直接解释了为什么中位数这么小——不是截断造成的：

> "SWE-agent's `max_observation_length` defaults to 100,000 characters, roughly 25,000 tokens, consistent with the maxima we observe. **Truncation does bind at the extreme tail, but it sits two orders of magnitude above the median: it caps the tail, it does not set the median.**"

它的结论是：*"turn count explains 84% of the variance in log trajectory cost, compared with 4% for mean observation size."*

**这条如何与 D1 共存**：两者不矛盾，因为它们回答不同问题。默认的 25K 上限**几乎不触发**（0.92%），说明它不是日常约束，而是尾部保险。真正决定成败的是"每个 turn 是否解决了问题"。对 Trellis 的含义是：**预算要设得足够高以致几乎不触发，同时把每个命令的输出设计成一次答完。** 如果 Trellis 的截断率长期高于 1%，那不是 agent 的问题，是命令设计的问题。

### 1.5 最坏结局不是变慢，是会话死掉

这是 Claude Code 文档里一条被低估的记录（[Troubleshooting](https://code.claude.com/docs/en/troubleshooting#auto-compaction-stops-with-a-thrashing-error)）：

> "If you see `Autocompact is thrashing: the context refilled to the limit...`, automatic compaction succeeded but a file or tool output immediately refilled the context window several times in a row. Claude Code stops retrying to avoid wasting API calls on a loop that isn't making progress."

即：**单个超大返回可以导致会话进入不可恢复状态**，官方给的恢复步骤是"让 agent 分块读、`/compact`、把大文件工作挪到 subagent、`/clear`"。

对一个 4.41 MB 的 `TASKS.md`，agent 只要整体读一次就足以落进这个陷阱。这不是概率问题，是结构问题。

---

## 2. 按 token、行、还是字段

### 2.1 行：唯一被删除的单位

Gemini CLI 的 PR [#18446](https://github.com/google-gemini/gemini-cli/pull/18446) 是本议题最干净的一手证据。它的 body 原文：

> - Consolidate three truncation settings into one (`truncateToolOutputThreshold`).
> - Truncated output now shows **head (20%) + tail (80%)** with an omission marker.
> - **Default threshold lowered from 4M to 40K characters.**
> - **Removed `enableToolOutputTruncation` and `truncateToolOutputLines` settings**
> - `truncateToolOutputThreshold > 0` enables truncation, `<= 0` disables it
> - Truncated output format: first 20% of threshold chars, `[N characters omitted]` marker, last 80% of threshold chars
> - **Default threshold: 40,000 chars (~10K tokens) — fits comfortably in context windows**
> - **Removed `lines` field from `ToolOutputTruncatedEvent` telemetry**

当前 `main` 的[配置参考](https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md)里已经搜不到任何 `truncateToolOutputLines`。这是一次有意识的**单位迁移：行 → 字符**。

**为什么行注定失败**：行的信息量完全由内容决定。同一个 JSON 数组，紧凑序列化是 1 行、美化是 1,000 行，字符数可以差 500 倍；反过来 1,000 行压缩过的日志可能只有 8 KB，而 10 行 base64 可以是 10 MB。行数既不对应 token 成本，也不对应信息量。**Trellis 必须从任何"最多 N 行"的设计里退出。**

### 2.2 token 与字符/字节是两本并行的账

两家都把两把尺子同时立着，且各自负责不同的失效：

- **token 是语义尺**：决定模型要花多少注意力预算。Anthropic 用它（25,000），Aider 用它（1,024）。
- **字符/字节是传输尺**：决定序列化体积、UTF-8 边界、内存。Claude Code 用它（50,000 字符落盘、30,000 字符内联、11,000 字符错误结果），Gemini 用它（40,000），SWE-agent 用它（100,000），Codex 用它（1 MiB 字节）。

Claude Code 的这段最能说明为什么必须两把都有（[MCP 文档](https://code.claude.com/docs/en/mcp#mcp-output-limits-and-warnings)）：

> "Claude Code saves a successful result with no image content to a file once it's longer than 50,000 characters, **whatever its token count**. Setting `MAX_MCP_OUTPUT_TOKENS` doesn't change this threshold."

即：token 预算没超，但字符数超了，照样落盘。反过来，中文/代码密集的载荷可能字符不多但 token 很多。单把尺子必然漏。

### 2.3 字段：唯一能保住结构性的截断粒度

Gemini 的 `normalizeFunctionResponse` 值得抄。它的策略是**逐个字段**，而不是整块：

```ts
// packages/core/src/context/truncation.ts
// For function responses, we truncate individual string values that are large.
// This preserves the schema keys (stdout, stderr, etc).
for (const [key, value] of Object.entries(responseObj)) {
  if (typeof value === 'string' && value.length > MIN_CHARS_FOR_TRUNCATION) {
    ...
    truncated += `\n\nFull output saved to: ${savedPath}`;
    truncated += intentSummary;
  }
}
```

三个可迁移的设计：

1. **只在字符串叶子节点上截断**，对象/数组的键全部保留 → 消费方（agent 或程序）看到的 schema 不变。
2. **截断后立刻接上指针**（`Full output saved to: <path>`）→ 内容可恢复。
3. **接上意图摘要**（`intentSummary`）→ 告诉 agent 被删掉的部分大致是什么，让它能判断要不要去取。

对比 Anthropic 官方对工具设计的要求（[Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)）：

> "tool implementations should take care to return only high signal information back to agents. They should prioritize contextual relevance over flexibility, and eschew low-level technical identifiers (for example: uuid, 256px_image_url, mime_type)."

以及它给的量化示例：同一个 Slack 工具，"detailed"响应 206 tokens、"concise"响应 72 tokens——**用了约 1/3 的 token**，而这是服务端在字段层面做的选择，不是截断。

**这正是 Trellis 的病灶**。`status --json` 里最贵的是 `taskGates`（14,599 B / 39 KB ≈ 37%），来源在 [src/core/project.mjs:624](src/core/project.mjs#L624)：

```js
return {
  project: {...}, stage: ..., gates: ..., staleGates: stale, driftedGates: drift,
  taskGates: state.taskGates,      // ← 整张 map，随已完成任务数无限增长
  ...
};
```

`state.taskGates` 是一个以 task id 为键的全量 map，只增不减。它随**历史**增长，而 agent 需要的 `next` + `attention` 是**当前**信息。这不是"太大"，是"放错了字段"。

### 2.4 CJK 陷阱：字符预算会系统性低估中文载荷

Gemini 的字符→token 估算常量是这个问题的标准解法（[`tokenCalculation.ts`](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/utils/tokenCalculation.ts)）：

```ts
// ASCII characters (0-127) are roughly 3-4 chars per token.
// We use 0.33 (~3 chars/token) as a conservative baseline for mixed text and code.
export const ASCII_TOKENS_PER_CHAR = 0.33;
// Non-ASCII characters (including CJK) are often 1-2 tokens per char.
// We use 1.5 as a conservative estimate to avoid underestimation.
export const NON_ASCII_TOKENS_PER_CHAR = 1.5;
```

**中文与 ASCII 的 token 成本差 4.5 倍**（0.33 vs 1.5）。Trellis 的任务标题、acceptance、records 很可能中英混排——如果只按"字符数 ÷ 4"估 token，中文载荷会被低估约 4–5 倍，预算形同虚设。

**可执行选择**：Trellis 的预算计算必须按 ASCII/非 ASCII 占比加权，采 Gemini 的同一组常量（0.33 / 1.5）。这是一个 10 行的函数，零依赖。

### 2.5 字段顺序也是预算

Lost in the Middle（[arXiv:2307.03172](https://arxiv.org/abs/2307.03172)）：

> "we observe that performance is often highest when relevant information occurs at the beginning or end of the input context, and significantly degrades when models must access relevant information in the middle of long contexts, even for explicitly long-context models."

已有的证据只支持"首尾优于中间"，不支持更细的位置规律；Chroma 在 NIAH 上甚至报告"11 个 needle 位置上没有显著差异"——两篇结论不完全一致，所以这条的强度有限。

但**成本为零**，所以应该做：把 `next`、`attention` 放在 JSON 最前面，把历史性的 `taskGates` 放最后（或删掉）。顺序不影响字节数，但影响模型实际用到哪些字段。

---

## 3. 为什么"一次答完"比"压小"更重要

在给具体预算之前必须先立这个框架，否则会把预算设得过度保守、把 agent 逼成多轮。

TurnCost 的核心数字（§5.6）：

> "turn count explains 84% of the variance in log trajectory cost, compared with 4% for mean observation size; the most expensive trajectories have the most turns despite having the smallest observations."

以及（§5.8 前的分析）：

> "Observations contribute 66–74% of transcript growth across the four cells"

两句话合起来是：观测确实占了 transcript 的 2/3 到 3/4，但**决定总成本的是轮数**——因为每一轮都会把此前全部历史重新发一遍。少一轮，省下的不只是那一轮，而是那一轮之后所有轮次对它的重复计费。

**对 Trellis 的直接推论**：mote 的 4.41 MB 板子之所以致命，不是因为它 4.41 MB，而是因为它迫使 agent 走

```
status → 猜 stage → next → task show → gate/report → 才开始干活
```

而 `next --json` 实测只有 6.4 KB（≈1.6–2.2k tokens），完全在预算内——**它的问题不是太大，是不够用**。它只给 6 个 ready 任务的 id/title/role/scope/acceptance/priority，不含 evidence 状态、不含 open question、不含 gate 约束，所以 agent 必须再读 `task show`，再读 `brief`。

**结论：`next` 应当内联"开始干活所需的全部决策字段"，同时不出现其余 949 个任务的任何信息。** 这是"一个任务的全量"而不是"全部任务的摘要"。前者 1 次调用，后者 3 次。

这与 Anthropic 的建议一致（*"Instead of implementing a `read_logs` tool, consider implementing a `search_logs` tool which only returns relevant log lines and some surrounding context"*），也与 subagent 的设计同构——Anthropic 说 subagent 的价值就是"探索时可能用掉几万 token，但只返回 1,000–2,000 token 的浓缩摘要"：**1,000–2,000 tokens 是被官方反复使用的"够用的交接体积"**。

---

## 4. 每条读命令的硬预算

### 4.1 预算表

单位为 tokens（按 0.33/1.5 加权估算，见 §2.4）；字符换算用 §0 D3 的三级表。

| 命令 | 类别 | 目标 | 硬上限 | 超限默认动作 |
|---|---|---|---|---|
| `next` | 卡片 | 800 | 1,500 | 内联该任务全量决策字段；其余任务不出现 |
| `brief` | 卡片 | 1,000 | 2,000 | 只含 read set / write set / prohibitions / 下一命令 |
| `task show` | 卡片 | 1,500 | 3,000 | 长字段（acceptance/verification）字段级截断 + `--full` 指针 |
| `verify` | 卡片 | 500 | 1,000 | 只给 verdict + 缺失证据 id |
| `status` | 摘要 | 2,000 | 3,000 | **禁 `taskGates`**；`attention` 截到 5 条 + `+N more` |
| `report` | 摘要 | 2,000 | 3,000 | 计数 + 阻塞项；不列已完成 |
| `check` | 摘要 | 1,500 | 3,000 | 只给 blocking；pass 只计数 |
| `plan coverage` | 摘要 | 2,000 | 4,000 | 未覆盖项优先，已覆盖只计数 |
| `doctor` | 摘要 | 1,500 | 3,000 | 分节计数 + 异常项 |
| `task list` | 索引 | 2,000 | 4,000 | 50 行/页 + cursor |
| `record list` | 索引 | 2,000 | 4,000 | 默认 `--open`（mote 实测 7 条）；resolved 走 cursor |
| `evidence list` | 索引 | 1,500 | 3,000 | 每任务只给最近 3 条 + 总数 |
| `doc list` | 索引 | 800 | 1,500 | 表格式，无正文 |
| `adr list` | 索引 | 1,000 | 2,000 | 只给 id / title / status |
| `lease status` | 索引 | 500 | 1,000 | |
| `milestone list` | 索引 | 1,000 | 2,000 | |
| `profile list` | 索引 | 500 | 1,000 | |
| `doc show` | 正文 | 4,000 | 10,000 | 超限 → 指针 + ≤400 token 预览 |
| `export --a2a` | 正文 | 4,000 | 10,000 | 指针 |
| `scope suggest` | 卡片 | 800 | 1,500 | |

**全局规则**

- 任何读命令**硬上限 10,000 tokens**；越过即视为协议缺陷。
- **绝对禁越 25,000 tokens**——越过会被 host 落盘，内容等于从对话里消失，而 agent 可能不知道自己丢了东西。
- 预算按"命令类"分，不是全局一个数。Claude Code 自己就是这么做的：MCP 25,000 tokens、Bash 30,000 字符、错误结果 11,000 字符——**三类三种尺子**。

### 4.2 对照：mote 的现状

| 实际 | 体积 | 估算 tokens | 判定 |
|---|---|---|---|
| `status --json` | 39,936 B | **9,984–13,179** | 越硬上限 10K；落在 Claude Code 警告线上 |
| `status` 去掉 `taskGates` | 25,337 B | 6,334–8,361 | 仍超 3,000 目标 → 还需截 `attention`(5.6 KB) 与 `next`(7.7 KB) 的重复 |
| `next --json` | 6,554 B | 1,638–2,163 | 超 1,500 硬上限一点；**但更严重的问题是不含决策字段**（见 §3） |
| `TASKS.md` | 4,410,536 B | **1,102,634–1,455,477** | 任何模型都装不下；单次读取会触发 compaction thrashing |
| 平均每任务行 | 4,643 B | 1,161–1,532 | 一条任务 = 一整次预算 → `task list` 全量必崩 |

**注意 `status` 的字段构成**（来自 map.md 的分项实测）：`taskGates` 14,599 B、`next` 7,749 B、`attention` 5,646 B、`checks` 3,547 B、`gates` 1,477 B、`leases` 489 B、`staleGates` 175 B、`tasks` 86 B。

`taskGates` + `next` + `attention` = 27,994 B，占 70%。而 `next` 在 `status` 里是重复出现的（`next` 命令本身已经给了），`taskGates` 是纯历史。**只做字段投影就能砍掉 70%，不需要任何新机制。**

### 4.3 一个现成的内部矛盾

Trellis 的人类渲染器已经有预算，机器封装没有。[src/core/text.mjs:83-86](src/core/text.mjs#L83-L86)：

```js
for (const item of attention.slice(0, 3)) {
  lines.push(`attention: [${item.code}] ${stripMarkdown(item.message)}`);
}
if (attention.length > 3) lines.push(`attention: +${attention.length - 3} more`);
```

人类输出把 attention 截到 3 条并标 `+N more`；JSON 输出把全量 `attention` 数组原样吐出去。**同一份数据，两种预算纪律。** agent 用的是后者。

修法：把 `text.mjs` 里的 `slice(0, 3)` + `+N more` 提升为协议层的通用规则，让 JSON 也遵守，并让 `+N more` 变成可执行指针（`trellis status --attention-limit 20`）。

---

## 5. 降级阶梯

按顺序尝试，前一级不够才用后一级。**不允许跳级，不允许静默截断。**

### L0 — 投影（默认，最高收益）

从默认封装里删掉没有决策价值的字段。Trellis 的具体清单：

| 字段 | 现状 | 处置 |
|---|---|---|
| `taskGates` | `status` 里整张 map（14.6 KB） | 默认删；改为 `taskGatesSummary: {passed, pending, waived}` 三个计数 |
| `status.next` | 与 `next` 命令重复（7.7 KB） | 默认删；需要时 `--with-next` |
| `status.attention` | 全量数组 | 默认前 5 条 + `omitted: N` |
| `status.checks.pass` | 通过项明细 | 只留计数；明细进 `check --verbose` |

投影**不丢信息**（`--full` 仍在），只改变默认值。这是唯一一个"免费"的降级。

### L1 — 字段级截断 + 就地标记

对超长字符串叶子节点截断，保留结构，标记必须可执行：

```
acceptance: "…前 800 字符… [+4,120 chars omitted — trellis task show T-1285 --full]"
```

标记必须含三件事：**删了多少**、**去哪拿**、**怎么拿**。SWE-agent 的模板可以照抄（[agents.py](https://github.com/SWE-agent/SWE-agent/blob/main/sweagent/agent/agents.py)）：

```
"<NOTE>Observations should not exceeded [sic] {{max_observation_length}} characters.
{{elided_chars}} characters were elided. Please try a different command that produces less output
or use head/tail/grep/redirect the output to a file. Do not use interactive pagers.</NOTE>"
```

注意最后一句 `Do not use interactive pagers`——它在阻止 agent 掉进一个更糟的坑（分页器会挂住会话）。**Trellis 的等价物是：绝不能让 agent 去 `cat .trellis/evidence.json` 或 `less TASKS.md`。**

### L2 — 摘要

列表压成"计数 + 按相关性 top-N"：

```
records: 354 total (7 open, 347 resolved) — showing 7 open
evidence: 1,204 total — showing 3 most recent for T-1285
```

mote 的实测数据支持这个选择：354 条记录里 **347 条已 resolved**。默认返回全部是 98% 的无用载荷。

### L3 — 指针（落盘）

超过硬上限时，把全量写入 `.trellis/cache/<cmd>-<hash>.json`，返回：

```json
{
  "kind": "pointer",
  "path": ".trellis/cache/status-9f3a2c.json",
  "bytes": 39936,
  "sha256": "9f3a2c…",
  "preview": "…前 400 tokens…",
  "howToRead": "trellis status --full | jq '.taskGates'"
}
```

**为什么它在阶梯上位于 L2（摘要）之后、L4（分页）之前**：摘要不需要额外一次调用就能给出答案，代价最低；指针需要 agent 再发一次读取，但**内容完整、可验证**；分页既要多一次调用、又让 agent 失去全局视图。所以顺序是"能不调用就不调用 → 必须调用就给完整的 → 给不完整就分页"。三家厂商都把"落盘 + 给路径"当作超限时的默认动作：
- Anthropic：*"Claude Code saves it to a file and replaces it in the conversation with a message that names the file path"*。
- Gemini：`truncated += "\n\nFull output saved to: ${savedPath}"`。
- Claude Code Bash：*"the path of a file saved to the session directory and truncated past 64 MiB, plus a preview of up to 2,000 characters"*。

**MCP 侧的等价物是规范原语，不需要自定义**：[MCP 2025-06-18 Tools §Resource Links](https://modelcontextprotocol.io/specification/2025-06-18/server/tools#resource-links) 定义了 `{"type": "resource_link", "uri": ..., "name": ..., "mimeType": ..., "annotations": {"audience": ["assistant"], "priority": 0.9}}`。Trellis 的 MCP server 在超限时应当返回 `resource_link` + 401-token 预览，而不是把 39 KB 塞进 `content[0].text`。

`annotations.priority`（0–1）是规范自带的"字段重要性"通道——这正好是"按字段分配预算"的协议级表达方式。

**注意 Claude Code 的一个反例**：失败结果超限时只给首尾摘录、**不给路径**（*"a head-and-tail excerpt of that size cut from the read-back window, with no file path"*）。这是错误路径上的简化，不该模仿——失败时恰恰最需要原文。

### L4 — 分页

游标必须**稳定**，不能是偏移量：

```json
{"items": [...], "cursor": "eyJvZmZzZXQiOjUwLCJtdGltZSI6IjIwMjYtMTItMTJUMDE6NDg6MDlaIn0=", "hasMore": true}
```

游标里要封进"分页所依据的文件 mtime / 内容 hash"。理由：`TASKS.md` 是 Markdown，任何写入都可能插入行；纯 offset 分页会在写入后跳过或重复条目。Trellis 已有 `lock.mjs` 与 store 层的写入路径，游标里带 mtime 就能检测到"分页期间板子变了"并拒绝。

**分页是最后手段**，因为它必然增加 turn（§3：turn 占 84% 成本）。能用指针+预览解决的，不要用分页。

### L5 — 强制元数据（每一级都要带）

任何被降级的响应必须自描述，否则 agent 会以为自己看全了：

```json
{
  "meta": {
    "budget": { "limitTokens": 3000, "usedTokens": 2810 },
    "truncated": true,
    "omissions": [
      { "path": "taskGates", "reason": "history", "count": 68 },
      { "path": "attention[5:]", "reason": "budget", "count": 12 }
    ],
    "full": { "path": ".trellis/cache/status-9f3a2c.json", "bytes": 39936 },
    "next": "trellis status --full"
  }
}
```

**为什么这条是强制的，不是可选的**：TurnCost 的实测给出了差别——带恢复指引时 76.9% 的下一步动作是收窄查询，只给截断标记时 44.0%。Anthropic 的表述是同一条原则：*"If you choose to truncate responses, be sure to steer agents with helpful instructions... you can prompt-engineer your error responses to clearly communicate specific and actionable improvements, rather than opaque error codes or tracebacks."*

---

## 6. Trellis 侧的可执行改动清单

按收益/成本排序，全部零依赖、离线、可 diff。

| # | 改动 | 文件 | 收益 |
|---|---|---|---|
| 1 | `status` 去掉 `taskGates` 全量，换成计数 | [project.mjs:624](src/core/project.mjs#L624) | −14.6 KB（−37%） |
| 2 | `status` 去掉与 `next` 重复的 `next` 字段（改 `--with-next`） | 同上 | −7.7 KB（−19%） |
| 3 | `attention` 默认截 5 条 + `omitted` 计数（复用 `text.mjs` 规则） | `src/core/project.mjs` / `text.mjs` | −4 KB |
| 4 | 加 `src/core/budget.mjs`：ASCII/非ASCII 加权 token 估算（0.33/1.5）+ 三级阈值 | 新文件 | 让预算可执行、可测 |
| 5 | JSON 信封加 `meta.budget/truncated/omissions/full` | `src/cli.mjs` 信封层 + MCP `server.mjs` | 让 agent 知道"被删了什么" |
| 6 | `task list` / `record list` 加分页游标（含 mtime 校验） | `src/core/tasks.mjs`、`records.mjs` | 让 950 任务可读 |
| 7 | 超限落盘 `.trellis/cache/` + 指针；MCP 侧改返回 `resource_link` | `src/core/`、`src/mcp/server.mjs` | 内容不丢 |
| 8 | `next` 内联所选任务的 evidence 状态、open question、gate 约束 | `src/core/project.mjs` | **减少 1–2 个 turn（84% 杠杆）** |
| 9 | 禁止任何"最多 N 行"的配置项进入协议 | `SPEC.md` | 防止复现 Gemini 删过的东西 |

第 8 项应优先于 1–7。理由见 §3：砍字节只作用于 4% 的方差，减少 turn 作用于 84%。

---

## 7. 未能证实 / 刻意排除的来源

诚实标注，避免下游把它们当证据：

- **Cursor**：`docs.cursor.com` 与 `cursor.com/docs` 在本环境里 308 循环重定向，未取到原文。搜索结果中出现过两条 Cursor 数字——规则注入"每条规则截断于 30,000 字符、合计上限 100,000 字符"（引自 `cursor.com/docs/bugbot#rule-limits`），以及 MCP 内联上限 40,000 字节（引自一个第三方 router 的 PR 描述，含报错原文）。**两条都未经一手页面确认，故未写入第 1.3 节的表。** 若要用于对外文档，必须先取到 `cursor.com/docs` 原文。
- **Claude Code 的 10,000 token 警告**是"transcript viewer 显示警告"，即 harness 给人类看的成本信号，不是模型侧的硬约束。本文把它当作"业界公认的'开始贵'线"使用，而不是"模型在此掉点"的证据。这个区别重要。
- **没有任何一篇公开研究**做了这件事：在编码 agent 循环中，固定任务、只改单次工具返回体积、测任务成功率。最接近的四类证据是 (a) 长度→检索正确率（Chroma / NoLiMa / RULER）、(b) 截断标记→下一步行为（TurnCost）、(c) 厂商实际部署的阈值（文档/源码）、(d) LongMemEval 的 focused（~300 tokens）vs full（~113K tokens）对照。**这是本议题的根本证据缺口**，也是第 8 节要求 Trellis 自测的原因。

---

## 8. 置信度与推翻条件

| # | 结论 | 置信度 | 什么证据会推翻它 |
|---|---|---|---|
| C1 | 行不是可用单位，字符/token 才是 | **高** | 若某厂商重新引入行限制并给出 A/B 数据证明更好——目前只有反向证据（Gemini 删除） |
| C2 | 生产 harness 的 per-result 上限集中在 25K tokens / 40K–100K 字符 | **高** | 直接读文档/源码可得；除非这些文档改版 |
| C3 | 超限的正确降级是"落盘 + 返回路径"，不是静默截断 | **高** | 若出现 agent 在拿到路径后**不**去读的实测（会推翻"指针有效"） |
| C4 | 10K tokens 是"开始贵"的操作性红线 | **中高** | 若 Google 把 40K 字符改成 100K+ 或 Anthropic 提高警告线——那是厂商判断变更，非事实变更 |
| C5 | 32K 是多数模型掉一半的点 | **中** | 该结论来自 NIAH 变体；若在真实工具载荷上测出拐点更低（如 8K），则 32K 过于乐观 |
| C6 | per-call 体积只解释 4% 成本方差，turn 占 84% | **中** | 单一论文、单一语料（600 轨迹）。若在 Trellis 自身遥测里出现相反相关，立即改优先级 |
| C7 | Trellis 每条命令的具体数值（§4.1） | **中低** | **类比推导，未实测。** 见下方测量方案 |
| C8 | 字段级截断优于整块截断 | **中高** | 只有实现证据（Gemini 注释 + Anthropic 指引），无 A/B 成功率数据 |

### 8.1 如何用测量推翻或确认 C7

在 `.trellis/metrics/read-budget.jsonl` 追加一行（append-only、零依赖、可 diff，符合 AGENTS.md 的约束）：

```json
{"ts":"2026-12-12T01:48:09Z","cmd":"status","bytes":39936,"estTokens":13179,
 "truncated":false,"cursor":null,"ms":42}
```

三个判据：

1. **截断率 > 2%** → 预算太紧，agent 在被打断 → 上调该命令的硬上限。
2. **截断率 < 0.5% 但 agent 仍在多读** → 体积不是问题，是命令不够答完 → 执行第 6 节第 8 项（内联决策字段），不要再压字节。
3. **同一 turn 内对同一命令的重复调用 > 1.2 次/任务** → 分页或输出不足以定位 → 检查游标是否稳定，或改用指针+预览。

这三条把 C7 从"类比"变成"可测"，也是票据 01 唯一诚实的收尾方式：**给出选择、给出理由、给出能证明它是错的判据。**

---

## 附录 A — 一手数据速查

| 事实 | 数值 | 来源 |
|---|---|---|
| Claude Code MCP 默认上限 | 25,000 tokens | [链接](https://code.claude.com/docs/en/mcp#mcp-output-limits-and-warnings) |
| Claude Code MCP 警告线 | 10,000 tokens | 同上 |
| Claude Code MCP 字符落盘线 | 50,000 字符（与 token 无关） | 同上 |
| Claude Code `maxResultSizeChars` 硬顶 | 500,000 字符 | 同上 |
| Claude Code HTTP/SSE 响应硬顶 | 16 MiB | 同上 |
| Claude Code Bash 内联上限 | ~30,000 字符（可调到 128,000） | [链接](https://code.claude.com/docs/en/tools-reference#output-limits) |
| Claude Code Bash 预览 | ≤2,000 字符 | 同上 |
| Claude Code Bash 失败内联 | ~10,000 字符，首尾摘录，无路径 | 同上 |
| Claude Code 错误结果 | >~11,000 字符 → 前 5,000 + 后 5,000 | [链接](https://code.claude.com/docs/en/mcp#mcp-output-limits-and-warnings) |
| Gemini CLI 截断阈值 | 40,000 字符（≈10K tokens） | [PR #18446](https://github.com/google-gemini/gemini-cli/pull/18446) |
| Gemini CLI 截断比例 | head 20% + tail 80% + `[N characters omitted]` | 同上 |
| Gemini 字符→token | ASCII 0.33 / 非 ASCII 1.5 | [源码](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/utils/tokenCalculation.ts) |
| SWE-agent 观测上限 | 100,000 字符（≈25K tokens） | [源码](https://github.com/SWE-agent/SWE-agent/blob/main/sweagent/agent/agents.py) |
| OpenHands 消息上限 | 30,000 字符 | [链接](https://docs.openhands.dev/sdk/guides/agent-server/api-reference/conversations/batch-get-conversations.md) |
| Codex CLI 字节上限 | 1,048,576 B（1 MiB） | [源码](https://github.com/openai/codex/blob/main/codex-rs/utils/pty/src/lib.rs) |
| Codex 遥测截断 | 2,048 B | [commit 49886c4](https://github.com/openai/codex/commit/49886c49dfa86c539c6805b6e70ac401eca29ad3) |
| Aider repo map 预算 | 1,024 tokens，二分逼近，容忍 15% | [源码](https://github.com/Aider-AI/aider/blob/main/aider/repomap.py) |
| Anthropic 工具响应默认上限 | 25,000 tokens | [链接](https://www.anthropic.com/engineering/writing-tools-for-agents) |
| Anthropic concise vs detailed | 72 vs 206 tokens（≈1/3） | 同上 |
| Anthropic subagent 交还体积 | 1,000–2,000 tokens | [链接](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) |
| Chroma 被测模型数 | 18 | [链接](https://research.trychroma.com/context-rot) |
| LongMemEval focused vs full | ~300 vs ~113K tokens | 同上 |
| NoLiMa @32K | 11/13 模型 <50% 基线 | [arXiv:2502.05167](https://arxiv.org/abs/2502.05167) |
| RULER @32K | 17 个模型中仅一半合格 | [arXiv:2404.06654](https://arxiv.org/abs/2404.06654) |
| Lost in the Middle | 首尾最好，中间最差 | [arXiv:2307.03172](https://arxiv.org/abs/2307.03172) |
| TurnCost 轨迹数 / 观测数 | 600 / 56,164 | [arXiv:2610.15093](https://arxiv.org/abs/2610.15093) |
| 观测中位数 | 118–286 tokens | 同上 |
| 观测 p90 | 749–1,258 tokens | 同上 |
| 截断触发率 | 518 / 56,164 = 0.92% | 同上 |
| 带指引 vs 裸截断的收窄率 | 76.9% vs 44.0% | 同上 |
| 成本方差解释力 | turn 84% / 观测 4% | 同上 |
| 观测对 transcript 增长贡献 | 66–74% | 同上 |

## 附录 B — Trellis 侧实测（引自 `local-findings.md`，2026-12-12）

| 项 | 实测 |
|---|---|
| `TASKS.md` | 4,410,536 B / 950 任务 |
| `status --json` | 39 KB（`taskGates` 14,599 B / `next` 7,749 B / `attention` 5,646 B） |
| `next --json` | 6.4 KB（6 个 ready 任务，无记录、无 evidence 状态） |
| records | 354 条（347 resolved / 7 open） |
| audit | 7,194 行 |
| `.trellis/` | 14 MB |
| 人类渲染器已有预算 | `attention` 截 3 条 + `+N more`（[text.mjs:83-86](src/core/text.mjs#L83-L86)） |
| 机器封装无预算 | `taskGates: state.taskGates` 全量（[project.mjs:624](src/core/project.mjs#L624)） |
