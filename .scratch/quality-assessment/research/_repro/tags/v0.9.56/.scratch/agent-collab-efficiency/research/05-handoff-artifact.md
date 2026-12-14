# 05 — 多 Agent 交接的最小可验证产物

调研日期：2026-12-12。方法：一手文档（Anthropic / OpenAI / MCP / A2A / Claude Code 官方文档）+ 本仓库只读检视。
外部结论给 URL，本地结论给 `文件:行`。置信度只对"该不该这么做"下判断，并逐条给推翻条件。

---

## 0. 三个结论先行

1. **术语先纠正**：Trellis 的子 Agent 不是 handoff，是 *agent-as-tool*（delegation）。交接产物因此走 **tool result** 通道，而这个通道被 A2A 规范明文判定为"不可作为关键信息的可靠投递机制"。→ §1
2. **业界唯一一致的硬要求**：产出物走 artifact，消息里只放**轻量指针**。Anthropic、OpenAI、A2A 三家在这一点上措辞不同但结论相同。Trellis 的 `RP-NNN` + `index.jsonl` + `task show` 只回 `{count, latest:{id,at,path,by}}` 已经踩在正确形状上。→ §2
3. **Trellis 最缺的不是字段，是负控制**：`src/core/checks.mjs` 全文 0 处提及 report，`tasks.mjs` 0 处提及 report——报告缺失不会让任何东西变红。按仓库自己的规矩（AGENTS.md："A rule that cannot fail is not a rule"），当前机制是**惯例**而非**规则**，因此原始 bug（文本随会话丢失）在协议层面仍然完整存在。这是本次置信度最高的结论。→ §3.4

---

## 1. 术语：这是 delegation，不是 handoff

OpenAI Agents SDK 把两件事分开，并且明确说了什么时候用哪个：

- **Handoff**："Handoffs are represented as tools to the LLM."……发生时"it's as though the new agent takes over the conversation"。控制权**转移**。
  <https://openai.github.io/openai-agents-python/handoffs/>
- **Agents as tools**："A manager agent keeps control of the conversation and calls specialist agents through `Agent.as_tool()`."；"Use agents as tools when a specialist should help with a **bounded subtask** but should not take over the user-facing conversation."
  <https://openai.github.io/openai-agents-python/multi_agent/>
- 同一页还直接给出了本票据的架构映射："If you want **structured input for a nested specialist without transferring the conversation**, prefer `Agent.as_tool(parameters=...)`."

**结论 D1（置信度：高）**：Trellis 的子 Agent 属于 `Agent.as_tool` 模式。因此"交接产物"的载体不是对话轮次，而是**工具返回值 + 工具落盘的文件**。这决定了后文所有设计：不要把关键信息放在子 Agent 的最终一段话里，因为那段话就是一个 tool result。
**推翻条件**：若某宿主把子 Agent 的返回渲染成独立的、可回放的消息对象并持久化（而不只是 tool result），则"最终文本必然丢失"的前提减弱。

A2A 对此的表述最直接，值得原文引用（三句都在同一节）：

> "Messages SHOULD NOT be used to deliver task outputs. Results SHOULD BE returned using Artifacts associated with a Task."
> "Messages MUST NOT be considered a reliable delivery mechanism for critical information."
> "Clients using streaming to retrieve task updates MAY not receive all status update messages if the client is disconnected and then reconnects."

<https://a2a-protocol.org/latest/specification/>（§3.7 Messages and Artifacts）

---

## 2. 最小可验证产物应包含什么

### 2.1 先分清两种"四要素"

Anthropic 的四要素是**委派契约**（派活时给什么），不是交接产物（交回时给什么）：

> "Each subagent needs an objective, an output format, guidance on the tools and sources to use, and clear task boundaries. Without detailed task descriptions, agents duplicate work, leave gaps, or fail to find necessary information."

<https://www.anthropic.com/engineering/multi-agent-research-system>

这四要素对应 Trellis 的 `task add`（title/acceptance/scope/verification），**已经实现**。而本票据问的是回流方向：子 Agent 结束时交回什么。别把两者混为一谈——混了就会把 `acceptance` 当成交接字段，而 `acceptance` 是委派方的意图，不是执行方的结果。

### 2.2 交接产物长什么样：A2A Artifact 的结构基线

