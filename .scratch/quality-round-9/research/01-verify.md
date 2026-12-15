# 01 — 复核进程内覆盖率与行为测试（0.9.91）

Research date: 2026-12-15
Repo: `/Users/micoshowtime/Documents/trellis`
Baseline: `v0.9.91`（HEAD `c89eb30` = `v0.9.91-1-gc89eb30`；与 tag 的差异只有 `.scratch/quality-round-8/report.md`，`src/`、`test/`、`scripts/` 与 tag 完全一致）
Runtime: Node `v26.5.0`, npm `11.17.0`, package version `0.9.91`
Mode: 只读；临时文件均写在 `/tmp/trellis-q9-01/`。工作树仅有未跟踪的 `.scratch/quality-round-9/`。

## 结论速览

| 项 | 结果 |
|---|---|
| (a) 覆盖门两次实跑 | 均 exit 0；all files 行 91.89%→91.82%（Δ0.07pp）、分支 82.98%→82.79%（Δ0.19pp）、函数 86.81%→86.81%；两次均 42 modules；最低分支均为 `src/a2a/server.mjs 66.67%` |
| (a) cli 读数（门等价复算） | 行 96.38% / 96.26%（Δ0.12pp）；分支 85.03% / 83.69%（Δ1.34pp，合并两次内跑后的门读数）；每次均 42 modules；函数均 88.50% |
| (b) 门源码机制 | 三项全部确认：按路径作 key；地板/豁免按 basename；`NODE_OPTIONS=--import test/disable-child-coverage.mjs` 在测试进程删除 `NODE_V8_COVERAGE` |
| (c) 进程内 `runCli` | **10 个测试文件**导入并使用（9 个消费套件 + `cli-inproc.test.mjs` 自测），不是 6 个；全部经 `runCli` 调用 `main()` |
| (d) docs 行为测试 | `test/docs-behavior.test.mjs` **只有 4 个 test**（ask、next、evidence、approver），单跑 4/4 通过；第 5 条 agent-loop 在 `test/agent-loop.test.mjs`，单跑 1/1 通过 |
| (e) 全量测试 | `npm test` exit 0，**430 tests / 430 pass / 0 fail** |
| (e) health | 38 modules，0 cycles，0 layering violations；core `node:fs` **11**、`store` **10**、dead exports **0**（0 new），exit 0 |

## (a) 覆盖门实跑

连续两次：

```text
$ node scripts/coverage-gate.mjs
coverage-gate: ok (lines 91.89%, branches 82.98%, functions 86.81%; min of 2 runs, 42 modules, lowest branch coverage src/a2a/server.mjs 66.67%)
exit 0, wall 169.16s

$ node scripts/coverage-gate.mjs
coverage-gate: ok (lines 91.82%, branches 82.79%, functions 86.81%; min of 2 runs, 42 modules, lowest branch coverage src/a2a/server.mjs 66.67%)
exit 0, wall 141.50s
```

- 每次内部确实顺序跑两遍并取逐模块低值（`scripts/coverage-gate.mjs:154`、`:168-169`）。
- 两次调用之间：行 0.07pp、分支 0.19pp、函数 0.00pp；模块数均为 42，稳定在 1pp 内。
- 模块数 42 在本次四次 gate 等价调用中一致。最低分支模块是 `src/a2a/server.mjs`（路径形式），证明同名 `server.mjs` 不再合并；`src/mcp/server.mjs` 是另一行。
- **限制**：0.9.91 的门只打印 all-files 汇总和最低分支模块，**不打印 `cli.mjs` 行**。`cli.mjs` 不再是全库最低分支（66.67% 的 a2a server 更低），所以 ticket 要求的 cli 数字无法从这两条门输出直接读到。

为取得 cli 读数，我另写了一个只读测量脚本（`/tmp/trellis-q9-01/measure-cli.mjs`）：直接 import 同一份门的 `parseFileRows`/`parseCoverage`/`mergeRows`/`mergeCoverage`，并逐字复刻 `runSuite()` 的参数（`--test --experimental-test-coverage --test-concurrency=4`、同一 `NODE_OPTIONS`、同一 cwd），每“门调用”仍跑两遍测试。两次门等价调用：

| 门等价调用 | 内跑 1 cli 行/分支/函数 | 内跑 2 cli 行/分支/函数 | 合并 cli（min） | 模块数 |
|---|---|---|---|---|
| A | 96.38 / 85.03 / 88.50 | 96.38 / 85.03 / 88.50 | 96.38 / 85.03 / 88.50 | 42 |
| B | 96.26 / 83.69 / 88.50 | 96.26 / 84.52 / 88.50 | 96.26 / 83.69 / 88.50 | 42 |

