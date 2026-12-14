# 07 — MCP 工具面：数量、粒度与返回结构

调研日期：2026-12-12。方法：一手规范原文 + 一手生产文档 + 本仓库只读检视。
外部结论给 URL，本地结论给 `文件:行`。置信度只对"该不该这么做"下判断，并逐条给推翻条件。

> 取源说明：本机沙箱到 `modelcontextprotocol.io` 不通（curl 与 web_fetch 均超时），因此规范原文取自规范仓库
> `github.com/modelcontextprotocol/modelcontextprotocol` 的 `docs/specification/**`（该站点由同一份源渲染）。
> 下文行号以仓库文件为准，URL 给规范站点的规范路径。生产实践部分直接取 Anthropic 官方站点与 Claude Code 官方文档。
> 版本基线：截至调研日，MCP 最新已批准版本为 **2026-07-28**；Trellis 声明的是 **2025-06-18**（`src/mcp/server.mjs:51`）。

---

## 0. 五个结论先行

1. **数量不是主要矛盾，"混淆对"才是。** 38 个工具里至少有 5 组两两可以被同一条意图触发，其中
   `trellis_task_report`（改状态）与 `trellis_task_reports`（列存档）只差一个 `s`。Anthropic 自己的归因是
   "The most common failures are wrong tool selection and incorrect parameters, especially when tools have
   similar names like `notification-send-user` vs. `notification-send-channel`"。
   → §3.2、§4.1
2. **该合，但合成的目标是 18 个，不是"越少越好"。** 合并的判据是"同一意图只有一个入口"，不是把函数塞进一个
   `action` 大工具——后者是另一种选错。给出 18 个目标工具的完整映射表。→ §5.1
3. **返回体的病灶不是"内容多"，是没有契约。** 现在每次成功都把对象 `JSON.stringify(data, null, 2)`
   再塞进一个 text block（`server.mjs:594`），既没有 `structuredContent` 也没有 `outputSchema`；
   失败时把 `error.details` 整个丢掉，只留 `CODE: message`（`server.mjs:596-599`）。→ §4.3、§5.3
4. **三个规范级缺陷，成本都很低：**
   (a) `initialize` 把客户端的 `protocolVersion` 原样回显（`server.mjs:608`），而规范要求"不支持就必须回自己支持的版本"；
   (b) 写工具被禁用时回 JSON-RPC `-32601`（`server.mjs:588`），把一次可解释的拒绝伪装成"方法不存在"；
   (c) 零 `annotations`，而 `destructiveHint` 的默认值是 **true** —— 规范默认把 `trellis_status` 当成破坏性操作。
   → §5.4
5. **最高性价比的单点改动是描述文本，不是删除工具。** 每条描述加两句：`Use when …` 与
   `Do not use for … (use X)`；再把"先读 status 再写"这条协议不变量放进 `initialize.instructions`。
   只改文案就能消掉 §4.1 的大部分混淆对。→ §5.2

---

## 1. 事实基线：Trellis 现在暴露什么

`src/mcp/server.mjs` 中 `readTools` 16 个 + `writeTools` 22 个 = **38 个**（开启 `TRELLIS_MCP_WRITE=1` 时）。
每条工具只有三个字段：`name` / `description` / `inputSchema`（`server.mjs:616`）。

| 类别 | 数量 | 工具 |
| --- | --- | --- |
| 读 | 16 | status, check, next, brief, report, doc_list, doc_show, doc_check, plan_coverage, task_list, task_show, evidence_list, verify, lease_status, export_a2a, profile_list |
| 写 | 22 | adr_new, init, task_add/edit/ask/answer/claim/report/cancel/recover/finish, task_report_save, task_reports, task_report_show, record_list/add/resolve, evidence_add/retract, lease_release, reindex, compact |

结构性缺失（全部可在 `server.mjs:616` 一行看到：只投射了 `name/description/inputSchema`）：

- 无 `title`、无 `annotations`、无 `outputSchema` —— 规范 2026-07-28 的 `Tool` 接口四个字段都用得上（§2.6）。
- 无 `structuredContent`，只有 text（`server.mjs:594`）。
- `initialize` 返回里没有 `instructions`（`server.mjs:606-611`）。
- `tools/list` 不分页、不返回 `ttlMs`/`cacheScope`（`server.mjs:614-617`）。
- 三个**只读**工具被错放进 `writeTools`：`trellis_record_list`（`:334`）、`trellis_task_reports`（`:396`）、
  `trellis_task_report_show`（`:406`）。只读服务器下 Agent 看不到记录列表与已有报告，只能重写一遍 → 重复数据。