A2A `Artifact` 只有 5 个字段：`artifactId`（必填）、`name`、`description`、`parts`（必填，至少一个）、`metadata`。
<https://a2a-protocol.org/latest/specification/>（§4.1.7）

要点不是抄字段，而是抄它的**分层**：标识 + 人类可读名 + 内容 + 机器可读附加。A2A 不规定 `metadata` 里放什么——这正是 Trellis 该填的地方。

### 2.3 建议的头部：只放"能被程序判定"的字段

这是本文档的核心设计规则：

> **头部只放能被一条命令判 pass/fail 的字段；不能被程序判定的内容一律写进正文。**

理由：交接产物的价值在于"下一位 Agent 可以信任它而不必重做"。一份字段可以被校验，才谈得上"可验证"；不能被校验的字段只会让下一位 Agent 以为信息存在。按此规则，头部 6 个字段：

| 字段 | 回答什么问题 | 谁校验（可执行） | 缺失/为空的后果 |
|---|---|---|---|
| `task` | 这是哪个任务 | 任务在板子上存在（现有 `T-\d+` 已校验，`reports.mjs:72`） | 报告无法被 `task show` 带出 |
| `outcome` | 现在是完成、卡住还是半成品 | 必须 ∈ `done\|blocked\|partial` 且与 `task.status` 一致 | 下一位 Agent 不知道能不能接着做 → 重做 |
| `artifacts[]` | 我产出了哪些文件 | 每个 `path` 存在且 `sha256` 匹配 | 声称的产物不存在 → 静默断链 |
| `next` | 下一位的第一个动作 | 非空、单句 | 空 → 交接等于"你自己查吧" |
| `blockers[]` | 卡在哪 | `outcome=blocked` 时非空 | 卡点丢失，下一位重复踩坑 |
| `evidence[]` | 结论的证据 | 每个 `EV-xxx` 在 `evidence.jsonl` 存在且未 retract | 结论无凭据 |

现有 `reports.mjs:103-117` 生成的头是：`id / task / by / at / supersedes / source-file / sha256`。对照上表，**缺 `outcome`、`artifacts`、`next`、`blockers`、`evidence`**；其中 `sha256` 只对**输入**文件（`source-file`）做了哈希，没有对**产物**做哈希——所以当前的"可验证"只意味着"我拿到的输入没变"，不意味着"我声称的产出存在"。

### 2.4 长度上限

| 层 | 上限 | 依据 | 超限行为 |
|---|---|---|---|
| 头部 | 1 KB（≤12 键；单个 path ≤200 字符） | OpenAI 把 handoff 载荷定位为 "a **small** piece of model-generated metadata such as reason, language, priority, or summary"；MCP 把结构化请求限制为扁平原始类型 | 拒绝写入 |
| 正文 | 8 KB UTF-8（≈1.5–2k token，中英混排取保守值） | Anthropic：子 Agent "returns only a condensed, distilled summary of its work (**often 1,000-2,000 tokens**)" | **拒绝，不截断** |
| `task show` 里的指针 | ≤300 B（只回 id/at/path/by） | A2A 的 "lightweight references"；Anthropic 的同一建议 | 不进正文 |
| 历史报告数 | 不设上限，留在 index | A2A 明说 Task history 不保证持久，别把历史当唯一真相 | 分页/`--all` |

Anthropic 两处出处：
<https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>（1,000–2,000 token）
<https://www.anthropic.com/engineering/multi-agent-research-system>（appendix："pass lightweight references back to the coordinator"）

**D2（置信度：中）**：正文上限取 8 KB。这个数字是换算，不是实测阈值。**推翻条件**：票据 01 测出的工具返回阈值若明显偏离 2k token，则同步调整；或对 mote 现有 4 份报告做回放，若 >8 KB 的报告显著减少下一位 Agent 的追问，则上调。

**D3（置信度：高）**：超限**拒绝**而非截断。截断会制造仓库自己归档过的那类缺陷——"静默无效"（见 `local-findings.md` 缺陷 6）：命令报成功，实际最重要的那段没了。

---

## 3. "交接失败"的可检测类别

把"下一位 Agent 拿不到关键信息"拆成 5 类，每类给一个检测器。前四类可程序化，第五类不行。

