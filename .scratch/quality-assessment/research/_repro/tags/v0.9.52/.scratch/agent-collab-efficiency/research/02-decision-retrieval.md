# 02 — 已裁决结论如何被后续 Agent 检索到

Type: research · Status: claimed · Researched: 2026-12-12
对象：Trellis 0.9.47 的 record 账本（`src/core/records.mjs`、`src/cli.mjs`、`src/mcp/server.mjs`）
证据语料：mote 的 `.trellis/records.jsonl`（只读）+ 一手文档与论文
约束：本地文件、零运行时依赖、可 diff、离线

---

## 结论（先给答案）

**选择：双通道 —— 「显式引用 join」为主，注入**指针**；「字符 bigram BM25」为辅，按需拉取。**
不做全量列表，不做只靠 `fromTask` 的按任务查询，不做无上限的自动注入。

| # | 决定 | 置信度 | 一句话理由（本仓库实测） |
|---|---|---|---|
| D1 | 全量列表（`record list`）永远不进上下文 | 0.95 | mote 全量 `--json` = **518,820 B**，按本语料 1.68 B/字符 ≈ 30.9 万字符，**装不进 200K 窗口** |
| D2 | `fromTask` 单通道不足以"按任务" | 0.95 | 309 条里只有 **12 条（3.9%）**有 `fromTask`；2026-12 新增的 136 条里也只有 5 条有 |
| D3 | 读路径改用「正文里点名 `T-NNN`」做 join | 0.9 | **292/309（94.5%）**的记录正文至少点名一个任务；覆盖 **404/946（42.7%）** 的任务；零成本、确定性 |
| D4 | 中文检索用字符 bigram，不用 FTS5 unicode61 | 0.85 | 同一测试集 recall@3：bigram **70.8%** vs unicode61 模拟 **64.6%**；且 unicode61 对纯中文单关键词直接归零 |
| D5 | 注入时只给「id + 一行结论」，正文按需 `record show` | 0.85 | 一行 211 B，top-3 ≈ **0.6 KB/任务**；同 top-3 全文是 **4.7 KB/任务** |
| D6 | 注入指针能否真的减少重复推导 | **0.5（未证）** | 见 §1.4：mote 里**找不到**重复产物；收益是推断，不是实测。这是本报告最弱的一环，必须做 A/B |

**这份报告同时否证了票据里的一个前提。** 见 §1.4：304 条结论确实不可达（§1.2），但"Agent 反复重新推导、做重复工作"在产物层**没有留下可测痕迹**——记录近重复 1 对/47,586，任务标题近重复 11 对/446,985。所以 D6 不能当成已验证的收益来卖。

---

## 1. 事实：mote 的 304 条已裁决结论，在任何读路径上都拿不到

### 1.1 先对齐数字

票据写「records 354 条 / resolved 347 / open 7」。这个数字**无法从当前 `records.jsonl` 复现**。本次实测（`record list --json` 直接数）：

| 项 | 实测 |
|---|---|
| 事件行数 | 615（`add` 309 + `resolve` 306） |
| 记录数 | **309**（decision 54 / gap 255） |
| resolved | **304** |
| open | **5** |

下文全部使用 309/304/5。票据数字需要上游修正。

### 1.2 载荷：读命令的实际字节数（mote，2026-12-12，本机实测）

| 命令 | 字节 | 折算字符（1.68 B/字符） | 可用性 |
|---|---:|---:|---|
| `status --json` | 38,848 | 23,100 | 现状；不含任何已裁决结论 |
| `record list --open --json` | 4,282 | 2,550 | 可注入 |
| `record list --status resolved --kind decision --json` | **103,225** | 61,400 | 只装得下"决策"，仍占 200K 窗口的 1/4–1/3 |
| `record list --json`（全量） | **518,820** | 308,800 | **装不进 200K 窗口**（≈20–31 万 token） |

关键点不是"贵"，是**结构性不可达**：

