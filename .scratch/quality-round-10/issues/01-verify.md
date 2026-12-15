# 01 — 复核 I/O 收口与回归

Type: research
Status: resolved

## Question

复核 0.9.93：(a) `node scripts/health.mjs` 是否 fs 1 / store 7 / dead 0，并确认只有 util.mjs 导入 node:fs（git grep）；health-baseline.json 是否与读数一致。(b) 抽查 I/O 重构语义：lock（并发/重入，`test/lease.test.mjs`/`test/audit.test.mjs`）、backup/restore 与 restore --force 拒绝、compact 日志与 evidence 归档、init 不覆盖 SKILL（writeTextExclusive 的 wx 语义）——找出相关测试并单跑，报告通过数。(c) npm test 是否 430 通过；coverage-gate 是否 ok，报告模块数、覆盖率与最低分支模块。(d) AGENTS.md 的 fs 描述是否与代码一致；CHANGELOG 0.9.92/0.9.93 与实现是否一致。(e) 仓库是否只改了 .scratch。

## Answer

**I/O 收口属实、语义无回退；但抽出一条由我引入的恒真断言。**

- health：exit 0，fs **1**（仅 `src/core/util.mjs`）/ store 7 / dead 0，基线与读数逐项一致；`git grep node:fs -- src/core` 只有 util。
- 单跑全 pass：lease 3/3、audit 3/3、backup 2/2、compact 5/5、init 5/5（含不覆盖 SKILL，util.mjs:131 的 wx）、core-branches 5/5（restore --force）、concurrency 4/4、lease-reap 5/5、lease-missing-state 1/1。
- **新问题**：`test/core-branches.test.mjs:82` 的 force 成功断言是恒真式；且没有 stale/重入锁的专门测试。
- npm test 430/430；coverage-gate ok（lines 91.76%, branches 82.74%, functions 86.85%，min of 2，42 modules，最低分支 src/core/lock.mjs 61.54%）。
- AGENTS.md 与代码一致（util 唯一 node:fs）；CHANGELOG 0.9.92/0.9.93 数字与实现一致（fs 11→6→1、store 10→7、8 个 helper 名都在 util 并被使用）。措辞观察：health 默认只打印计数，清单要 `--json`。
- 仓库只有 .scratch/quality-round-10 未跟踪；HEAD 97f4586，版本 0.9.93。