- 37/38 个工具都带一个 `dir` 参数（`server.mjs:62`；只有 `trellis_profile_list` 没有），
  且缺省静默回落到 `process.cwd()`（`:54`）：传错目录不会报错，会对着另一个项目操作。

---

## 2. 规范怎么说（原文 + 条款级引用）

### 2.1 名称

> "Tool names **SHOULD** be between 1 and 128 characters… the only allowed characters: A-Z a-z 0-9 `_` `-` `.`… unique within a server."
> — <https://modelcontextprotocol.io/specification/2026-07-28/server/tools>（`tools.mdx:314-325`）

同节明确：**跨服务器消歧是客户端的事**，不是服务端的事：

> "Clients or proxies that aggregate tools from multiple servers **MAY** encounter naming collisions… and
> **SHOULD** implement a disambiguation strategy such as prefixing tool names with a server identifier."
> — 同上（`tools.mdx:327-337`）

这条直接影响"要不要 `trellis_` 前缀"的争论，见 §5.2。

### 2.2 描述

> "`description`: A human-readable description of the tool. This can be used by clients to improve the LLM's
> understanding of available tools. It can be thought of like a 'hint' to the model."
> — <https://modelcontextprotocol.io/specification/2026-07-28/schema>（`Tool.description`）

规范对描述内容没有更多强制，实质约束来自客户端（§3.1：Claude Code 把预加载描述截断在 4,096 字符）与
Anthropic 的工程结论（§3.2）。

### 2.3 两类错误：这是本票据最容易做错的一节

规范把错误分成两类，并明确规定各自走哪条通道：

> "**Protocol Errors** indicate issues with the request structure itself that models are less likely to be
> able to fix: Unknown tool; Malformed requests; Server errors"（回 JSON-RPC error，示例用 `-32602`）
> "**Tool Execution Errors** contain actionable feedback that language models can use to self-correct and
> retry with adjusted parameters: API failures; Input validation errors; Business logic errors"（回
> `isError: true` 的结果块）
> "Clients **MAY** provide protocol errors to language models, though these are less likely to result in
> successful recovery. Clients **SHOULD** provide tool execution errors to language models to enable self-correction."
> — <https://modelcontextprotocol.io/specification/2026-07-28/server/tools>（`tools.mdx:743-790`）

schema 里这句话更狠，直接说明为什么不能用协议错误承载业务错误：

> "Any errors that originate from the tool **SHOULD** be reported inside the result object, with `isError` set
> to true, **not** as an MCP protocol-level error response. Otherwise, the LLM would not be able to see that an
> error occurred and self-correct. However, any errors in **finding** the tool… should be reported as an MCP
> error response."
> — <https://modelcontextprotocol.io/specification/2026-07-28/schema>（`CallToolResult.isError` 注释）

Trellis 的主体是对的（业务错误走 `isError: true`，`server.mjs:598`）；错的是"工具被禁用"这一种
（走 `-32601`，`server.mjs:588`）——它不是"找不到方法"，是"找到了但服务端处于只读模式"。

### 2.4 返回结构

> "For backwards compatibility, a tool that returns structured content **SHOULD** also return the serialized
> JSON in a TextContent block."
> "If an output schema is provided: Servers **MUST** provide structured results that conform to this schema;
> Clients **SHOULD** validate structured results against this schema."
> — `tools.mdx:501-520`

### 2.5 分页

> "Page size is determined by the server, and clients **MUST NOT** assume a fixed page size… Implementations
> **SHOULD**: provide stable cursors, handle invalid cursors gracefully… Invalid cursors **SHOULD** result in
> an error with code `-32602`."
> — <https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/pagination>

注意分页只约束 `tools/list` / `resources/list` / `prompts/list` 这些**协议级**列表；**工具自己返回的业务列表
（任务板、证据、记录）规范不管**，但生产实践管（§3.2）。

### 2.6 annotations 与它们的默认值

> `readOnlyHint`（默认 **false**）、`destructiveHint`（默认 **true**，"meaningful only when readOnlyHint == false"）、
> `idempotentHint`（默认 **false**）、`openWorldHint`
> — <https://modelcontextprotocol.io/specification/2026-07-28/schema>（`ToolAnnotations`，`schema.mdx:1531-1536`）

也就是说：**不写 annotations ≠ 中性**。合规客户端按默认值读，会把 38 个工具全部当成"可写、破坏性、非幂等"，
于是 `trellis_status` 也要确认、也不能重试。Trellis 恰好一个都没写。

