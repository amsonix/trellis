# 08 — 长时程记忆的载体：在"本地文件 / 零依赖 / 可 diff"下选什么

调研时间 2026-12-12。实测环境：Node v26.5.0（内置 SQLite 3.53.3），数据源 `Documents/mote/.trellis`（只读）。
一句话：**载体不换，换的是"索引在进程内、结论挂到任务上"。** SQLite / 图 / 向量三条路都被实测或一手事实否掉，而否掉它们的理由不是性能，是四条硬约束本身（本地文件 / 零依赖 / 可 diff / 可离线）。

---

## 结论（先给答案）

| # | 问题 | 选择 | 置信度 |
|---|---|---|---|
| 1 | 记忆放在哪 | 保持 `records.jsonl` 为唯一真源；索引**进程内即时构建**，不落任何新文件 | 0.85 |
| 2 | 要不要 SQLite | **不要**作为存储。可作为将来 >5k 条时的 gitignore 派生缓存 | 0.90 |
| 3 | 要不要嵌入式图 | **不要**。Kùzu 上游已归档；实际图只有 309 点 + 1,411 任务行，40 行 BFS 足够 | 0.95 |
| 4 | 要不要向量/嵌入 | **现在不要**。唯一合规路径是静态嵌入（3 MB，MIT），但它要先自写分词器 | 0.80 |
| 5 | 纯文本检索的上限 | 已知标识符 **8/8**；纯概念查询 **5/8 @5、6/8 @10**，且 2/8 是**零重叠**、加 k 也救不回 | 0.75 |
| 6 | 最高杠杆的单点改动 | `record add` 强制写 `fromTask`（今天只有 **12/309** 条有） | 0.75 |

---

## 1. 先把"14 MB"拆开：载体不是体积问题

父票据的前提是"records 354 条、audit 7194 行、.trellis 14 MB"。实测拆解后，**records 只占 3.4%**：

| 路径 | 实测 | 说明 |
|---|---|---|
| `docs/` | 4.7 MB | 其中 `TASKS.md` **4,412,137 B**（单文件） |
| `evidence/` | 5.0 MB | **1,278 个文件**（一记录一文件） |
| `tools/` | 2.1 MB | |
| `audit.jsonl` | 1,337,971 B | 7,197 行，约 186 B/行 |
| `state.json` | 265,227 B | 派生索引 |
| `leases.archive.jsonl` | 438,779 B | |
| **`records.jsonl`** | **486,519 B** | 615 事件行，**3.4%** |

所以：**把 records 换成任何数据库都省不下空间**，SQLite 反而更大（见 §3.2 实测 1.28×）。体积问题在 `TASKS.md`（归 03）与 `evidence/`（一记录一文件），不在记忆载体。

### 1.1 数字更正：是 309 条，不是 354 条

`records.jsonl` 615 行的构成是 `add` 309 + `resolve` 306。去重后 **309 条记录（54 decision + 255 gap），已 resolve 304 条，仍 open 5 条**。（父票据的 354 与本文件同目录 `02-decision-retrieval.md` 的 304 resolved 一致，354 应为早期口径。）

### 1.2 但检索载荷是真的

| 指标 | 实测 |
|---|---|
| 309 条 `text` 合计 | 124,586 字符 / 209,605 B |
| 均值 / p50 / p90 / max | 403 / 370 / 689 / 1,023 字符 |
| 整库读一遍 | **约 11–17 万 token** |
| 带 `fromTask` 的记录 | **12 / 309（3.9%）** |

整库塞进上下文不划算，检索确实必要 —— 但瓶颈不在"存不下"，在"取不出来"。

---

## 2. 载体选型前必须先过的关：中文分词

这一节是全部结论的地基。**没有它，"上 SQLite 就有 BM25" 是假的。**

本机实测（Node v26.5.0 内置 SQLite 3.53.3，FTS5 已编译进去）：

| 手段 | 查询 | 命中 |
|---|---|---|
| FTS5 默认 `unicode61` | `破坏性` | **0** |
| FTS5 默认 `unicode61` | `"破坏性变更"` | **0** |
| FTS5 `trigram` | `门禁`（2 字） | **0** |
| FTS5 `trigram` | `流程缺`（3 字） | 1 |

