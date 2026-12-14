# 05 — 多 Agent 交接的最小可验证产物

Type: research
Status: resolved

## Question

多 Agent 交接时，最小可验证的交接产物应包含什么？Trellis 已把任务报告实现为 `RP-NNN`（Markdown + 索引）。业界对 handoff 的结构化字段、长度上限，以及"交接失败"（下一位 Agent 拿不到关键信息）的检测有什么实践？子 Agent 的最终文本如何可靠落盘而不依赖宿主自觉？

## Answer

**决策：报告必须从惯例升级为规则，但强制面是不对称的；头部只放可被程序判定的字段。**

1. **术语纠正**：Trellis 的子 Agent 是 delegation（agent-as-tool），不是 handoff。A2A 明确 messages "MUST NOT be considered a reliable delivery mechanism for critical information"——所以问题不是"消息没保存好"，而是"关键信息本来就不该只活在消息里"。
2. **现状核实（已复核）**：报告零强制。`checks.mjs`/`tasks.mjs` 各 0 处提及 report；`saveTaskReport` 只有 CLI 与 MCP 两个手动入口；`reportTask` 与报告模块无交集。按 AGENTS.md「一条不能失败的规则不是规则」，报告目前是惯例。mote 950 个任务只有 4 份报告（0.4%）是反面证据。
3. **强制面**：`blocked`/`canceled`/recover → 缺报告必须 `fail`（无替代信息源）；`done` → 先 `warn`，由 profile `strict` 升级（已有 `evidence.uri` + git 兜底）。
4. **头部字段**（只放可判定项）：`outcome`(done|blocked|partial，须与 task.status 一致)、`artifacts[]`{path,sha256}、`next`(单句非空)、`blockers[]`(blocked 时非空)、`evidence[]`(须存在且未 retract)。现有头缺这五项，且 `sha256` 只哈希**输入**文件，不哈希**产出**。
5. **上限**：头部 1 KB、正文 8 KB（≈1.5–2k token，Anthropic 的摘要量级）；**超限拒绝，不截断**（截断复现"静默无效"缺陷）。8 KB 置信度中，推翻条件见 §6。
6. **检测五类**：F1 没写报告（终态任务集 − 报告覆盖集）、F2 空壳、F3 指针断链、F4 内容陈旧、F5 语义缺失。F1–F4 可程序化。
7. **已确认的洞**：`report-show` 在 index 命中但文件缺失时抛裸 ENOENT（`reports.mjs:151` 无 `exists()` 守卫）——与已修复的"误导错误码"同族。
8. **落盘可信度排序**：工具写入的报告文件 > `SubagentHandback.tool_input.message` > `last_assistant_message` > transcript（Claude Code 文档警告 transcript 可能滞后）。`SubagentStop` 返回 `decision:"block"` 是唯一"不依赖自觉"的机制，但需宿主配置；本机 DSH 未找到等价物。

**推翻条件**（§6）：实测有/无报告对交接成功率无差异；或 mote 的 4 份报告无人读取；或编码 Agent 的最佳返回长度与 1–2k token 显著不同。
