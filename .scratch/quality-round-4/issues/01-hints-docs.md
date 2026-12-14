# 01 — 复核 0.9.81 的 hint、文档与输出

Type: research
Status: resolved

## Question

复核 0.9.81：(a) 重新计算 hint 可执行率（第三轮基线 46/84 可执行、37 方向可疑、1 错误）——逐条取 `src/core/hints.mjs` 的反引号命令，在临时项目里判定能否原样执行、方向是否正确。同时验证"每条 hint 含已知命令族"的测试是否真的在；(b) 文档：第三轮列的 4 处残留（cli usage `<Q-NNN>`、docs 测试只查词汇层、CHANGELOG 数字、`task answer` undefined）现在各是什么状态；(c) `task answer` 人类输出是否为 `answered R-001; T-001 is in_progress`。给出数字与命令。

## Answer

**hint 可执行率 86.9%（73/84），文档 2/4 已修，`task answer` 输出正确；但 0.9.81 的“all 84 runnable”是过度声明。**

- hint 三分类：**73 可执行 / 10 方向可疑 / 1 错误**（第三轮 46/37/1）。上轮 37 条方向可疑中 27 条现可执行。剩余 10 条仍缺必填参数（`--by`/task id/`--run`/`--task`），执行即 exit 2 USAGE；`ADR_STATUS_MISSING` 在触发态下指向的 `adr new` 仍不修复 0001，计为错误。
- “每条 hint 含已知命令族”的测试确实存在（`test/error-hints.test.mjs`），但它只查存在/家族，不查必填 flag——所以那 10 条 USAGE 仍全绿。
- 文档：`<Q-NNN>` 与 `task answer` undefined 已修；仍残留 docs 测试只查词汇层、CHANGELOG 的 9/10 数字；`task answer` 的 help 与 SUBCOMMANDS 均存在（已核实），该条按票据口径保留。0.9.81 CHANGELOG 写“all 84 runnable”与 73/84 不符。
- 全量 `node --test` 391/391；`task answer` 输出 `answered R-001; T-001 is in_progress`。

证据见 [`../research/01-hints-docs.md`](../research/01-hints-docs.md)。
