# 02 — 回归与钉住抽查

Type: research
Status: resolved

## Question

复核 0.9.83 无回退：抽查 3 个钉住码（LOCK_UNREADABLE、TASK_PARENT_SELF、TASK_BLOCKED_BY_DEPENDENCY）突变实测 RED；`npm test` 395 通过；coverage-gate 与 health 通过；`git status` 无 src 修改（突变在 /tmp 副本）。

## Answer

**无回退；票据前提有一处错误。**

- LOCK_UNREADABLE、TASK_PARENT_SELF 仍 RED；`TASK_BLOCKED_BY_DEPENDENCY` **不是 blocking check 码**（只在 `project.mjs:1157` 抛 `RefusedError`，`negative-controls --code --run` 报 `blocking codes: 0`）→ 样本应记 **2 RED + 1 N/A**。
- `npm test` 395 pass / 0 fail（115 s）；coverage-gate lines 91.89% / branches 79.43% / functions 86.75%；health 38 模块、0 环、0 分层、33 死导出、0 新增。
- `git status` 仅 .scratch；HEAD 相对 tag 无 src/test 改动。

证据见 [`../research/02-regression.md`](../research/02-regression.md)。