- `status` 只输出 `recordSummary()` 的 open 计数（`src/core/project.mjs:839`、`src/cli.mjs:493`）。
- `next --json` 不含任何 record 字段（票据 §01 已测 6.4 KB，其中 0 B 是结论）。
- `task show --context --json` 的 `data.records` **只按 `fromTask` 取**（`src/core/project.mjs:1432`）。
- 更糟：`task show --context` 的**人类可读输出根本不打印 records**。`T-971 --context` 打印 read set、evidence、claim，没有一行 record；`T-971 --context --json` 才有 `records: [R-001]`。
- 而 `skills/trellis/SKILL.md:74` 明确告诉 Agent：
  `trellis task show T-NNN --context    # records resolved from that task`
  这条指令在当前实现下**指向一个不存在的输出**。这是"Agent 不知道去查"的一半原因；另一半是查了也没有。

### 1.3 可达性：三个 join 通道的真实覆盖率

| 通道 | 覆盖 | 说明 |
|---|---:|---|
| `fromTask` 声明 | 12/309 记录（3.9%） | `task finish`/`task ask` 会写，但多数记录来自 `record add` 且 `--from` 可省略 |
| 正文点名 `T-NNN` | **292/309 记录（94.5%）** | 1,357 次提及，覆盖 404 个任务；这是沉睡的 join 键 |
| 任务侧反查 `RECORD#R-NNN` | **0/946 任务** | `Source` 列写 `RECORD#` 的任务数为 0，尽管 SPEC 规则 16 要求"已裁决且需要工作的决策必须建任务并在 Source 引用" |

第三条最刺眼：**决策写进去了，但没有任何一个任务回指过它。** 管道是只写的（write-only）。111 个任务的正文里出现过 `R-NNN` 字样，但 `Source` 列为空的仍是全部 946 行——引用没有进入机器可读字段。

### 1.4 反证：没有"重复产物"的证据

票据的核心症状是"反复重新推导，做重复工作"。我在产物层找这个症状，两个都没找到：

| 检验 | 结果 |
|---|---|
| 记录之间近重复（bigram cosine） | 47,586 对中 **1 对 > 0.85**，2 对 > 0.75（R-192/R-193，R-289/R-290） |
| 5 条 open gap 与 304 条 resolved 的最高相似度 | **0.09 / 0.09 / 0.23 / 0.12 / 0.10** — 都是新问题，不是重开旧裁决 |
| 任务标题近重复（946 行） | 446,985 对中 **11 对 ≥ 0.70**，且多为合理的平台变体（macOS/Windows/Linux/Harmony 各一行） |
| done 与 open 的近重复对 | **2 对**，均为 `canceled → done` 的重编号，不是返工 |

**解释（这是推断，不是实测）**：重复推导如果发生，发生在 Agent 的**阅读与推理**里，不发生在产物里。Agent 读不到结论 → 它可能重新想一遍、或者干脆基于错误前提干活，但不会写第二条一样的记录，因为它**根本不知道第一条存在**。这也是为什么"重复任务率"这个指标可能永远测不到——成本是隐性的。

因此：**"减少重复"不能作为验收指标，只能作为假设。** 可验收的是 §1.2/§1.3 的可达性指标（下一条结论能否在 N 字节内被拿到）。

---

## 2. 中文检索的召回边界（零分词依赖，实测）

### 2.1 测试方法

- 语料：mote 309 条记录，`text + resolution` 共 **398,818 B**。
- 查询：946 个任务中，取「至少被一条记录点名过 `T-NNN`」且标题 ≥6 字符的 **130 个任务**，查询串 = `title + acceptance`。
- 真值：点名了该任务 id 的记录集合（平均 2.19 条/任务，p50=2，p90=4，max=8）。
- **消融**：建索引前把所有 `T-\d{3,5}` 替换成 `TASK`，防止检索靠 id 作弊。消融前后 recall@3 只差 0.7 个百分点（71.5→70.8），说明分数不是 id 匹配撑起来的。

### 2.2 三种零依赖手段的实测