原因在源码里，不在配置里：`unicode61` 把**连续的字母数字字符**当作一个 token（<https://github.com/sqlite/sqlite/blob/master/ext/fts5/fts5_tokenize.c>），而汉字属 Unicode `Lo`，于是"五项破坏性变更"整段成为**一个 token**（实测 `fts5vocab` 里它确实是一条词）。`trigram` 按 3 字符切（源码注释 *"Contains 3 characters"*），所以 2 字查询恒为空。

**结论：任何中文记忆载体，分词方案是前置决策，不是实现细节。** 实测可行的零依赖方案是 JS 侧 bigram（把"门禁自批"切成 `门禁 禁自 自批`），再交给 `unicode61` 或自写 BM25。本报告 §5 的全部数字都基于这个分词器。

同目录 `02-decision-retrieval.md` §2 已对"零依赖中文召回"做过独立实测，本文不重复其方法，只给载体结论。

---

## 3. 四种载体，逐一结账

### 3.1 纯文本（JSONL/Markdown）+ 索引 —— 选它

**成本**（本机实测，309 条真实记录）：

| 项 | 数值 |
|---|---|
| 构建索引 | **20.8 ms**（词表 15,572，postings 33,993） |
| 查询延迟 | **0.015 ms**（中位数） |
| 新增文件 | 0 |
| 新增依赖 | 0 |
| 新增字节（入库） | 0（索引不落盘） |

规模外推（同一实现，实测）：1,236 条 48.2 ms；4,944 条 164.9 ms —— **约 33 µs/条，线性**。5,000 条时 165 ms，对 CLI 可接受；50,000 条才需要缓存。

**收益**：可 diff、可 review、可 merge、可 grep、离线、零依赖 —— 四个硬约束全部满足，且没有引入任何新的失败面。

**判决**：**采用。** 注意一个反例：`evidence/` 的"一记录一文件"形态已经付出代价（1,278 个文件 / 5.0 MB，构建索引要从 1,278 次 open 开始）。**不要**把 records 改成 Markdown 一记录一文件；也**不要**生成 `DECISIONS.md` 这种自动汇总大文件——`TASKS.md` 4.41 MB 就是这条路的下场。

### 3.2 SQLite / `node:sqlite` —— 稳定性核实后否掉（作为存储）

**稳定性状态（Node 官方文档，逐版核对）**：

| Node 版本 | 状态 | 出处 |
|---|---|---|
| v22.5.0 | 引入，**需 `--experimental-sqlite`**，Stability **1.1** | <https://nodejs.org/docs/latest-v22.x/api/sqlite.html> |
| v22.13.0 / v23.4.0 | 去掉 flag，**仍是 1.1 experimental** | 同上（History 表） |
| **v24.15.0** | 升为 **1.2 Release candidate** | <https://nodejs.org/docs/latest-v24.x/api/sqlite.html> |
| **v25.7.0** | 1.2 RC | <https://nodejs.org/docs/latest/api/sqlite.html> |
| 当前 latest（v26.15.0） | 1.2 RC | 同上 |

**限制（同一手文档 + 本机实测）**：

1. **Node 20 上根本没有这个模块**（v22.5.0 才有）。Trellis 的 `package.json` 写 `"engines": {"node": ">=20"}` —— 硬依赖它会直接破掉既有承诺。
2. **API 在同一 major 内改过名**：v26.15 文档里是 `Database` / `Statement`，`DatabaseSync` 已是**弃用别名**（DEP0210、DEP0211，见 <https://nodejs.org/docs/latest/api/sqlite.html>）。而本机 **v26.5.0 只导出 `DatabaseSync`**（实测 `Object.keys(import('node:sqlite'))` = `DatabaseSync,Session,StatementSync,backup,constants,default`）。同一个 26.x 线里跨小版本就要改代码。
3. **全同步 API**："All APIs exposed by this class execute synchronously"（同上）—— 阻塞事件循环。
4. 扩展加载**默认关闭**，须 `allowExtension: true`（同上）；本机实测开启后走 `dlopen(...dylib)`。
5. 内置 SQLite 版本随 Node 走（本机 **3.53.3**），不是用户系统的那份。

**收益 vs 成本（本机实测，309 条）**：

| 项 | 手写 BM25 | SQLite FTS5 |
|---|---|---|
| 构建 | 20.8 ms | 8.1 ms |
| 召回（8 条关键词查询） | **8/8** | 8/8 |
| 召回（8 条概念查询） | **5/8** | 5/8 |
| Top-1 是否一致 | 8 条查询**全部一致** | 同左 |
| 落盘体积 | 0 | **622,592 B = JSONL 的 1.28×** |
| 可 diff | 行级 | **`Bin 278528 -> 278528 bytes`** |