| # | 失败 | 检测器 | 现状 |
|---|---|---|---|
| F1 | 根本没写报告 | 终态任务集 − 报告覆盖集 ≠ ∅ | **无检测**（见 §3.4） |
| F2 | 有报告但是空壳（`next`/`artifacts` 空） | 头部字段schema校验 | 无（头部无这些字段） |
| F3 | 指针断链（index 有、文件不在） | `report-show` 前做存在性检查 | **有洞**：`reports.mjs:151` 直接 `fs.readFile`，无 `exists()` 守卫 → 抛原始 ENOENT 而非协议错误，正是 `local-findings.md` 缺陷 5 的形状（误导的错误码） |
| F4 | 内容陈旧（产物被改过 / 证据被 retract） | `sha256` 重算；`evidence` 状态查询 | 无（只对输入哈希） |
| F5 | 语义缺失（摘要没覆盖验收条件） | LLM-as-judge / 人 | 无 |

### 3.1 F1 是最重要的那个，用差集算

不变量：

```
∀ task ∈ {done, blocked, canceled} ∪ {曾被 recover 的任务}  ⟹  ∃ report
```

两条读命令就能算出来，成本可忽略：

```bash
node bin/trellis.mjs task list --json     # 终态任务集
node bin/trellis.mjs task reports --json  # 覆盖集
```

**这是唯一能抓住"静默丢失"的检测**——F2/F3/F4/F5 都要求报告已经存在，而原始 bug 的形态是**报告压根不存在且没人发现**。

### 3.2 业界怎么检测交接失败

- **A2A**：靠状态机。terminal（`COMPLETED/FAILED/CANCELED/REJECTED`）与 interrupted（`INPUT_REQUIRED/AUTH_REQUIRED`）分开，"没产物"因此是**可观测的**——任务到了 `COMPLETED` 却没有 artifact，客户端看得见；任务停在 `INPUT_REQUIRED` 则是明确的"需要输入"而非静默失败。`TaskStatus.message` 承载原因。
  <https://a2a-protocol.org/latest/specification/>（§4.1.2 TaskStatus、§4.1.3 TaskState）
  → 对 Trellis 的直接含义：**"卡住"（`blocked`）不是"完成"的次要版本，而是另一种终态，且它的交接产物是必需项**。
- **OpenAI Agents SDK**：靠**在边界拒绝**。交接载荷用 `input_type` 声明 schema，"validates the returned JSON **locally**"；授权失败时"If authorization fails, **raise instead of returning**"，转移不发生。
  <https://openai.github.io/openai-agents-python/handoffs/>
  → 含义：校验点必须在**下一位 Agent 开始工作之前**，且失败要**阻断**，不能只是记录。
- **MCP elicitation**：靠**三态结果**。`action` 只能是 `accept | decline | cancel`，并且"Clients SHOULD allow users to decline elicitation requests at any time"。
  <https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation>
  → 含义：被拒绝要成为**一等状态**。Trellis 的对应物是 `task ask`（阻塞式提问）——它已经是三态（答/拒/超时）的雏形，但拒绝没有写进记录。
- **Anthropic**：靠**LLM-as-judge 的 rubric**，其中一条是 "completeness (are all requested aspects covered?)"；以及"end-state evaluation……break evaluation into discrete checkpoints where specific state changes should have occurred"。
  <https://www.anthropic.com/engineering/multi-agent-research-system>
  → 含义：F5 只能用 judge 或人；但可以用"报告必须复述每条 acceptance 并给状态"把 F5 降级成 F2（结构性）。
- **Claude Code**：靠**进程级钩子**——`SubagentStop` 可以返回 `decision: "block"` 让子 Agent **不许停下**。见 §4。

### 3.3 一致性：没有协议强制要求交接产物

诚实记录一个反证：A2A 的 `Task.artifacts` 是 **Optional**（"A set of output artifacts for a Task"，Required=No）。也就是说**没有任何一个协议把"必须有交接产物"写成硬约束**，规范只负责让"缺失"变得可观测，不负责让它失败。

推论：Trellis 若要求报告必填，**这是本地策略，不是行业惯例**——因此必须自己提供负控制，不能引用"业界都这么做"来正当化。

### 3.4 本地实测：Trellis 当前没有任何东西会因为缺报告而变红

只读检视（`git status` 干净，仅 `.scratch/` 未跟踪）：

