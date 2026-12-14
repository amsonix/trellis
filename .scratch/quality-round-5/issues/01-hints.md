# 01 — 复核 hint 可执行率与文档

Type: research
Status: resolved

## Question

复核 0.9.82：(a) 重算 hint 可执行率——逐条取 `src/core/hints.mjs` 的反引号命令，在临时项目里执行（占位符按语义填值），按第四轮的判据分类（可执行 = exit 0/3/4；方向可疑 = 无完整命令或 exit 2；错误 = 触发状态下方向错）。第四轮基线 73 可执行 / 10 方向可疑 / 1 错误。特别验证那 10 条补了参数的 hint 现在是否通过；(b) 验证新加的 hint 行为测试（`test/error-hints.test.mjs`）真的能失败：删掉某条 hint 的 `--by`，套件是否红；(c) 文档语义断言的现状：`next` 的 tasksTotal/truncated、ask 不改状态、README 不教 pending；CHANGELOG 的 9/10 与 "73 runnable" 更正是否在；(d) `task answer` 输出。

## Answer

**exit-code 口径 84/84 可执行；严格口径仍有 5 条方向错；文档三处仍与代码矛盾。**

- 三分类（exit-code 口径）：**84 可执行 / 0 方向可疑 / 0 错误**（85 条命令无 exit 2）。第四轮那 10 条补参全部通过；`ADR_STATUS_MISSING` 按触发态重判通过。
- 严格口径（错误 = 触发状态下方向错）：**79 / 0 / 5**。5 条不消除触发错误：`TASK_BLOCKED_BY_DEPENDENCY`、`TASK_STATE_LEGACY`、`TASK_STATUS_INVALID`、`TASK_FINISH_FAILED`、`EVIDENCE_REQUIRED`（2 条硬失败 + 3 条分支/后续步骤失败）。
- 负控：临时副本删掉 `EVIDENCE_REQUIRED` 的 `--by` → `node --test test/error-hints.test.mjs` 变红（9 中 1 败）；仓库未改。
- 文档：`AGENTS.md:55`、`README.md:401-403`、`README.zh.md:313-314` 仍说 `task ask` 阻塞任务；`README.zh.md:270` 仍写 `<Q-NNN>`。CHANGELOG 两处更正都在。
- `task answer` 输出 `answered R-001; T-001 is in_progress`。
- 393/393 通过；`git status` 仅 .scratch。

证据见 [`../research/01-hints.md`](../research/01-hints.md)。