**"可 diff"的代价是实测量出来的，不是假设**：21 次增量提交 + `git gc --aggressive` 后，JSONL 仓库 232 KB、SQLite 仓库 244 KB —— **存储几乎一样**（git 对二进制也能做 delta）。真正的代价是 review 与 merge：记录一条新结论，JSONL 的 diff 是 `records.jsonl | 1 +`，SQLite 的 diff 是 `Bin 278528 -> 278528 bytes / 0 insertions`。多人/多 Agent 并行时，二进制冲突只能整份二选一。

**判决**：**不作为存储。**（推翻条件见 §7。）若将来只是想要 SQL 聚合能力，正确形态是 **gitignore 的派生缓存**：`.trellis/cache/records.db`，从 JSONL 重建，永不成为真源。

许可证不是障碍：SQLite 是 **public domain**（<https://sqlite.org/copyright.html>；源码树 README 同述 <https://github.com/sqlite/sqlite>）。障碍全是上面五条工程约束。

### 3.3 嵌入式图 —— 否掉，且是硬否

| 候选 | 许可证 | 状态 |
|---|---|---|
| **Kùzu** | MIT | **已归档**。README 原文："We are archiving the KuzuDB project"；仓库 `archived: true`，最后 push **2025-10-10**（<https://github.com/kuzudb/kuzu>） |
| DuckDB | MIT | 活跃（<https://github.com/duckdb/duckdb>），但它是 OLAP 列存，不是图引擎，为"309 个点"引入它没有理由 |

而真正要表达的图有多大：**309 条记录、12 条有 `fromTask`、`TASKS.md` 1,411 个任务行（1,409 个唯一 id）**。这个规模用 `node:sqlite` 的递归 CTE 就能跑（本机实测 `WITH RECURSIVE` 正常），甚至 40 行 JS BFS 就够。**为 309 个点引入一个已归档的 C++ 引擎，是把维护风险换成不存在的性能收益。**

> 口径说明：本文的 1,411 行按 `^\|\s*T-<数字>` 逐行计数；`local-findings.md` 记 950、`02-decision-retrieval.md` 记 946，可能是解析器只认结构完整的行。**三者不一致本身就是个缺陷**（同一文件三种数法），但不属 08 的范围；引用时请以"行数/唯一 id 数 + 计数方法"一起给出。

### 3.4 轻量向量检索 —— 机制可行，账算不过来

三个部件分别结账（全部一手数据）：

**(a) 向量索引层**

| 方案 | 许可证 | 体积 | 结论 |
|---|---|---|---|
| `sqlite-vec` 0.1.9 | MIT OR Apache-2.0 | 包装 4,004 B；`darwin-arm64` **162,252 B**、`darwin-x64` 127,984 B | 单文件、可离线，**但每个平台一份二进制**，且仍是 **0.1.x**（<https://registry.npmjs.org/sqlite-vec/latest>、<https://github.com/asg017/sqlite-vec>） |
| `usearch` 2.26.5 | Apache-2.0 | **25,237,567 B**，native addon（node-gyp-build） | 需要按平台预编译 |
| `vectra` 0.15.0 | MIT | 2,182,380 B，但依赖含 `openai`、`@grpc/grpc-js`、`cheerio` | 与"离线零依赖"直接冲突 |

**(b) 嵌入模型（真正的成本所在）**

| 方案 | 许可证 | 体积 | 结论 |
|---|---|---|---|
| `transformers.js` 4.3.2 路线 | Apache-2.0 | 依赖 **`onnxruntime-node` 1.30.0，unpacked 307,626,018 B（≈308 MB）** + `sharp` | **直接违反零依赖**（<https://registry.npmjs.org/@huggingface/transformers/latest>、<https://registry.npmjs.org/onnxruntime-node/latest>） |
| Model2Vec 静态嵌入 | **MIT** | `blink-8M` 7.7M 参数 ≈ 30 MB；`blink-multilingual-64M` 64M 参数；`shimmer-multilingual` **3.0M 参数** | **唯一可能合规的路径**：推理是"token 查表 + 求和"，不需要 NN 运行时（<https://github.com/MinishLab/model2vec>） |

**(c) 所以"可离线、单文件的嵌入方案"存在吗？**