- `saveTaskReport` 的调用点只有两处：CLI `task report-save`（`src/cli.mjs:1143`）、MCP `trellis_task_report_save`（`src/mcp/server.mjs:379`）。**没有任何状态转换调用它**——`reportTask` 定义在 `src/core/project.mjs:1629`，与报告模块无交集。
- `src/core/checks.mjs`：`grep -n "report"` → 0 行。
- `src/core/tasks.mjs`：`grep -n "report"` → 0 行。
- 全 `src/` 引用了 `REPORTS_DIR|REPORT_INDEX|listTaskReports|taskReportSummary` 的文件只有 5 个：`core/reports.mjs`、`core/project.mjs`、`core/index.mjs`、`cli.mjs`、`mcp/server.mjs`。**没有一个是检查模块**。
- `task show` 确实带出了摘要：`core/project.mjs:1433` → `reports: await taskReportSummary(root, taskId)`，形状为 `{count, latest:{id,at,path,by}}`——只有指针，没有正文。**这一点是对的**（符合 §2.4 的指针上限）。
- `task report --state` 已有 `warnings` 通道（`cli.mjs:1171` 打印 `data.warnings`），但目前没有任何与报告相关的 warning。注意 warning **不阻断**，所以它不是负控制。

**D4（置信度：高）**：报告缺失必须变成可失败的检查。否则"任务报告"只是一份更长的 `--note`，原始 bug 不变。
**推翻条件**：若能证明子 Agent 在无任何强制时会接近 100% 地调用 `report-save`（例如 mote 的 4 份报告全是自发写的且有任务覆盖），则强制不必要。注意现有证据是反面的：按 `local-findings.md` 的实测，mote 950 个任务只有 4 个有报告（`T-1285/1334/1355/1417`），覆盖率 0.4%。

---

## 4. 可靠落盘：不依赖宿主自觉

先给结论句，再给机制：

> 你无法让子 Agent 自觉，所以不要依赖**提醒**，要依赖**拒绝**。但拒绝只对"还有下一步动作"的 Agent 有效，所以还要先把内容变成**文件**——文件一旦落盘，就不需要任何 Agent 的配合。

### 4.1 三层，按覆盖范围排序

| 层 | 机制 | 覆盖 | 失效场景 |
|---|---|---|---|
| **L1 工具层** | 报告是特定状态转换的**前置条件**：`task report --state blocked\|canceled` 无报告则 refuse | 所有宿主、所有 Agent（含非 Claude 宿主） | 子 Agent 根本没调这个工具（崩溃、被 interrupt、宿主直接结束） |
| **L2 宿主钩子** | Claude Code `SubagentStop` 钩子：检查该任务有无报告，无则返回 `decision:"block"` + `reason`，子 Agent **不许停** | 装了这个钩子的 Claude Code 项目 | 宿主没有等价事件（DSH 未找到，见 4.3）；未配置钩子 |
| **L3 协调者捕获** | 父 Agent 侧拿子 Agent 的返回值并代写：Claude Code `PostToolUse` 匹配 `Agent` 工具，`tool_response` 内含子 Agent 结果；DSH 侧父 Agent 收到 `send_message` 后自行 `report-save` | 跨宿主，且覆盖"子 Agent 不配合" | 父 Agent 自己也被中断；父 Agent 同样不自觉 |

**D5（置信度：高）**：L1 必须做（协议层，唯一可移植）；L2 写成文档化的钩子片段交给宿主配置；L3 作为兜底写进 skill，但不作为主路径。
**关键区分**：L2 依赖的是宿主的**配置**（一次性、由人安装），而不是宿主的**自觉**（每次、由模型决定）。这正是"不依赖宿主自觉"的可操作含义。

### 4.2 反向证据：不要走"复制 transcript"这条路

Claude Code 的钩子文档明确警告：

> "The transcript file is written asynchronously and **may lag** the in-memory conversation, so it may not yet include the current turn's most recent messages when a hook fires. Hooks that need the final assistant text of the current turn should use `last_assistant_message` on Stop and `SubagentStop` instead of reading the transcript."

<https://docs.claude.com/en/docs/claude-code/hooks>

`SubagentStop` 的输入里确实有 `agent_transcript_path`（子 Agent 自己的 transcript）和 `last_assistant_message`（"the text content of the subagent's final response"），但**前者可能还没有最后那段话**。所以"钩子去 copy transcript"是个会静默截断的陷阱。

同一文档还有两个必须知道的细节：

