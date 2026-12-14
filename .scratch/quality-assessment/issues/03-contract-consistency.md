# 03 — 契约一致性：文档、CLI、MCP、skill 是否说同一件事

Type: research
Status: claimed

## Question

Trellis 有四处描述同一套协议：SPEC.md、README、CLI 的 HELP、MCP 工具描述、以及注入项目的 skill。它们现在是否一致？请用可复现方法找漂移：列出 HELP 中的命令与 SUBCOMMANDS/dispatch 的差集、MCP 工具描述中提到的其他工具名是否都真实存在、SPEC 中提到的命令是否都能在 CLI 中找到、skill 中教的操作是否都有对应实现。给出每一处不一致的位置与 1–5 分的扣分点。