- **检索层：存在。** `sqlite-vec` 162 KB 单文件，或干脆不引入 —— Node 内置 SQLite 的 FTS5 就在那儿（本机实测可用）。
- **嵌入层：存在一条窄路，但要先自建两个部件。** `shimmer-multilingual`（3.0M 参数，MIT）按 int8 约 3 MB、fp32 约 12 MB，数学上是纯查表，**理论上可纯 JS 推理**。代价是：① 要移植 XLM-R/sentencepiece 分词器（unigram + Viterbi，约 300–500 行 + 词表文件）；② 权重是**二进制资产**，进仓库就破了"可 diff"，不进仓库就破了"可离线"；③ 需要一条权重分发/版本策略。
- **不存在的部分**：想吃 transformer 质量又不想带 ONNX Runtime —— 没有这条路，`onnxruntime-node` 308 MB 是硬门槛。

**判决**：**现在不引入。** 不是因为数学不行，是因为 §5 实测的差距只有 2–3 条查询，而成本是一个分词器移植 + 一份二进制资产 + 一套分发协议。

---

## 4. 三种纯文本手段的真实分工（不是竞争关系）

| 手段 | 擅长 | 上限 | 实测 |
|---|---|---|---|
| 正则 / 子串 | 已知**确切字符串**（`gate_all.sh`、`MEAN_SLACK`、`R-302`） | 必须一字不差 | 309 条全量扫描 **0.024 ms** —— 性能从来不是问题 |
| BM25（bigram） | 已知**词**，不知道哪条记录 | 查询与文档无共享 token 时恒为 0 | 见 §5 |
| 标签 / 字段（`kind` / `severity` / `fromTask` / 时间） | 已知**类别** | 需要有人先打标 | `fromTask` 覆盖率仅 **12/309** |

**它们的天花板不在算法，在"Agent 手里有什么"。** 真实失败模式是：Agent 只有一个概念，既没有确切串、也没有确切词、也没有标签。

---

## 5. 纯文本检索的上限（309 条真实语料实测）

测试集：8 条**关键词**查询（取记录里的稀有 token）+ 8 条**概念**查询（只给意思，不给记录里的词）。同一 BM25 实现（k1=1.2, b=0.75，与 SQLite 源码一致：<https://github.com/sqlite/sqlite/blob/master/ext/fts5/fts5_aux.c>）。

```
关键词  目标排名 = 1,1,4,1,1,1,1,4     recall@5 = 8/8   recall@10 = 8/8
概念    目标排名 = ∞,5,∞,2,1,1,3,6     recall@5 = 5/8   recall@10 = 6/8   recall@20 = 6/8   recall@50 = 6/8
```

三个可直接引用的结论：

1. **只要共享一个稀有 token，BM25 近乎完美**（8/8，且 6 条排第 1）。所以 `record search` 一旦存在，"我知道那个文件名/任务号"的查询就解决了。
2. **概念查询的上限由"是否零重叠"决定，不是由 k 决定。** 两条 `∞` 的查询，把 k 提到 50 也还是 0 —— 因为查询与文档的 token 集合**交集为空**。
3. **零重叠的两条，都是语言错位**：`R-200` 的正文是纯英文（"AudioPipe still has 0 production consumers"），而查询是中文；`R-302` 正文同样是英文。**语料是中英混写的，这一条比任何算法都重要。**

### 5.1 一个已验证、零成本的桥接

`R-200` 的 `fromTask = T-1203`，而 `T-1203` 的任务标题是中文（"…把 AudioPipe 变成有生产消费者的模块"）。实测：

```
查询 tokens ∩ R-200 正文 tokens      = []        ← 零重叠，BM25 永远找不到
查询 tokens ∩ T-1203 标题 tokens     = ['的模','模块']   ← 有桥
```

**端到端实测（把 T-1203 标题拼进 R-200 的索引文档，重排同一查询）**：

| | 结果 |
|---|---|
| 只有正文 | **未命中**（top-3 = R-107, R-194, R-151） |
| 正文 + 任务标题 | **第 2 名**（top-3 = R-107, **R-200**, R-194） |

代价是零（标题已经在 `TASKS.md` 里），前提是 `fromTask` 被写下来 —— 而今天只有 **12/309（3.9%）** 写了。