1. v2.1.271+ 起，子 Agent 可以通过 `SubagentHandback` 工具交付报告；此时"`last_assistant_message` then holds the subagent's closing text, if any, **which is not the delivered report**. The report is that call's `message` input"（`tool_input.message`）。→ 钩子必须**优先读工具写下的报告文件**，`last_assistant_message` 只作兜底。
2. 给父会话补充上下文要用 `PostToolUse` 匹配 `Agent` 工具（"To add context to the parent session after a foreground subagent returns, use a PostToolUse hook on the Agent tool."）→ 这就是 L3。

**D6（置信度：高）**：落盘路径按可信度排序：**工具写的报告文件 > `SubagentHandback` 的 `tool_input.message` > `last_assistant_message` > transcript**。永远不要把 transcript 当首选。
**推翻条件**：若某宿主文档保证 transcript 在钩子触发时已同步 flush，则该宿主的 L2 可以简化为复制文件。

### 4.3 本机 DSH 的实际可用面（只读检视，版本快照）

- 本机 DSH（`@deepseek-ai/dsh`）包内**未找到**等价于 `SubagentStop` 的可配置钩子；子 Agent 的控制面是显式的工具：`interrupt_agent`、`send_message`、`list_agents`（见 `dsh-tool-subagent-control/README.md`）。
- 因此 DSH 上只有 **L1 + L3**：父 Agent 通过 `send_message` 收到子 Agent 结果，**父 Agent 必须自己把它写进报告**。

**D7（置信度：中）**：Trellis 不应假设任何宿主提供 stop 钩子。以 L1 为唯一硬保证，L2/L3 都是增强。
**推翻条件**：若 DSH 后续提供子 Agent 生命周期钩子，L2 可覆盖 DSH，届时 L1 的强制面可以收窄（例如只对 `blocked` 强制）。

### 4.4 还有一个结构性建议：让产物先于报告落盘

`report-save` 已支持 `--file`，并会记录 `source-file` 与 `sha256`（`reports.mjs:91-97`）。这给了抗崩溃的路径：

> 要求子 Agent **先把产出写成工作区文件，再用 `--file` 让它成为报告**。

这样即使 `report-save` 从未被调用（进程被杀、被 interrupt），产物本身已经以 `sha256` 可追溯的形式在工作区里；下一次 `task show` 看不到指针，但 `git status` 看得到文件。这是唯一不依赖任何 Agent 机制的兜底。

---

## 5. 可执行的改动（按性价比排序）

| # | 改动 | 位置 | 负控制（必须能红） | 置信度 |
|---|---|---|---|---|
| R1 | 检查 `HANDOFF_REPORT_MISSING`：终态任务无报告 → `fail` | 检查模块（`checks.mjs` 是工厂，实际检查在 `project.mjs`/`doctor.mjs` 一侧） | fixture：`T-002` 置 `blocked` 且不写报告 → 检查必须 `fail`，退出码非 0 | 高 |
| R2 | 卡片面收窄：`blocked`/`canceled`/recover 强制报告（`fail`）；`done` 先只 `warn`，靠 profile `strict` 升级 | 同上 | 两个 fixture：`blocked` 无报告 → fail；`done` 无报告 → warn | 高（理由：`done` 已有 `evidence.uri` + git 作为替代指针，`blocked` 没有任何替代品） |
| R3 | 头部加 `outcome` / `artifacts[]` / `next` / `blockers[]` / `evidence[]` | `reports.mjs` 的 header 构造（103-114）与 `saveTaskReport` 入参 | `saveTaskReport({taskId, text, outcome:'done'})` 而 `task.status='blocked'` → 拒绝 | 中高 |
| R4 | 长度上限：正文 >8 KB 或头部 >1 KB → 拒绝 | `saveTaskReport` | 9 KB 的 `--text` → `UsageError`，且**不落盘** | 高 |
| R5 | `report-show` 在 index 命中但文件缺失时抛 `REPORT_FILE_MISSING`（当前是裸 ENOENT） | `reports.mjs:151` | 手动删掉报告文件后 `report-show` → 协议错误码 + 退出码 4 | 高 |
| R6 | skill 里写入"先写文件、再 `--file`"与"头部只放可判定字段"两条 | `skills/trellis/SKILL.md` | 无需运行时负控制；用一次真实子 Agent 交接验证 | 中 |

