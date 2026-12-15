# 01 — 复核进程内覆盖率与行为测试

Type: research
Status: resolved

## Question

复核 0.9.91：(a) 覆盖门是否稳定：连续跑两次 `node scripts/coverage-gate.mjs`（每次跑两遍），报告每次 cli 分支/行与模块数；是否稳定在 ±1pp 内、模块数是否为 42（两个 server.mjs 分开）。(b) 读 scripts/coverage-gate.mjs：确认 parseFileRows 按路径作 key、evaluate 用 basename 查地板、COVERAGE_EXEMPT 仍按 basename；确认 NODE_OPTIONS 抑制子进程覆盖率的机制存在。(c) 六个测试文件是否真的进程内调用 main（cli-inprocess 辅助）；(d) docs 行为测试是否有 5 条（ask、next、evidence、approver、agent-loop），单跑通过；(e) npm test 是否 430 通过、health 是否 fs 11/store 10/dead 0。

## Answer

**覆盖门读数稳定在 ~1pp；模块数 42；行为测试都在。它同时纠正了我两处笔误。**

- 覆盖门连续跑两次，均 exit 0：all-files 91.89/82.98/86.81 与 91.82/82.79/86.81（Δ0.07/0.19/0.00pp），42 modules，最低分支 `src/a2a/server.mjs` 66.67%（cli 不再是最低，门的单行输出里也不列 cli）。用门的 parse/merge 复刻本机调用，cli 行 96.38/96.26（Δ0.12），分支 85.03/83.69（**Δ1.34pp**，略超 1pp）。
- 源码确认：`parseFileRows` 按路径作 key；`evaluateFileFloors` 用 basename 查地板与豁免；`runSuite` 用 `NODE_OPTIONS=--import test/disable-child-coverage.mjs`，该模块只在 `NODE_TEST_CONTEXT` 存在时删 `NODE_V8_COVERAGE`（实测）。
- **导入 runCli 的测试文件是 10 个（9 个消费套件 + 辅助文件）**，不是我 CHANGELOG 里写的「六个」。
- `test/docs-behavior.test.mjs` 有 **4 个** test（ask/next/evidence/approver）；第 5 条行为测试在 `test/agent-loop.test.mjs`。我上一条说「5 条在 docs-behavior」不准确。
- `npm test` 430/430；health fs 11 / store 10 / dead 0；仓库只改了 .scratch。

证据见 [`../research/01-verify.md`](../research/01-verify.md)。
