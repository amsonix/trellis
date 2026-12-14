# 07 — 最近改动引入的债务（自我审查）

Type: research
Status: claimed

## Question

2026-12-12 至今的改动（P0–P4 共 9 个版本）引入了哪些新债务？已知候选：分页与截断逻辑在 CLI 与 MCP 各写一遍；`status` 新增 `health` 让体积回升；一天内 9 个版本；`task finish` 曾完全不可用。请用 git diff 与代码检索确认清单、评估每一处的修复代价，并判断哪些应当在下一轮优先偿还。给出证据位置。