R2 的取舍值得说明：把 `done` 也设为 `fail` 更整齐，但会与"小任务不该付报告税"冲突，而 `done` 已经有 `evidence.uri` + git 两个替代证据源；`blocked` 没有任何替代源——这正是 §2.3 那张表里 F1 最危险的位置。

---

## 6. 会推翻本文结论的证据

按"最可能先出现"排序：

1. **实测反驳"报告提升交接成功率"**：让下一位 Agent 分别在有/无报告的条件下接手同一批任务，若完成时间与重复工作率无差异，则整个机制的价值存疑（不只是上限问题）。
2. **mote 的 4 份报告显示无人读取**：若 `git log`/会话记录里没有下一位 Agent 打开过 `reports/` 的记录，说明问题不在"没有报告"而在"没有读报告的习惯"——那 R1 只是在制造合规垃圾。
3. **Anthropic 的 1–2k token 不适用于代码任务**：那是研究型子 Agent（搜索摘要）的数据。编码任务的产物是 diff 与文件路径，可能远小于 2k token，也可能因为需要复现步骤而更大。若票据 01 的测量显示编码 Agent 的最佳返回长度显著不同，D2 的数字要改。
4. **宿主变化**：若 DSH 或主流宿主开始把子 Agent 结果写进会话存储并在下一次会话自动注入，则"必须落盘到项目内"的紧迫性下降（但可移植性理由仍在）。
5. **A2A 的 `artifacts` 从 Optional 变 Required**：说明行业转向强制，R2 可以直接升级为全量 `fail`。

---

## 7. 未解问题（需要实测，不是靠读文档）

1. mote 的 4 份报告（`T-1285/1334/1355/1417`）实际被谁读过？→ 决定 R1 是"必要"还是"必要但无效"。
2. 下一位 Agent 真正需要的最小集合是不是 6 个字段？→ 只有回放实验能回答。做法：取 10 个已完成的 mote 任务，遮住报告，让 Agent 只凭板子+git 接手，记录它问的第一个问题；问的问题即缺失字段。
3. 8 KB 对中文内容是否过宽？→ 中文 token 密度高，8 KB 可能已是 4k+ token。
4. `task ask` 的"拒绝"目前是否被记录？→ 若没有，§3.2 的 MCP 三态类比就无法落地。

---

## 8. 来源（全部一手，访问日期 2026-12-12）

- Anthropic, *How we built our multi-agent research system* — <https://www.anthropic.com/engineering/multi-agent-research-system>
  （四要素委派 / filesystem artifact 与轻量指针 / 1–2k token 摘要 / end-state evaluation / 同步瓶颈）
- Anthropic, *Effective context engineering for AI agents* — <https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>
  （"often 1,000-2,000 tokens"）
- OpenAI Agents SDK, *Handoffs* — <https://openai.github.io/openai-agents-python/handoffs/>
  （handoff 即工具调用 / `input_type` 本地校验 / 失败 raise / `input_filter` / `Agent.as_tool(parameters=...)`）
- OpenAI Agents SDK, *Agent orchestration* — <https://openai.github.io/openai-agents-python/multi_agent/>
  （handoff vs agents-as-tools 的判据）
- MCP, *Sampling*（2025-06-18）— <https://modelcontextprotocol.io/specification/2025-06-18/client/sampling>
  （`maxTokens` 由调用方设定；人类复核；响应在带内返回，无持久化语义）
- MCP, *Elicitation*（2025-06-18）— <https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation>
  （"flat objects with primitive properties only"；`accept/decline/cancel` 三态）
- A2A, *Specification* — <https://a2a-protocol.org/latest/specification/>
  （§3.7 Messages vs Artifacts；§4.1.1 Task；§4.1.2 TaskStatus；§4.1.3 TaskState；§4.1.7 Artifact）
- Claude Code, *Hooks reference* — <https://docs.claude.com/en/docs/claude-code/hooks>
  （`SubagentStop` 输入含 `agent_transcript_path` / `last_assistant_message`；`decision:"block"`；transcript 滞后警告；`SubagentHandback`）
- Claude Code, *Subagents* — <https://docs.claude.com/en/docs/claude-code/sub-agents>
  （"When subagents complete, their results return to your main conversation."）

本地（非 URL，只读检视，`git status` 干净）：`src/core/reports.mjs:71-166`、`src/core/project.mjs:1433`、`src/cli.mjs:1143-1173`、`src/mcp/server.mjs:379-410`、`src/core/checks.mjs`（0 处 report）。
