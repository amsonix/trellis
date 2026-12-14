# 07 — 最近改动引入的债务（自我审查）

Type: research
Status: resolved

## Question

2026-12-12 至今的改动（P0–P4 共 9 个版本）引入了哪些新债务？已知候选：分页与截断逻辑在 CLI 与 MCP 各写一遍；`status` 新增 `health` 让体积回升；一天内 9 个版本；`task finish` 曾完全不可用。请用 git diff 与代码检索确认清单、评估每一处的修复代价，并判断哪些应当在下一轮优先偿还。给出证据位置。
## Answer

**四个候选的裁决。** C1 分页双写成立且更糟——是语义分叉（CLI 卡片 11 字段含 source，MCP 9 字段；同名 `total` 含义不同；信封三种形状）。C2 证否：`health` 只 +290 B，真凶是 `attention` 无截断（exec 态 status 187 KB，attention ≥89%）。C3 数字修正：区间实为 14 个 release / 37 小时，但「节奏是债务」成立——0.9.60 的人类 list 崩溃就是连发两版。C4 确认且更严重：16 个版本、18 天 20 小时，且 0.9.41–0.9.50 是先跑 `--run`、写 log/evidence 再拒绝，0.9.56 才 fail-fast。新发现：`next` 的 N+1（已在 0.9.64 修）、`report` 的 git-per-task（已修）、帮助表漂移（record show/record answer/doc derive 不在 SUBCOMMANDS）、README.zh 停在 11-04、SKILL "all records" 在 0.9.61 已失真。
