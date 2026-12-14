# 07 — MCP 工具面的设计约束

Type: research
Status: resolved

## Question

MCP 工具的数量、粒度与返回结构如何影响 Agent 的成功率？官方规范与生产实践对工具命名、描述文本、错误返回、分页、幂等性有什么建议？Trellis 当前有 30+ 个 MCP 工具，是否过多；应合并还是拆分；返回体应包含什么、不应包含什么？

## Answer

**决策：工具数量不是主要矛盾，"混淆对"才是；先改文案与归类，再谈合并。**

1. **规模**：实际 38 个（16 读 + 22 写）。Claude Code 已对 MCP 工具做 tool search 延迟加载，所以数量本身不是瓶颈。
2. **主要病灶是 5 组混淆对**，最严重的是 `trellis_task_report`（改状态）vs `trellis_task_reports`（列存档），只差一个 `s`。Anthropic 官方把"命名相近导致选错"列为最常见失败源。最高性价比改动：每条描述加 `Use when / Not for (use X)` 两段 + `initialize.instructions`，**零调用方改动**即可消掉大部分混淆。
3. **合并目标 18 个（8 读 + 10 写）**，判据"一个意图一个入口"，完整映射见研究文档。
4. **人类专属动作应移出 MCP**：`init` / `task_answer` / `task_cancel` / `task_recover` / `adr_new`。尤其 `task_answer` 自述 "as a human"，放进模型工具面等于邀请自问自答，与 AGENTS.md 的自审禁令冲突。
5. **`trellis_task_finish` 待人类拍板**：它把跑 shell、记账、改状态三合一，是安全面上的单点。
6. **返回体缺契约**：成功体是 `JSON.stringify(data,null,2)` 塞进 text，无 `structuredContent`/`outputSchema`；失败时 `error.details` 被丢弃（`LEASE_CONFLICT` 的 holder 信息丢失）；列表无 `total/cursor/limit`，`task_list` 无任何上限。
7. **三个规范级缺陷（小改）**：`initialize` 原样回显客户端 `protocolVersion`（规范要求不支持就回自己的）；禁用工具回 `-32601`（应为 `isError` 工具错误）；零 `annotations`（`destructiveHint` 默认 true，等于把 `trellis_status` 当破坏性操作）。
8. **三个只读工具被错放进 `writeTools`**：`record_list`、`task_reports`、`task_report_show`。只读服务器下 Agent 看不到记录列表，会重写一遍。

**待人类决策的 4 点**：协议版本停在 2025-06-18 还是升级；`task_finish` 是否移出；五个人类专属动作是否真能移出；`trellis_` 前缀去留（建议保留）。

**推翻条件**：若 18 个版本在真实任务集上的选择错误率不低于 38 个版本；或客户端忽略 `structuredContent` 只读 text。