### 2.7 `tools/list` 的稳定性

> "The set **MAY** change over time, but **MUST NOT** vary per-connection or as a side effect of other
> requests… Servers **SHOULD** return tools in a deterministic order… Deterministic ordering enables clients
> to reliably cache the tool list and improves LLM prompt cache hit rates."
> — `tools.mdx:62-74`

Trellis 的读/写分流由进程级 env 决定，不违反"不得随连接变化"；但配合 §2.6 的缓存语义，**"重启后工具集变了"
必须由 `listChanged` 或稳定缓存策略兜住**，否则 Agent 拿着旧的工具清单去调一个已经不存在的写工具。

### 2.8 输入校验是 MUST

> "Servers **MUST**: Validate all tool inputs… Rate limit tool invocations… Sanitize tool outputs."
> — `tools.mdx:792-798`

Trellis 的校验发生在 core（如 `src/core/project.mjs:1117` 对 `priority` 抛 `UsageError`），MCP 层
不做 schema 校验。`additionalProperties: false` 写在每个 schema 上（`server.mjs:55-60`），但**没有任何代码执行它**——
这是最坏的一种"看起来严格"。

### 2.9 版本协商

> "If the server supports the requested protocol version, it **MUST** respond with the same version.
> Otherwise, the server **MUST** respond with another protocol version it supports… If the client does not
> support the version in the server's response, it **SHOULD** disconnect."
> — <https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle>（`lifecycle.mdx:125-135`）

`server.mjs:608` 把客户端传来的值原样回车。一个 2026-07-28 客户端会因此认为服务端支持 2026-07-28——
而 2026-07-28 要求每个 result 带 `resultType`、`tools/list` 必带 `ttlMs`/`cacheScope`
（<https://modelcontextprotocol.io/specification/2026-07-28/schema>，`ListToolsResult`）。Trellis 一个都不给，
于是客户端按 2026 的形状解析 2025 的返回——**这正是"误读返回"的一个教科书成因：服务端谎报版本**。

---

## 3. 生产实践怎么说

### 3.1 Claude Code（最值得对齐的客户端）

- **工具全名是 `mcp__<server>__<tool>`**（`/mcp` 展示用）。<https://code.claude.com/docs/en/mcp>
- **全名超过 128 字符的工具会被直接丢弃**，不下发给模型：
  > "Claude Code leaves an MCP tool out of the tools it sends to Claude when its full name is over 128
  > characters. The Claude API rejects a request that includes such a tool."
  同理，描述有长度上限：预加载的 `server instructions` 与工具描述 **4,096 字符**，经 tool search 加载的 **16,384 字符**，
  可用 `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` 调整（同页）——所以描述"写得像新员工交接"是安全的，超长才会被截。
- **输出预算**（同页）：超过 10,000 tokens 会在 transcript 里报警；默认上限 **25,000 tokens**（`MAX_MCP_OUTPUT_TOKENS`）；
  成功结果超过 50,000 字符会被写盘并用一条指向文件的提示替换；**`isError: true` 的错误文本超过约 11,000 字符时只保留
  首 5,000 + 尾 5,000**，中间标注删了多少字符。
- **MCP 工具默认被 tool search 延迟加载**（"Tool search is enabled by default: MCP tools are deferred and discovered
  on demand."）。服务端可以用 `_meta` 里的 `anthropic/alwaysLoad` 声明"这个工具每次都要在场"，用
  `anthropic/maxResultSizeChars` 抬高单工具的结果上限。

对 Trellis 的直接含义：① 名字还有 128-`len("mcp__trellis__")`=115 字符余量，不成问题；
② 输出预算 25k tokens 就是硬约束，`trellis_task_list` 全字段 dump 迟早撞上；
③ 错误文本被首尾截断——**把"该怎么办"放开头**，别放结尾。

### 3.2 Anthropic 两篇工程博客

《Writing effective tools for agents》（2025-09-11，<https://www.anthropic.com/engineering/writing-tools-for-agents>）：

- **"More tools don't always lead to better outcomes."** 反对把 API 端点一比一包成工具；
  反对 `list_contacts` 式"返回全部让模型自己翻"，主张 `search_contacts` / `schedule_event` 式**按任务分片**。
- **"Too many tools or overlapping tools can also distract agents from pursuing efficient strategies."**
- 合并的正当理由：把多步链路折进一次调用（`list_users`+`list_events`+`create_event` → `schedule_event`）。
- 返回体："return only high signal information"；优先语义化字段（`name`/`file_type`）而非底层标识
  （`uuid`/`mime_type`）；需要时给 `response_format: concise|detailed` 让模型自选粒度。