- cli 行差 0.12pp，**cli 分支差 1.34pp**，函数不变；模块数均为 42。`cli.mjs` 行与分支仍稳定在高位，但跨调用的分支抖动略大于 1pp。
- 分支抖动的直接证据：内跑未覆盖区间 A 两次都相同；B 的第一次多出 `1305-1306`，第二次变成 `1363-1364`。同版本、同命令下 V8 分支归属仍有小幅抖动。
- 两次真实门的 all-files 分支为 82.98% / 82.79%，与等价实测 A/B 的 82.87% / 82.67% 同量级，说明复刻口径一致。
- 对 0.9.90 changelog（`CHANGELOG.md:20-30`）说的 “stable within about one point”：all-files 与 cli 行成立；cli 分支实测 1.34pp，略超“约 1pp”，应表述为约 1–1.5pp。

## (b) `scripts/coverage-gate.mjs` 源码确认

1. **按路径作 key**：`parseFileRows` 用目录栈推导 `[...stack.slice(0, depth), name].join('/')`（`scripts/coverage-gate.mjs:36-59`，关键行 `:50-52`），注释明确解释 `a2a/server.mjs` 与 `mcp/server.mjs` 不能合并。单测 `test/coverage-gate.test.mjs:24-32` 断言两个 server 行都存活（`rows.size === 4`）。
2. **用 basename 查地板/豁免**：`evaluateFileFloors` 先 `const name = path.split('/').pop()`（`:65`），再 `COVERAGE_EXEMPT.has(name)`（`:66`）和 `FILE_FLOORS[name]`（`:67`）；豁免集合本身是 basename 集合 `new Set(['server.mjs', 'coverage-gate.mjs', 'negative-controls.mjs'])`（`:34`）。单测 `test/coverage-gate.test.mjs:34-55` 覆盖具名模块、默认地板、豁免和边界值。
3. **抑制子进程覆盖率**：`runSuite()` 把 `test/disable-child-coverage.mjs` 转成 file URL，追加到 `NODE_OPTIONS` 的 `--import`（`scripts/coverage-gate.mjs:132-151`，关键行 `:139-140`）；`test/disable-child-coverage.mjs:6` 仅在 `NODE_TEST_CONTEXT` 存在时删除 `NODE_V8_COVERAGE`。实测：
   - `NODE_TEST_CONTEXT=1 NODE_V8_COVERAGE=/tmp/foo NODE_OPTIONS="--import <file-url>" node -e ...` → `NODE_V8_COVERAGE=undefined`
   - 去掉 `NODE_TEST_CONTEXT` → 仍为 `/tmp/foo`

   即：测试文件进程（node:test 会标记 `NODE_TEST_CONTEXT`）在 spawn CLI 前丢掉子进程覆盖率；CLI 覆盖率只能来自 in-process 调用 `main()` 的测试。零散子进程仍能看到环境变量，不会误伤其他场景。
4. 附带确认：`main` 顺序执行 `[await runSuite(), await runSuite()]` 并 `mergeRows` / `mergeCoverage` 取低值（`:154-171`）。

## (c) 使用 `test/cli-inproc.mjs` 的 `runCli` 的测试文件

`test/cli-inproc.mjs:5` 导入 `main`，`:15` 调用 `await main(argv)`。以下 **10 个测试文件**导入并调用 `runCli`（`grep "import.*runCli.*cli-inproc" test/*.mjs`）：

- `test/agent-loop.test.mjs`
- `test/cli-branches.test.mjs`
- `test/cli-human.test.mjs`
- `test/cli-output.test.mjs`
- `test/cli-surfaces.test.mjs`
- `test/cli-usage.test.mjs`
- `test/docs-behavior.test.mjs`
- `test/hint-trigger-states.test.mjs`
- `test/records-channels.test.mjs`
- `test/cli-inproc.test.mjs`（辅助自身的两个测试）

其中 9 个是业务测试套件；除 `cli-inproc.test.mjs` 外，其余 9 个都在测试体里实际调用了 `runCli`。全仓没有其他文件直接 import `src/cli.mjs` 的 `main`（只有 `test/cli-inproc.mjs:5`）。