| 方法 | recall@3 | recall@5 | MRR | 单关键词命中 |
|---|---:|---:|---:|---|
| 字符 bigram + BM25 | **70.8%** | **76.9%** | **0.642** | ✅ 命中（"破坏性变更" 5 条，"门禁" 5 条） |
| unicode61 语义（连续汉字 = 1 token） | 64.6% | 68.5% | 0.535 | ❌ "破坏性" 归零（与另一子任务在 FTS5 上的实测一致） |
| 子串 bigram 计数（无排序） | 54.6% | 61.5% | 0.502 | ✅ 精确子串命中，但无法排序、无法处理改写 |

unicode61 模拟能拿到 64.6% 而不是 0，原因很具体：这份语料里 title 与记录都夹着大量 ASCII 技术词（VAP、GPU、WebGL2、externref）和数字，这些被正常切词并命中。**在纯中文语料上，unicode61 的实际召回会退到接近 0**——这正是"上 FTS5 就有 BM25"的陷阱。

### 2.3 结论：召回上限在哪

- **bigram BM25 是零依赖词法检索的上限**：recall@3 ≈ 71%，recall@5 ≈ 77%。再往上要靠语义（embedding），而 §约束排除。
- **77% 不够当唯一通道**：每 4 个任务就有 1 个拿不到它自己那条结论。所以显式引用 join 必须是主通道，bigram 只补 join 覆盖不到的空白。
- **性能不是问题**：309 条 / 399 KB，加载 5.6 ms + 建索引 25.1 ms，查询 **0.03 ms**。不需要持久化索引、不需要 FTS5、不需要缓存文件。按 10× 语料（3,000 条）线性外推约 300 ms，届时再考虑缓存。

### 2.4 可直接落地的分词器（无依赖，约 12 行）

```js
function tokenize(s) {
  const out = [];
  for (const run of s.toLowerCase().match(/[\u4e00-\u9fff]+|[a-z0-9_]+/g) ?? []) {
    if (/[\u4e00-\u9fff]/.test(run[0])) {
      if (run.length === 1) out.push(run);
      for (let i = 0; i < run.length - 1; i += 1) out.push(run.slice(i, i + 2)); // 汉字二元组
    } else out.push(run); // 英文/数字整词
  }
  return out;
}
```

要点：汉字取二元组（"破坏性" → 破坏/坏性），英文/数字保持整词。索引词表 21,029 项（本语料），仍是纯内存结构。

### 2.5 每种查询面的中文召回边界（直接回答父票据的提问）

| 面 | 中文下的真实边界 | 成本 |
|---|---|---|
| 按任务（`fromTask`） | 覆盖 3.9% 记录；精确但通道基本是空的 | ~0 |
| 按任务（正文点名 join） | 覆盖 42.7% 任务、94.5% 记录；精确、可解释（"R-003 点名了 T-955"） | ~0（正则） |
| 按 kind/severity/status | **不是检索，只是过滤**。能把 519 KB 降到 103 KB，仍不可注入 | 10 ms |
| 按标签 | **Trellis 没有标签字段**。新增需改 schema + 写时成本，收益未证；不建议现在做 | — |
| 按关键词子串 | 精确词 100% 精确率、可命中中文（≥2 字符）；无排序、无改写容忍；bag-of-bigram 计数只有 54.6% | 3 ms |
| 按关键词 bigram BM25 | 70.8%@3 / 76.9%@5；有排序、容忍部分改写 | 31 ms |
| 注入当前任务相关结论 | 取决于上面哪条通道供料；指针 0.6 KB/任务，全文 4.7 KB/任务 | — |

---

## 3. 业界做法（每条带一手来源）

### 3.1 决策日志的第一性结构：**索引 + 状态**，而不是"存起来"