- 上下文：**"For Claude Code, we restrict tool responses to 25,000 tokens by default."**；
  截断与错误都要"steer agents with helpful instructions"，并明确反对"opaque error codes or tracebacks"。
- 描述："think of how you would describe your tool to a new hire"；参数名不要用 `user`，要用 `user_id`。
- 引用工具注解来"disclose which tools require open-world access or make destructive changes"。

《Introducing advanced tool use》（2025-11-24，<https://www.anthropic.com/engineering/advanced-tool-use>）：

- 工具定义本身的 token 成本：GitHub 35 tools ≈ 26K tokens、Slack 11 ≈ 21K、五服务器 58 tools ≈ **55K tokens**；
  "At Anthropic, we've seen tool definitions consume 134K tokens before optimization."
- **失败归因**："The most common failures are wrong tool selection and incorrect parameters, especially when tools
  have similar names like `notification-send-user` vs. `notification-send-channel`."
- tool search 的启用判据（原文列表）：tool definitions > 10K tokens、出现选择准确率问题、多服务器、
  **10+ tools**；"Less beneficial when: small tool library (<10 tools)"。
- 效果：Opus 4 在 MCP 评测上 49% → 74%，Opus 4.5 79.5% → 88.1%。

**这两段合起来给出本票据的核心量化判断**：38 个工具本身不是灾难（Claude Code 会延迟加载），
但 38 个**命名相近、描述空洞、返回无契约**的工具是灾难——它同时踩中"选择准确率"和"参数错误"两个首要失败源。

---

## 4. 诊断：把"奇怪的问题"落到行号

### 4.1 选错工具：五组混淆对

| # | 混淆对 | 为什么模型会混 | 证据 |
| --- | --- | --- | --- |
| 1 | `trellis_task_report`（改状态） vs `trellis_task_reports`（列存档） | 只差一个 `s`；描述分别是"Report a task state change…"与"List archived task reports."，动词都是 report | `server.mjs:312`、`:396` |
| 2 | `trellis_task_report_show` vs `trellis_task_show` vs `trellis_task_reports` | 三个名字共享前缀，语义分别是"读一份报告""读一个任务""列报告" | `:406`、`:152`、`:396` |
| 3 | `trellis_status` vs `trellis_report` vs `trellis_brief` vs `trellis_next` | 四个都在回答"我现在该干什么"；描述里没有一句"什么时候用它、什么时候别用" | `:66`、`:103`、`:97`、`:78` |
| 4 | `trellis_check` vs `trellis_doc_check` vs `trellis_verify` | check/verify 在日常英语里同义；三者分别查"阶段结构""单文档结构""证据" | `:72`、`:127`、`:171` |
| 5 | `trellis_evidence_list` vs `trellis_verify` vs `trellis_task_show(context=true)` | 同一份证据有三个门；`task_show` 的描述甚至用 "with context" 暗示 | `:165`、`:171`、`:152` |

补充：`trellis_task_claim` 与 `trellis_task_report{state:"in_progress"}` 都能把任务推到 in_progress，
但只有 claim 建租约（`src/core/project.mjs:986-1011`，且已 in_progress 时返回 `idempotent: true`）。
schema 里 `state` 的枚举说明写的是 "todo, ready, in_progress or done"（`server.mjs:318`），**等于把这个坑写进文档**。

### 4.2 传错参数

- **`dir` 噪声**：37/38 个工具都要求（可选的）`dir`（`server.mjs:62`）；缺省落 `process.cwd()`（`:54`）。
  传错不报错，操作错项目。这是"莫名其妙的空结果"最常见的来源。
- **`text` 撞名**：`trellis_record_add` 与 `trellis_task_report_save` 各有一个叫 `text` 的参数
  （`server.mjs:355`、`:384`），与 content block 的 `type:"text"` 概念撞车，且描述只有"What the gap or decision is."
- **必填自相矛盾**：`trellis_task_report_save` 的 `required` 是 `['task','text','by']`，却又提供 `file`
  （"Path to a report file"），实现里 `text: args.text ?? null`（`server.mjs:381-391`）。
  想"只传文件"在 schema 上是不可能的，模型只能瞎填 `text`。
- **`by` 时有时无**：几乎所有写工具都 `required: ['...','by']`，唯独 `trellis_task_report` 只要求
  `['task','state']`（`server.mjs:314-323`），实现里 `by: args.by ?? null`（`:329`）。