> 与 ticket / changelog 的差异：`CHANGELOG.md` 0.9.90 写 “Six suites now use that harness”，commit `1804b73` 也写 “six suites call main() in process”；实际导入 `runCli` 的测试文件是 10 个（9 个业务套件 + 辅助自测）。机制本身是真的，数量描述偏旧。

## (d) docs 行为测试

`test/docs-behavior.test.mjs` 共 **4 个** `test(...)`：

| 行 | 测试名 | 核心断言 |
|---|---|---|
| `:36` | ask leaves the task status unchanged, and the docs say so | CLI ask 不改变 task 状态，SPEC/README/AGENTS 必须匹配说法 |
| `:59` | next is bounded as documented, and the spec says so | `next` 默认最多 10 条、`truncated`/`tasksTotal`，SPEC 必须匹配 |
| `:84` | a done report needs passing evidence, and the docs say so | 无证据 `task report --state done` → exit 3 + `EVIDENCE_REQUIRED`；补证据后 exit 0；README/AGENTS 必须匹配 |
| `:107` | a gate approver must not be the producer, and the docs say so | 生产者自批 G1 → exit 3 + `GATE_APPROVER`；换 approver 后通过；AGENTS 必须匹配 |

单跑结果：`ℹ tests 4 / pass 4 / fail 0`（exit 0，约 4.4s）。

ticket 提到第 5 条 agent-loop 并不在 `docs-behavior.test.mjs`：它在 `test/agent-loop.test.mjs:24`，走完 status→next→claim→evidence→finish→next 并断言 `skills/trellis/SKILL.md` 仍含 `task claim`、`evidence add`、`task finish`。单跑结果：`ℹ tests 1 / pass 1 / fail 0`。因此：

- 严格按 “docs-behavior 内有 5 个 test” 的判据：**不成立（4 个）**。
- 按 “5 条行为测试（4 条 doc-paired + 1 条 agent-loop）都在且单跑通过” 的意图：**成立**，但第 5 条在另一个文件。
- 这不是 0.9.90 的回归：commit `1804b73` 在 docs-behavior 只新增了 evidence、approver 两条，此前已有 ask、next 两条；agent-loop 是 0.9.89 单独加入的。

## (e) 全量测试与 health

```text
$ npm test
ℹ tests 430
ℹ suites 0
ℹ pass 430
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 48182.595292
exit 0
```

```text
$ node scripts/health.mjs
health: 38 modules, 0 cycle(s), 0 layering violation(s)
health: core imports node:fs in 11 file(s), store in 10 file(s), dead exports 0 (0 new)
exit 0
```

`package.json` 的 test 脚本就是 `node --test`；health 与 `scripts/health-baseline.json` 的 ratchet 对齐（11 个 fs、10 个 store、dead 空）。

## 发现与判断

1. **覆盖门本身可复算、可复算地通过**：42 modules、all-files 波动 0.19pp、cli 行 0.12pp、cli 函数 0；最低分支稳定在 a2a server 66.67%。
2. **cli 分支仍有约 1.3pp 的跨调用抖动静默存在**：门内“取两遍低值”把单次噪点压到 85.03 / 83.69，但两次门之间的 cli 分支仍差 1.34pp。对“约 1pp”的对外表述应留余量，或让门也打印 cli 行以便每次复核。
3. **门输出缺 cli 明细**：本次 ticket 要求 cli 数字，但 0.9.91 的门输出只有 all-files 与最低分支模块；一旦 cli 不再是“最低”，读数就从输出里消失。复算必须复刻 `runSuite`，成本较高（额外 4 遍测试）。这是可观测性缺口，不是功能缺陷。
4. **两处文档/票据计数与代码不符**：“六个 in-process 套件”实为 9 个消费套件（含辅助自测 10 个）；“docs-behavior 5 条”实为 4 条 + 独立 agent-loop 1 条。两者都不影响行为本身，但引用时应更正。
5. 工作树只新增了 `.scratch/quality-round-9/`；对仓库代码、测试、脚本零修改。

## 复现命令

```bash
# a) 覆盖门两次（约 2×70s/次）
cd /Users/micoshowtime/Documents/trellis
node scripts/coverage-gate.mjs
node scripts/coverage-gate.mjs

# c) runCli 使用文件
grep -l "import.*runCli.*cli-inproc" test/*.mjs | sort

# d) 行为测试单跑
node --test test/docs-behavior.test.mjs
node --test test/agent-loop.test.mjs

# e) 全量与结构健康
npm test
node scripts/health.mjs
```
