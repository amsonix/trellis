# 02 — 复核行为修复与回归

Type: research
Status: resolved

## Question

复核 0.9.88 的行为修复：(a) `trellis a2a serve --port 0` 现在是否真的启动并打印 `A2A endpoint:`（0.9.87 前必报 `a2a supports: serve`）；(b) `trellis task claim T-001 --by executor:w1 --dry-run` 是否被接受并打印 `would claim`（0.9.86 前报 does not take --dry-run）；(c) `trellis task edit T-001 --depends-on -` 是否清空依赖（0.9.83 前会加一个名为 - 的依赖）；(d) docs 行为测试（`test/docs-behavior.test.mjs`）是否存在且通过，断言 ask 不改状态、next 上限；(e) 抽查 3 个钉住码（LOCK_UNREADABLE、TASK_PARENT_SELF、TASK_ACCEPTANCE_EMPTY）突变仍 RED；仓库无修改。

## Answer

**五项行为修复全部通过，422 测试无回归。**

- `a2a serve --port 0`：打印 `A2A endpoint:`，agent card HTTP 200；此前必报 `a2a supports: serve`。
- `task claim --dry-run`：exit 0，打印 `would claim T-001 ...`，不建 lease、状态仍 `todo`。
- `--depends-on -`：先设依赖 T-002，执行后 `dependsOn: []`、板面为 `-`。
- `test/docs-behavior.test.mjs`：存在、单跑 2/2，含 ask 不改状态与 next 上限（10 / truncated / tasksTotal）断言。
- 钉住抽查 3/3 RED（LOCK_UNREADABLE、TASK_PARENT_SELF、TASK_ACCEPTANCE_EMPTY）；`npm test` 422/422；仓库无源码改动。

证据见 [`../research/02-behavior-fixes.md`](../research/02-behavior-fixes.md)。