- **枚举只在三处有**：`priority`（`:239`）、`to`（`:539`）、其余大量"枚举"是自由字符串 + 描述里写
  "todo, ready, in_progress or done"（`:318`）、"high, medium or low"（`:342`）。schema 能表达的约束没表达，
  模型只能靠读描述猜，猜错才在 core 里炸。
- **错误文本是 CLI 语汇**：core 抛 `UsageError('--priority must be one of: high, medium, low')`（`project.mjs:1117`），
  MCP 原样透出成 `USAGE: --priority must be one of…`。模型没在敲命令行，它在传 JSON 字段——这是把人机界面的
  词汇泄漏进了机器界面。
- **`additionalProperties: false` 是装饰**：没有任何代码执行它（§2.8），模型多传字段静默丢弃。

### 4.3 误读返回

- **双层 JSON**：`content:[{type:"text", text: JSON.stringify(data,null,2)}]`（`server.mjs:594`）。
  模型读到的是"JSON 字符串里的 JSON"，且 2 空格缩进把 token 抬高三成以上，而 25k 是硬上限。
- **没有 `structuredContent`**：客户端无法做 schema 校验，也无法可靠地取字段（§2.4）。
- **错误丢 `details`**：`error instanceof ProtocolError ? `${error.code}: ${error.message}``（`server.mjs:596-599`）。
  `RefusedError` 的第三个参数是 `details`（`src/core/errors.mjs:25-31`），例如 `LEASE_CONFLICT` 会带
  `{task, holder}`，**全部被丢掉**——模型只知道"冲突"，不知道该找谁。
- **列表没有 `total`/`cursor`/`truncated`**：`trellis_task_list` 直接 `{tasks: [...]}`（`server.mjs:136-149`），
  模型无法判断"这是全部还是被截了"，于是要么以为板子是空的，要么以为还有更多。
- **没有 `title`**：UI 与模型都只看到 `trellis_task_reports` 这种下划线串，没有 "Task reports (archive)"。
- **协议版本谎报**：见 §2.9。

### 4.4 在长列表里迷路

- `trellis_task_list` **无 `limit`、无 `cursor`、无 `status` 过滤、无排序**（`server.mjs:133-150`）。
  它返回 `{...task}` 全字段（title/role/scope/milestone/acceptance/verification/priority/dependsOn/source/parent/
  children/openChildren/status…）。任务板一过 40 行，单次返回就进入万级 token 区间，而 25k 是 Claude Code 的默认上限。
- `trellis_evidence_list`、`trellis_record_list` 同样无上限。
- `trellis_doc_show` 打印整篇文档正文（`server.mjs:118`）——一篇 ARCHITECTURE.md 就可能吃掉预算。
- 对比 Anthropic 的建议："implementing some combination of pagination, range selection, filtering, and/or truncation
  with sensible default parameter values"（<https://www.anthropic.com/engineering/writing-tools-for-agents>）。

---

## 5. 决定

### 5.1 D1 — 合并到 18 个；判据是"一个意图一个入口"

**置信度：高。** 目标 8 读 + 10 写：

| 新工具 | 吸收 | 变更理由 |
| --- | --- | --- |
| `trellis_status` | status + report + lease_status + plan_coverage（+ `check` 的 summary） | 四个都在答"我在哪"；合成 `detail: summary\|full` 一档参数 |
| `trellis_next` | next + brief | 两个都在答"下一步做什么"；`brief` 的 read/write set 作为 `context:true` 的附加块 |
| `trellis_task_list` | task_list（+ `limit`/`cursor`/`status[]`/`role`/`milestone`/`fields`） | 唯一允许返回多任务的地方，必须可控 |
| `trellis_task_get` | task_show + evidence_list + task_reports + task_report_show | `include:["context","evidence","reports","leases"]`；一个任务的四个门合成一个 |
| `trellis_doc_list` | doc_list | 不变 |
| `trellis_doc_get` | doc_show + doc_check | `include:["checks"]`；读文档与校验文档是同一个意图 |
| `trellis_record_list` | record_list（移出 writeTools） | 只读工具不该被写开关挡住（`server.mjs:334`） |
| `trellis_verify` | verify | 保留，但描述写清"verify evidence ≠ check structure" |
| `trellis_task_create` | task_add | — |
| `trellis_task_edit` | task_edit | — |
| `trellis_task_claim` | task_claim | — |
| `trellis_task_transition` | task_report（**改名**） | `report` 这个词是 1 号混淆对的根源，必须让出 |
| `trellis_task_note` | task_report_save（**改名**） | 叙事存档，与状态机无关；`file` 与 `text` 二选一（`oneOf`） |
| `trellis_evidence_add` | evidence_add | — |
| `trellis_evidence_retract` | evidence_retract | — |
| `trellis_record_add` | record_add | — |
| `trellis_record_resolve` | record_resolve | — |
| `trellis_maintain` | reindex + compact | `action: reindex\|compact`；维护操作天然是一类 |