Michael Nygard 2011 年的原始提案（ADR 的源头）把问题定义得和这里一模一样：新人面对旧决策只有两种选择——"盲目接受"或"盲目改掉"；并明确要求每条决策带 **Status**（proposed/accepted/deprecated/**superseded**），且"如果决策被推翻，保留旧的，标记为 superseded"。
<https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions>

ADR 社区把"index"当作定义的一部分：*"The collection of ADRs created and maintained in a project constitute its **decision log**."*
<https://adr.github.io/>

AWS 的 ADR 规范把"防重复讨论"写成了流程目标：被拒绝的 ADR 要**写明拒绝理由**，目的是 "prevent future discussions on the same topic"；已接受的 ADR 变成**不可变**，要改只能新开一条并 supersede。
<https://docs.aws.amazon.com/prescriptive-guidance/latest/architectural-decision-records/adr-process.html>

→ 对应到 Trellis：`resolve` 已经做了"不可变 + 理由"（append-only + `resolution` 文本）。**缺的不是记录结构，是索引面。**

### 3.2 索引的规模上限有公开样本

| 系统 | 索引形态 | 规模 |
|---|---|---|
| Python PEP 0 | 单页索引，按状态分组（Active/Accepted/Deferred/Rejected/Superseded/Withdrawn） | **749 个唯一 PEP 编号**，HTML 420 KB / 纯文本 78 KB |
| Rust RFCs | "RFC Book + **Active RFC List**" | 数百条 |
| Kubernetes Enhancements | 按 SIG 组织的 KEP 跟踪仓库 | 数百条 |

<https://peps.python.org/pep-0000/> · <https://github.com/rust-lang/rfcs> · <https://github.com/kubernetes/enhancements>

**一个覆盖 749 个 PEP 编号的索引页 ≈ 78 KB 文本**——这正是 §4 里"索引可以存在、但不能每次全量注入"的量级佐证：索引是给人/给 Agent **按需打开**的，不是常驻的。

### 3.3 两层结构：**标题 skim，正文 dive**（这是一手原话）

AWS ADR 流程对"决策日志怎么被读"的描述：

> "Project members **skim the headlines** of each ADR to get an overview of the project context. They **read the ADRs to dive deep** into project implementations and design choices."

<https://docs.aws.amazon.com/prescriptive-guidance/latest/architectural-decision-records/adr-process.html>

这不是比喻，是产品化的两层检索协议：一行标题做广度，单条正文做深度。

### 3.4 生产系统里的"强制上限 + 按需取正文"：Claude Code 的 memory

这是与 Trellis 最接近的、可验证的实现（官方文档，2026）：

- 目录结构：**`MEMORY.md` 索引（一条记忆一行）+ 每条记忆一个 topic 文件**。
- 会话启动只加载 **`MEMORY.md` 的前 200 行或 25 KB（先到者为准）**。
- **topic 文件启动时不加载**，Claude 用普通文件工具按需读取。
- 超限的处理很硬：写入仍成功，但**下次加载会把超限部分丢掉**，并报错要求重写索引；提示词是 "keep one line per entry, move detail into topic files, and merge or drop stale entries"。

<https://docs.claude.com/en/docs/claude-code/memory>

同页还有两条与本题直接相关的判断：

- "Treat CLAUDE.md as the place you write down **what you'd otherwise re-explain**." —— 把"重复解释"当成要消灭的浪费，与本票据同构。
- "target under 200 lines per CLAUDE.md file. **Longer files consume more context and reduce adherence.** Move instructions that matter for only part of the codebase into **path-scoped rules, which load only when Claude works with matching files**." —— 按作用域加载的官方依据。

### 3.5 按作用域注入是跨厂商共识

- Claude Code：path-scoped rules "load only when Claude works with matching files"（同上）。
- AGENTS.md（60k+ 项目采用）：**嵌套文件、就近生效**——"The closest AGENTS.md to the edited file wins"；OpenAI 主仓有 88 个 AGENTS.md。
  <https://agents.md/>

→ 对 Trellis 的含义：注入的粒度应是**当前任务**，不是当前项目。

### 3.6 为什么不能"反正窗口大，全塞进去"

- Chroma 技术报告，18 个模型（含 GPT-4.1 / Claude 4 / Gemini 2.5 / Qwen3）：**"Across all experiments, model performance consistently degrades with increasing input length."** 且 needle 与问题的相似度越低，退化越快。
  <https://research.trychroma.com/context-rot>
- Anthropic 的工程总结把同一现象命名为 **context rot**，并给出方向：**progressive disclosure** + just-in-time 检索，"find the smallest set of high-signal tokens"。
  <https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>
- Lost in the Middle：相关信息落在长上下文中间时性能显著下降（TACL 2023）。
  <https://arxiv.org/abs/2307.03172>

→ 519 KB 全量列表不只是"贵"，它落在**性能会退化**的区间；而"把最重要的结论放在注入块的开头"也不是审美问题（Lost in the Middle）。

### 3.7 为什么词法检索仍然是基线（不是落后方案）

- BEIR（NeurIPS 2021，18 数据集 / 10 检索系统）：**"BM25 is a robust baseline"**，dense/sparse 在零样本跨域上经常更差。
  <https://arxiv.org/abs/2104.08663>
- Anthropic Contextual Retrieval：混合 **BM25 + embedding**，并在 BM25 之前给 chunk 加 50–100 token 的上文；失败检索率 **-49%**，加 rerank **-67%**。原文特别指出 BM25 擅长"unique identifiers or technical terms"（例：`TS-999`）。
  <https://www.anthropic.com/news/contextual-retrieval>
- Mem0（LOCOMO）：相对 OpenAI memory 的 LLM-as-judge **+26%**，p95 延迟 **-91%**，token 成本 **-90%+**（对比 full-context）。
  <https://arxiv.org/abs/2504.19413>
- LongMemEval（ICLR 2025）：长会话记忆上商业助手与长上下文模型有 **~30% 准确率下降**；并把记忆拆成 **indexing / retrieval / reading** 三段——与本票据的"查询面"问题是同一分解。
  <https://arxiv.org/abs/2410.10813>

→ 词法（bigram BM25）不是"退而求其次"，它是 BEIR 意义上的强基线，且**在 identifier 类查询上优于向量**。Trellis 的 `R-NNN`、`T-NNN`、路径、错误码恰好全是 identifier。

### 3.8 事故复盘侧的旁证：结论必须**被检索到**

Google SRE 书第 16 章：复盘文档要进"a team or organization **repository of past incidents**"，且明确 "Transparent sharing makes it easier for others **to find and learn from** the postmortem"。
<https://sre.google/sre-book/postmortem-culture/>

---

## 4. 选择：双通道 + 指针注入

### 4.1 五个候选的正面比较（用本仓库实测数）

| 候选 | 覆盖 | 单次成本 | 中文召回 | 判定 |
|---|---|---|---|---|
| A 全量列表 | 100% | **519 KB** | — | ❌ 装不进窗口 |
| B 按任务（`fromTask`） | **3.9%** | ~0 | 精确 | ❌ 通道是空的 |
| C 按任务（正文点名 join） | **42.7% 任务 / 94.5% 记录** | ~0（正则） | 精确、可解释 | ✅ 主通道 |
| D 关键词（bigram BM25） | 语料内任意命中 | 31 ms + 0.6 KB | 70.8%@3 | ✅ 辅通道 |
| E 自动注入（无上限） | 取决于供料 | 4.7 KB/任务（全文） | — | ⚠️ 只注指针则可行 |
| **C+D+E(指针)** | **并集** | **≈0.6 KB/任务** | 70.8%@3 + 精确 join | ✅ **选这个** |

### 4.2 具体改动（四件事，都可零依赖落地）

**① 读路径的 join（核心，改动最小、收益最大）**

`relatedRecords(root, task)` = 三个来源的有序并集，截断到 5 条：

1. `fromTask === task.id`（12 条，高精度）
2. 正文/结论命中 `\bT-<id>\b`（292 条，覆盖 42.7% 任务）—— 纯正则，无需迁移、无需改 schema
3. bigram BM25 over `title + acceptance` 的 top-2（补上 57% 没有任何记录点名的任务）

排序：① > ② > ③；同组内按 `resolvedAt` 倒序（新结论优先）。**不做**任何写时迁移或历史回填——append-only 账本不该被改写，join 是读时计算。

**② `task show --context` 必须真的打印它**

现在 `printTaskShow` 一行 record 都不打（§1.2）。补一段：

```
related conclusions (3):
  R-003 [decision/resolved] VAP 下线前置五项 → ①按等价证据已够…  (T-955,T-956)
  R-002 [decision/resolved] S7 五项破坏性变更 → 全部直接改、删旧…  (T-971)
  read full: trellis record show R-003 --json
```

每行 ≤120 字符；分辨率字段截断在 80 字符处，以 `…` 结尾。这是 §3.3 "skim headlines" 的实现。

**③ `next --json` 只给 id**

每个 ready 任务加 `related: ["R-003","R-002"]`（≤3 个，约 40 B/任务）。**不放正文**——`next` 是批量视图，走 §3.4 的"索引层"；选定任务后再走 `task show` 取正文。

**④ 新增两个命令 / 两个 MCP 工具**

| 命令 | 形态 | 预算 |
|---|---|---|
| `record search <terms>` | bigram BM25，默认 top-5，一行一条 | ≤2 KB |
| `record show R-NNN` | 单条全文（**现在没有这个子命令**，只能 `record list` 全量 519 KB） | ≤2 KB |
| MCP `trellis_record_search` | 同 `record search`，供 MCP 面使用 | 同上 |
| `status` 增一行 | `records: 5 open / 304 resolved (54 decisions)` | <100 B |

`record search` 的排序输出带 `score`，但**不暴露分数给 Agent 决策**——只用于排序，避免"分数低就当没有"。

### 4.3 预算（硬上限，可写进 SPEC）

| 面 | 上限 | 依据 |
|---|---:|---|
| 单任务注入 | **≤1 KB**（5 条 × ≤200 B） | 实测一行 211 B |
| `record search` 默认 | ≤2 KB | 5 条一行 |
| `next --json` 增量 | ≤40 B/任务 | 只给 id |
| 全量索引 | 不作为常驻注入；只在 `record list --json` 输出 | 519 KB 实测 |
| 超限行为 | **截断 + 明示**（`+7 more; trellis record search`），不静默 | 见 `local-findings.md` 的"命令报成功而状态没变"缺陷族 |

### 4.4 验收与负控（按 AGENTS.md：规则必须能红）

1. 负控：构造一个 3 条记录都点名 `T-001` 的 fixture，`task show T-001 --context` 必须打印 3 条；删掉点名后必须打印 0 条并输出 `no related conclusions`（**不能**静默空）。
2. 负控：bigram 检索对"破坏性"必须命中 R-002；unicode61 实现对同一词必须 0 命中（保留为对照测试，证明分词器是必要的）。
3. 预算测试：`next --json` 增量超过 40 B/任务、`task show` 注入超过 1 KB → 测试失败。
4. 语义测试：`record show R-002` 输出 ≤ 单条正文；不存在时必须报 `RECORD_UNKNOWN`（沿用现有错误码）。

---

## 5. 置信度与推翻条件

| 结论 | 置信度 | 什么证据会推翻它 |
|---|---:|---|
| 全量列表不可行 | 0.95 | 若某项目的已裁决结论总数 <50 且平均长度 <100 字符，全量 <5 KB，则全量反而是正解 |
| `fromTask` 单通道不可行 | 0.95 | 若另一个项目 90%+ 的记录都有 `fromTask`（写时强制），按任务查询就够了，无需正文 join |
| 正文点名 join 的高覆盖可迁移 | 0.8 | 若新项目里记录**不**在正文引用任务号（点名率 <50%），join 塌掉 → 必须回到 bigram 或写时强制 `--from` |
| bigram BM25 是零依赖上限 | 0.85 | 若在 ≥50 条人工标注的"这条记录相关"样本上 recall@3 < 40%，词法层不值得做主辅通道 |
| 注入指针能减少重复推导 | **0.5** | 见下 |

**D6 的专门推翻条件（这是唯一需要实验的结论）**：取 mote 的 10 个 ready 任务，两组 Agent（有/无 related 注入）各做一遍，比较 (a) 新增记录与既有结论的重复度，(b) 重复创建的任务数，(c) 人工判定"是否重走了已裁决的岔路"。若三组指标无差异 → 砍掉注入，只保留 `record show` + `record search`（把成本从"每次注入"降为"按需查询"）。

**注意**：§1.4 已经表明"重复记录"这个指标在真实数据上是**测不出来**的（1/47,586）。所以 A/B 的主指标必须是 (c) 人工判定或 (b) 任务重复，不能是 (a)。

---

## 6. 没有回答的

- **写时该不该强制 `--from`**：`record add` 目前 `--from` 可选，这是 3.9% 覆盖率的直接原因。强制会挡住 gate 级/评审级的记录（它们不属于任何任务）。折中方案（按当前持租约的任务自动填）未验证，且 `record` 与 `lease` 的耦合会破坏分层——**建议不在本期做**，先用读时 join。
- **标签（tag）**：Trellis 记录没有标签字段。加标签意味着写时成本 + schema 变更，而本报告没有任何证据表明"按标签"能比"按任务 + bigram"召回更好。**不建议现在做。**
- **语义检索**：受"零依赖/离线/可 diff"约束排除。若将来解禁，§3.7 表明正确形态是 **hybrid（BM25 + embedding + rerank）**，不是纯向量。
- **`RECORD#R-NNN` 零引用**是否是 SPEC 规则 16 的执行缺陷（`plan coverage` 只统计 `ROADMAP#`），需要 04/09 票据的契约视角判断，本票据只能给出计数。

---

## 7. 来源（全部一手，2026-12-12 读取）

**协议 / 规范**
1. Michael Nygard, *Documenting Architecture Decisions*, 2011 — <https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions>
2. ADR GitHub Organization（decision log 定义）— <https://adr.github.io/>
3. AWS Prescriptive Guidance, *Architectural decision record process* — <https://docs.aws.amazon.com/prescriptive-guidance/latest/architectural-decision-records/adr-process.html>
4. adr-tools（supersede + status 变更）— <https://github.com/npryce/adr-tools>
5. MADR 模板 — <https://github.com/adr/madr>
6. Python PEP 0 索引（749 条，按状态分组）— <https://peps.python.org/pep-0000/>
7. Rust RFCs（Active RFC List）— <https://github.com/rust-lang/rfcs>
8. Kubernetes Enhancements（KEP 跟踪）— <https://github.com/kubernetes/enhancements>

**Agent 记忆 / 上下文工程（第一方文档）**
9. Claude Code Memory（MEMORY.md 索引、200 行/25 KB 上限、topic 文件按需读、path-scoped rules）— <https://docs.claude.com/en/docs/claude-code/memory>
10. Anthropic Engineering, *Effective context engineering for AI agents*（context rot、progressive disclosure、just-in-time）— <https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>
11. Anthropic, *Introducing Contextual Retrieval*（-49% / -67%；BM25 擅长 identifier）— <https://www.anthropic.com/news/contextual-retrieval>
12. AGENTS.md（嵌套、就近生效）— <https://agents.md/>

**检索质量 / 长上下文（论文与技术报告）**
13. BEIR, NeurIPS 2021 — <https://arxiv.org/abs/2104.08663>
14. Mem0, LOCOMO — <https://arxiv.org/abs/2504.19413>
15. LongMemEval, ICLR 2025 — <https://arxiv.org/abs/2410.10813>
16. Chroma, *Context Rot*（18 模型）— <https://research.trychroma.com/context-rot>
17. *Lost in the Middle*, TACL 2023 — <https://arxiv.org/abs/2307.03172>

**运维实践**
18. Google SRE Book, ch.16 *Postmortem Culture* — <https://sre.google/sre-book/postmortem-culture/>

**本仓库（代码与实测）**
- `src/core/records.mjs`（`listRecords` 支持 `status/kind/fromTask/severity`；`recordSummary` 只数 open）
- `src/core/project.mjs:839`（status 只给 open 计数）、`:1432`（taskShow 只按 `fromTask` 取）、`:1854/:1859`（finish 会写 fromTask）
- `src/cli.mjs:493`（status 打印 open）、`:820`（record 子命令只有 list/add/resolve）
- `skills/trellis/SKILL.md:74`（"records resolved from that task" —— 与实现不符）
- mote `.trellis/records.jsonl` 615 行、`.trellis/docs/TASKS.md` 946 个任务行（只读测量）
