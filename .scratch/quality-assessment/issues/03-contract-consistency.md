# 03 — 契约一致性：文档、CLI、MCP、skill 是否说同一件事

Type: research
Status: resolved

## Question

Trellis 有四处描述同一套协议：SPEC.md、README、CLI 的 HELP、MCP 工具描述、以及注入项目的 skill。它们现在是否一致？请用可复现方法找漂移：列出 HELP 中的命令与 SUBCOMMANDS/dispatch 的差集、MCP 工具描述中提到的其他工具名是否都真实存在、SPEC 中提到的命令是否都能在 CLI 中找到、skill 中教的操作是否都有对应实现。给出每一处不一致的位置与 1–5 分的扣分点。
## Answer

**3/5（词汇层 5、语义层 2）。** 历史三次漂移已修（`task decide` 已无、SUBCOMMANDS 单表、`record_show` 已存在，40 工具 0 悬空引用）；命令引用 75/75 可解析。仍开：`doc show` 被粘贴错的 `task show` 遮蔽（已修 0.9.63）、`doc derive` 影子写路径（已修）；SPEC §7 自相矛盾（ask 说移到 pending 又说状态不变，`pending` 残留 5 处）；MCP `task_ask` 说 "becomes blocked"（实现不改状态且 blocked 已退役）；README 只登记 23/40 个 MCP 工具；`task answer` 的 ID 在 --help/HELP/MCP 三处说法不一；`--help` 完全没提 `record` 整族；HELP 重复键导致 `help task reports` 打印 undefined。**skill 是四个表面里最准的一份。**