**移出 MCP、只留 CLI（5 个）**：`trellis_init`、`trellis_task_answer`、`trellis_task_cancel`、
`trellis_task_recover`、`trellis_adr_new`。理由不是"少一个算一个"，而是**这些是人拍板的动作**：
`trellis_task_answer` 的描述自称 "as a human"（`server.mjs:281`），`trellis_adr_new` 自称 "Human or architect only"
（`:198`）。把人类专属动作放进模型可调用的工具面，是在邀请 Agent 自问自答——这与协议本身
"a self-approval is a bug in the process"（`AGENTS.md`）直接冲突。

**`trellis_task_finish` 单独判**：它把"跑 shell 命令 + 写证据 + 改状态"三件事塞进一个模型可控的工具
（`server.mjs:499-511`）。规范要求服务端"implement proper access controls / rate limit tool invocations"
（`tools.mdx:792-798`）。建议移出 MCP：让 Agent 自己跑命令，再用 `trellis_evidence_add` 记账。

**为什么不合成一个 `trellis_task` + `action` 大工具**：Anthropic 的合并理由是"把多步链折成一步"，
不是"把动词藏进参数"。`action` 枚举会让模型在参数层选工具，错误检测从"选了不存在的工具"退化成
"选了存在的工具但 action 写错"——更难诊断。18 个里每个家族的动词都互斥（list/get/create/edit/claim/transition/note），
这就是 Anthropic 说的 "names reflect natural subdivisions of tasks"。

**推翻条件**：若在真实任务集上测出（a）18 个版本的选择错误率并不低于 38 个版本，或
（b）`trellis_task_get` 的 `include` 组合成为新的参数错误源（错误率高到抵消合并收益），
则改为"保留细分工具 + 只靠描述区分"，并优先上 tool search 而不是合并。

### 5.2 D2 — 命名、描述模板、`instructions`

**保留 `trellis_` 前缀（不改名）。置信度：高。**
理由：客户端已经加了一层 `mcp__trellis__`（<https://code.claude.com/docs/en/mcp>），再叠是冗余，但
18×`trellis_` 约 36 tokens，可忽略；而规范把跨服务器消歧划给客户端（`tools.mdx:327-337`），
**去掉前缀会让不建命名空间的客户端发生碰撞**。改名的收益 < 风险。真正要修的是名字之间的最小编辑距离（§5.1 的 1 号对）。

**描述模板（每条都必须四段）。置信度：高。**

```
<动词短语，一句话说做什么>。
Use when: <触发这条的用户意图，用用户的词，不用内部术语>。
Not for: <最容易被混淆的兄弟工具> (use <sibling>).
Returns: <返回形状的一句话>; <是否分页/截断>.
<前置条件/权限/副作用，例如 "requires TRELLIS_MCP_WRITE=1; creates a lease">
```

依据：Anthropic "think of how you would describe your tool to a new hire"、"make the implicit explicit"；
以及 `notification-send-user` vs `notification-send-channel` 的失败案例（§3.2）。长度不是问题——
Claude Code 预加载上限 4,096 字符（§3.1），四段式通常 300–600 字符。

**`initialize.instructions` 也要写。置信度：中高。**
现在完全没有（`server.mjs:606-611`）。规范把它定义为 "instructions for the client"，
Claude Code 会把它当 server instructions 注入（有 4,096 字符上限，§3.1）。把协议不变量放这里一次，
比在每个工具描述里重复更省：

```
Trellis: read trellis_status before any write. Never approve a gate for work you produced.
A `done` transition needs passing evidence first. Claim before writing a task's scope.
Write tools appear only when the server runs with TRELLIS_MCP_WRITE=1.
```
**前提**：不能只靠它——不同客户端对 `instructions` 的处理不一致，工具描述里仍要各留一句。

**推翻条件**：若目标客户端（Claude Code 实测）不把 `instructions` 送入模型上下文，则本条降级为"仅保留工具描述"。

### 5.3 D3 — 返回体契约

**该有。置信度：高。**

每次成功返回：

