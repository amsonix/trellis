# 02 — 抽样复核钉住与回归

Type: research
Status: resolved

## Question

复核 0.9.82 没有回退：(a) 抽查 5 个上一轮由 GREEN 转 RED 的码（LOCK_UNREADABLE、TASK_PARENT_SELF、TASK_NOT_DONE、TASK_ACCEPTANCE_EMPTY、SECTION_EMPTY）突变实测仍为 RED；(b) 全量 `npm test` 是否 393 通过；(c) 覆盖门与 health 是否通过；(d) `scripts/negative-controls.mjs` 的扫描计数（58 码）是否仍一致。预算约 20 分钟。

## Answer

**无回退：5/5 抽查码仍 RED，58 码扫描一致，393 测试通过，覆盖门与 health 通过。**

- 抽查：LOCK_UNREADABLE、TASK_PARENT_SELF、TASK_NOT_DONE、TASK_ACCEPTANCE_EMPTY、SECTION_EMPTY 全部 RED（GREEN 0）。
- `npm test` 393 pass / 0 fail；coverage-gate lines 91.85%、branches 78.43%、functions 86.85%；health 38 模块、0 环、0 分层、33 死导出、0 新增。
- `scripts/negative-controls.mjs` 显示 58 阻塞码 / 58 命名 / 0 unnamed；仓库无修改。
- 附带观察：`test/blocking-checks.test.mjs:398` 的注释仍称 `LOCK_UNREADABLE` 没有控制，但 `:675` 已有严重级控制——**注释过期**（本轮只记录，不改）。

证据见 [`../research/02-pinning-regression.md`](../research/02-pinning-regression.md)。