这就是为什么 §0 把"强制 `fromTask`"列为最高杠杆的单点改动：它同时修好了**可达性**（记录能被搜到）和**上下文**（搜到记录后能顺着任务号找到证据与审计）。

---

## 6. 可执行方案

### A. 现在做（v0.10，零依赖，约 300 行）

1. **`src/core/records/index.mjs`**：CJK bigram + 拉丁词分词、BM25(k1=1.2,b=0.75)、字段加权（`text`×1.0，来源任务标题×0.6，`id`/`kind`/`severity` 精确命中加成）。进程内构建，**不落盘**。
2. **`trellis record search <query> [--kind] [--severity] [--state] [--limit]`** + MCP `trellis_record_search`，返回 `id / kind / severity / 一行结论 / fromTask / resolved 时间`。默认 `--limit 10`（实测 5→10 多救回 1/8 条）。
3. **`next` 注入 `relatedDecisions`**：对每个 ready 任务，按 `scope` 路径 token + 标题 token 取 top-3 已 resolve 记录。**这一条是止痛点**——Agent 不必"想起来去搜"。
4. **`record add` 在有租约时强制 `fromTask`**（或默认取当前租约的任务），否则拒绝写入。现状 12/309。
5. **写入约定**：每条记录第一句必须是**结论行**（人话，含被改的文件名/任务号）。这直接决定 BM25 的命中面。

**验收**：概念查询基线 5/8 @5 → 目标 **≥6/8 @5**（补 12 条真实"这是不是已经定过"的问题，跑前后对比）。
**负控（AGENTS.md：规则必须能红）**：空查询、纯停用词、零命中查询必须返回**空**，不得退化成"返回全部 309 条"。

### B. 触发条件满足再做

| 方案 | 触发条件 | 形态 |
|---|---|---|
| SQLite 派生缓存 | records > 5,000（实测构建 165 ms 起）或需要跨 `evidence`/`audit` 的 SQL 聚合 | `.trellis/cache/records.db`，**gitignore**，从 JSONL 重建，删除后功能不受影响 |
| 静态嵌入 | 中英混写查询占比 > 20% **且** recall@10 < 70% | `shimmer-multilingual`（3 MB, MIT）+ 自写分词器，仍不引 npm 依赖 |

### C. 不做

SQLite 作为真源 · Kùzu（已归档）· DuckDB · `onnxruntime-node` / `transformers.js` · `usearch` / `vectra` · 一记录一 Markdown 文件 · 自动生成的 `DECISIONS.md` 大文件。

---

## 7. 置信度与推翻条件

| 结论 | 置信度 | 什么证据会推翻它 |
|---|---|---|
| JSONL + 进程内 bigram BM25 | 0.85 | 50 条人工问题集上 recall@10 < 60%，**且**某个纯 JS 静态嵌入在 <5 ms/查询、<5 MB 体积下做到 >85% —— 那时模型才配得上成本 |
| 不做 SQLite 存储 | 0.90 | 项目接受二进制资产进仓库，**且** engines 提到 `>=24.15`（RC 起点）。届时 FTS5+bigram 质量与手写实现**完全相同**（实测 5/8 vs 5/8、8/8 vs 8/8），少写 150 行——那就该用 SQLite |
| 不做嵌入式图 | 0.95 | Kùzu 被 fork 复活并发布 ≥1.0，**且**出现 >10⁵ 边、多跳主导的查询 |
| 不做向量 | 0.80 | 出现"纯 JS 前端 + <5 MB 权重 + <1 ms/查询"的静态嵌入，并在 50 条问题集上比 bigram BM25 **高 15 个百分点以上** |
| 强制 `fromTask` 是最高杠杆 | 0.75 | 机制已端到端证实（§5.1：未命中 → 第 2 名），但**效应量未测**：若补全 `fromTask` 后概念查询召回仍停在 6/8，则它只是卫生问题，不是杠杆 |

---

## 8. 没回答的

1. **没有测"省了多少 token / 多少轮"** —— 那要等 §6.A 落地后，用真实 Agent 跑前后对比。本文只证明了"取不出来"，没证明"取出来能省多少"。
2. **n=8、单标注者**：概念查询的 5/8 与 6/8 置信区间很宽，只能当方向，不能当基准。
3. **`sqlite.org` 文档页在本环境不可达**（curl 超时/空响应、`web_fetch` 也超时）。FTS5 的相关结论改由**源码**（`fts5_aux.c`、`fts5_tokenize.c`）+ **本机实测**支撑；唯一读通的官方页是 <https://sqlite.org/copyright.html>。未读的页（如 `formatchng.html`、`fts5.html`）不作为任何结论的依据。
4. **未测**：`model2vec` 在中文语料上的实际召回（本机无 ML 运行时）、`sqlite-vec` 的检索质量、`onnxruntime-node` 的实际加载。
5. **未跑仓库测试**（按指令）；本文所有脚本都在 `/tmp`，未改动仓库任何文件。