```json
{
  "content": [{ "type": "text", "text": "<同一份 JSON 的紧凑序列化>" }],
  "structuredContent": { ... },
  "isError": false
}
```

`structuredContent` 必须声明的字段（对列表类）：

- `items` / `items[].id` + `items[].name`（语义化名字，不要只有 id）
- `total`（匹配总数）、`returned`（本次返回数）、`nextCursor`（可选）
- `truncated`（bool）+ `truncatedReason`（"limit" / "budget"）
- 列表项**只放判定所需字段**；完整正文留给 `task_get` / `doc_get`

**不该有：**

- 双层 JSON 字符串（现在的 `JSON.stringify(data,null,2)`，`server.mjs:594`）——用紧凑序列化，
  文本块只为兼容，结构化走 `structuredContent`。
- 全字段 dump：`task_list` 不要带 `acceptance` / `verification` 长文本，除非 `fields` 显式点名。
- CLI 语汇（`--priority`、`--by`）：错误信息对模型说话，不对 shell 说话。
- 被丢弃的 `details`：`{code, message, data, next}` 四段，`data` 至少保留 core 给的 `details`（`server.mjs:596-599`）。
- 堆栈、绝对路径、超过 25k tokens 的任何东西。

**错误体建议形状**（并据此改写 `callTool` 的 catch）：

```json
{
  "code": "LEASE_CONFLICT",
  "message": "T-004 is leased by executor:cla until 12:40; do not edit its scope.",
  "data": { "task": "T-004", "holder": "executor:cla" },
  "next": [{ "tool": "trellis_task_get", "args": { "task": "T-004", "include": ["leases"] } }]
}
```

**放开头**：Claude Code 对 `isError` 文本超过 ~11,000 字符时只留前 5,000 + 后 5,000（§3.1），
所以"该怎么办"必须在前 200 字符内。

**推翻条件**：若客户端实测忽略 `structuredContent` 而只读 text（部分轻客户端如此），
则 text 块必须保持完整可解析——此时"紧凑 JSON"而不是"人类摘要"，并保留 text 为主通道。

### 5.4 D4 — 分页、幂等、annotations、版本

**分页。置信度：高。**
`trellis_task_list` / `trellis_record_list` 加 `limit`（默认 20，硬上限 100）与 `cursor`（opaque，base64 偏移即可），
返回 `total` + `nextCursor`。`tools/list` 在 18 个工具下不必分页，但客户端若按 2026-07-28 校验，
`ttlMs`/`cacheScope` 缺失会被判不合规——要么升级协议版本，要么继续诚实声明 2025-06-18。

**幂等。置信度：中。**
MCP 没有幂等键，唯一的表达手段是 `idempotentHint` + 服务端天然幂等。
- `trellis_task_claim` 已经是幂等的（`project.mjs:1009-1011` 返回 `idempotent: true`）→ **`idempotentHint: true`，现在没写**。
- `evidence_add` / `record_add` / `task_create` 重试即重复。建议 `evidence_add` 接受可选 `id`，
  已存在则返回既有记录并标 `deduped: true`；`task_create` 用 `source` + `title` 做软去重并回 `duplicateOf`。
- 不建议为此发明 MCP 扩展字段（`_meta` 里的自定义键客户端不会执行）。

**annotations。置信度：高。**
38 → 18 个工具全部补 `title` + `annotations`：

| 工具类 | readOnlyHint | destructiveHint | idempotentHint |
| --- | --- | --- | --- |
| status / next / *_list / *_get | true | —（readOnly 时无意义） | true |
| task_create / task_note / evidence_add / record_add | false | false（只增） | false |
| task_edit / evidence_retract / record_resolve / maintain | false | **true** | false |
| task_claim / lease_release | false | false | **true** |

当前一个都没写，按默认值（`destructiveHint: true`，§2.6）合规客户端会把只读工具也当破坏性操作。

**版本。置信度：高。**
两个选项，二选一，不要含糊：
(a) 诚实停在 2025-06-18：`initialize` 只回 `"2025-06-18"`，客户端请求别的版本时回自己的版本；
(b) 升级到 2026-07-28：补 `resultType`、`ttlMs`/`cacheScope`、`_meta` 必填字段、`server/discover`。
**建议先做 (a)**（一行改动，`server.mjs:608`），把 (b) 列为独立任务。

**推翻条件**：若目标客户端（Claude Code）对 `initialize` 返回的版本做严格匹配并拒绝 2025-06-18，
则必须直接做 (b)。目前 Claude Code 仍兼容旧版本，未观察到拒绝。

