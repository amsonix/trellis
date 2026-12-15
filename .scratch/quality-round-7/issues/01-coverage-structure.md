# 01 — 复核结构与覆盖率

Type: research
Status: resolved

## Question

复核 0.9.88：(a) health 基线：`node scripts/health.mjs` 是否报告 fs 11 / store 10 / dead 0；检查 `gates.mjs`、`adr.mjs`、`docs.mjs`、`board.mjs` 是否仍 import `node:fs`，I/O 是否真移到 `util`/调用方（不是换名藏起来）；`exportA2A` 是否由调用方传 state。(b) 覆盖率：跑 `node --test --experimental-test-coverage`，报告 `cli.mjs`、`text.mjs`、`backup.mjs`、`docs.mjs`、`adr.mjs` 的行/分支覆盖率，并说明与 0.9.84（cli 分支持平 ~52%、text 55.8%、backup 66.7%、docs 56.3%、adr 68.8%）的对照；连跑两次看读数是否稳定。(c) `npm test` 是否 422 通过；health/coverage-gate 是否通过。

## Answer

**结构与覆盖率均通过；但覆盖读数有噪声，且我给的对照基线有一处不准。**

- health：fs 11 / store 10 / dead 0（38 模块、0 环、0 分层）。gates/adr/docs/board 无 `node:fs`；I/O 真移到 util（新增 `listDirStrict`、导出 `ensureDir`/`writeText`），非换名。exportA2A 不再 import store，缺 state 抛 TypeError；9 处调用全传 state。
- 覆盖率（两次，422 pass）：cli 行 97.09–97.80 / 分支 **61.39–62.11**；text 71.15、backup 91.67、docs 66.67、adr 77.14；all files 81.1–81.3 分支。0.9.84 同环境重测：cli 分支 **48.20**（不是票据写的 ~52%，那是 0.9.85）、text 55.81、backup 66.67、docs 56.25、adr 68.75——五模块均升，cli +13.2~13.9pp。
- 读数不稳：coverage-gate 一次 60.23%；run2 把无测试执行的 `scope suggest`（1534–1548）记为已覆盖；**报告所称 62.6% 未复现（最高 62.11）**。
- `npm test` 422/422；coverage-gate ok；health exit 0；仓库无改动。

证据见 [`../research/01-coverage-structure.md`](../research/01-coverage-structure.md)。