---

## 9. 来源（全部一手，2026-12-12 读取）

**Node.js 官方文档**
1. `node:sqlite`（1.2 Release candidate；`DatabaseSync` 已弃用为 `Database` 别名，DEP0210/DEP0211；全同步 API；`allowExtension`/`loadExtension`）— <https://nodejs.org/docs/latest/api/sqlite.html>
2. `node:sqlite` v24（History：v24.15.0 升为 release candidate；v23.4.0/v22.13.0 去 flag）— <https://nodejs.org/docs/latest-v24.x/api/sqlite.html>
3. `node:sqlite` v22（History：v22.5.0 引入，需 `--experimental-sqlite`，Stability 1.1）— <https://nodejs.org/docs/latest-v22.x/api/sqlite.html>

**SQLite**
4. 版权（public domain，逐字："SQLite is in the Public Domain"）— <https://sqlite.org/copyright.html>
5. 官方 Git 镜像（README："The SQLite source code is in the public domain"）— <https://github.com/sqlite/sqlite>
6. FTS5 bm25 实现（`k1 = 1.2`, `b = 0.75`，详见 `fts5_aux.c` 第 725–726 行）— <https://github.com/sqlite/sqlite/blob/master/ext/fts5/fts5_aux.c>
7. FTS5 分词器实现（`unicode61` 的 token 定义、`trigram` 的 3 字符窗口）— <https://github.com/sqlite/sqlite/blob/master/ext/fts5/fts5_tokenize.c>

**图 / 向量 / 嵌入（仓库与包清单）**
8. Kùzu（MIT；`archived: true`；README："We are archiving the KuzuDB project"；最后 push 2025-10-10）— <https://github.com/kuzudb/kuzu>
9. DuckDB（MIT，活跃，OLAP）— <https://github.com/duckdb/duckdb>
10. `sqlite-vec`（0.1.9，MIT OR Apache-2.0；darwin-arm64 二进制 162,252 B）— <https://registry.npmjs.org/sqlite-vec/latest>、<https://github.com/asg017/sqlite-vec>
11. `onnxruntime-node`（1.31.1，MIT，unpacked **307,626,018 B**）— <https://registry.npmjs.org/onnxruntime-node/latest>
12. `@huggingface/transformers`（4.3.2，依赖 `onnxruntime-node` 1.30.0 + `sharp`）— <https://registry.npmjs.org/@huggingface/transformers/latest>
13. Model2Vec（MIT；静态嵌入 = token 查表 + 求和；`blink-8M` 7.7M 参数 ≈30 MB；`blink-multilingual-64M`；`shimmer-multilingual` 3.0M 参数）— <https://github.com/MinishLab/model2vec>
14. `minisearch`（7.2.0，MIT，826,513 B，零依赖——参照实现体量）— <https://registry.npmjs.org/minisearch/latest>
15. `okapibm25`（2.2.0，MIT，82,271 B，零依赖）— <https://registry.npmjs.org/okapibm25/latest>
16. `usearch`（2.26.5，Apache-2.0，25,237,567 B，native addon）— <https://registry.npmjs.org/usearch/latest>
17. `vectra`（0.15.0，MIT，依赖含 `openai`/`@grpc/grpc-js`/`cheerio`）— <https://registry.npmjs.org/vectra/latest>

**本仓库与本机实测（只读）**
- `Documents/mote/.trellis/{records.jsonl,audit.jsonl,state.json,docs/TASKS.md,evidence/}` — 14 MB 拆解、309 条记录、12/309 `fromTask`、`T-1203` 标题桥接
- Node v26.5.0 内置 SQLite 3.53.3：FTS5/`trigram` 可用、`unicode61` 中文整段成词、`loadExtension` 需 `allowExtension`、导出仅 `DatabaseSync`
- 309 条语料上的 BM25 vs FTS5 对照、git 增量提交对照、规模外推（脚本位于 `/tmp`，未入库）