### 5.5 D5 — 把"工具被禁用"从协议错误改成工具错误

**置信度：中高。**

`server.mjs:588` 现在回 `-32601` + `method not found` 语义。改成 `isError: true` 的结果块：

```
trellis is running read-only (TRELLIS_MCP_WRITE != 1). trellis_task_transition cannot run.
Tell the user; do not retry. Read-only alternative: trellis_task_get.
```

依据：规范把"服务端不支持工具调用"归入协议错误，但把"业务逻辑上的拒绝"归入工具错误，
并明说协议错误"less likely to result in successful recovery"（`tools.mdx:743-790`）。
只读模式不是"这个方法不存在"，是"现在不允许"。

**推翻条件**：若某客户端把 `isError` 结果当作可重试的瞬时错误并自动重试（形成循环），
则改回 `-32602`（Invalid params）而不是 `-32601`，并在 message 里带上只读说明。

---

## 6. 迁移顺序（三步，不动 CLI，不破坏现有调用）

1. **步 1（纯文案 + 字段，无破坏）**：给 38 个工具补 `title`/`annotations`；描述改四段式；
   `initialize` 加 `instructions` 并修 `:608` 的版本回显；错误体保留 `details`；成功体加 `structuredContent`
   （text 保留，兼容旧客户端）；`record_list`/`task_reports`/`task_report_show` 移回 `readTools`。
   这一步就能拿到 §4.1–§4.3 大部分收益，且**零调用方改动**。
2. **步 2（加参数，向后兼容）**：`task_list` 加 `limit`/`cursor`/`status`/`fields`；`task_get` 加 `include`；
   `doc_get` 加 `include`。
3. **步 3（合并与改名，破坏性）**：按 §5.1 落地 18 个；旧名保留至少一个小版本作为**弃用别名**，
   命中时返回 `isError:false` 但 `data.deprecated: {replacedBy, removalVersion}`——让 Agent 读到"该换名字了"，
   而不是直接失败。

---

## 7. 未决（需要人拍板）

1. **协议版本**：诚实停在 2025-06-18（低成本）还是升级到 2026-07-28（新任务）？本文建议前者先做。
2. **`trellis_task_finish` 是否移出 MCP**：它确实省事（一次调用完成"跑测试→记账→推进"），
   但它把模型可控的 shell 放进了协议工具面。安全与效率要选一个。
3. **人类专属动作**（`task_answer` / `task_cancel` / `task_recover` / `adr_new` / `init`）是否真能从 MCP 移除：
   取决于实际使用方是不是"人通过 Agent 说话"。若确实是，则应保留但加 `destructiveHint` + 强制 `by: human:<name>` 校验，
   而不是直接删。
4. **`trellis_` 前缀**：本文判"保留"，但如果确认目标环境只有 Claude Code 一个客户端（必加 `mcp__trellis__`），
   去掉前缀是更干净的选择——这一条取决于部署面，不取决于规范。

---

## 8. 参考资料

规范（2026-07-28 为最新已批准版本；Trellis 声明 2025-06-18）：

- Tools — <https://modelcontextprotocol.io/specification/2026-07-28/server/tools>
- Tools（Trellis 声明的版本）— <https://modelcontextprotocol.io/specification/2025-06-18/server/tools>
- Base protocol / error codes / statelessness — <https://modelcontextprotocol.io/specification/2026-07-28/basic>
- Lifecycle / version negotiation — <https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle>
- Pagination — <https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/pagination>
- Schema（`Tool` / `ToolAnnotations` / `CallToolResult` / `ListToolsResult`）— <https://modelcontextprotocol.io/specification/2026-07-28/schema>

生产实践（Anthropic 一手）：

- Writing effective tools for agents（2025-09-11）— <https://www.anthropic.com/engineering/writing-tools-for-agents>
- Introducing advanced tool use（2025-11-24）— <https://www.anthropic.com/engineering/advanced-tool-use>
- Claude Code：Connect to tools via MCP（`mcp__<server>__<tool>`、128 字符上限、输出/错误预算、tool search）—
  <https://code.claude.com/docs/en/mcp>

本仓库（只读检视，未修改）：

- `src/mcp/server.mjs` — 工具定义、调用、错误与返回路径
- `src/core/errors.mjs` — `ProtocolError` / `RefusedError` 的 `details` 字段
- `src/core/project.mjs` — core 层校验（`priority`）、`claimTask` 的幂等分支
- `AGENTS.md` — "A rule that cannot fail is not a rule"
