# 01 — 复核 0.9.89 的覆盖门与 agent-loop

Type: research · Status: done · Researched: 2026-12-15 16:02–16:08 +08
票据：`.scratch/quality-round-8/issues/01-verify-gate-agentloop.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `43adceec`（`v0.9.89` tag 为 `5b4ce5c`；HEAD 与 tag 只差 `.scratch/quality-round-7/report.md` 6 行），Node v26.5.0，424 个用例
约束：源仓库只读；临时产物都在 `/tmp/`（`trellis-gate-out.txt`、`trellis-gate-err.txt`、`trellis-cov-1.txt`、`trellis-cov-2.txt`、`trellis-agentloop.txt`、`trellis-npmtest.txt`），仓内唯一写入是本文件。
方法说明：已先调用 research skill。当前会话是 delegated subagent、委派深度上限为 0，不能再起后台 agent，因此按该 skill 的直接取证方式在本会话完成。

---

## 0. 结论（先给答案）

| 票据项 | 结果 |
|---|---|
| (a) main 真跑两遍 + 取低值 | **是**：`const runs = [await runSuite(), await runSuite()]`；`mergeCoverage(totals[0], totals[1])` 与 `mergeRows(parseFileRows(runs[0]), parseFileRows(runs[1]))` 的结果直接进入失败判定，不是只打印文案 |
| (a) gate 实跑 | exit 0，**124s**；`coverage-gate: ok (lines 92.92%, branches 80.59%, functions 87.9%; min of 2 runs, 42 modules, lowest branch coverage cli.mjs 57.82%)` |
| (b) 两次独立覆盖率 | 均 exit 0、424/424；`cli.mjs` 分支 **62.11% / 62.60%**；gate 的 cli **57.82%**，**低于**两次中的低值 62.11%（票据判据满足） |
| (b) 读数稳定性 | 仍不稳：四次 cli 分支读数跨 **57.82–62.60**（4.78pp）；gate 的 `all files` 行数是 92.92%，反而**高于**两次独立跑的 92.82/92.88，说明"min of 2"只保证单次 gate 调用内部的低值，不保证跨调用取到全局低值 |
| (c) agent-loop 测试 | 文件存在，单跑 **1 pass / 0 fail**（约 1.4s）；断言 status→next→claim→evidence→finish→next 全流程，并检查 `SKILL.md` 含 `task claim` / `evidence add` / `task finish` |
| (d) `npm test` | exit 0；**tests 424 / pass 424 / fail 0**（约 67s） |
| (d) health | **fs 11 / store 10 / dead 0**（0 new）；38 modules、0 cycle、0 layering，通过 |
| (d) 工作树 | 仅 `?? .scratch/quality-round-8/` |

---

## 1. (a) `scripts/coverage-gate.mjs`：两遍与取低值是真的

### 1.1 源码链路

- `runSuite()`（`scripts/coverage-gate.mjs:127-141`）用 `node --test --experimental-test-coverage --test-concurrency=4`（Windows 为 1）跑整套测试，返回 `{ stdout, code }`。
- `main()`（`:143-172`）：
  - `:144` `const runs = [await runSuite(), await runSuite()];` —— **顺序两次**；
  - `:145-151` 任一遍 suite 失败即整体 exit 1；
  - `:153-157` 两遍都解析 `all files` 行，缺行即失败；
  - `:158` `const conservative = mergeCoverage(totals[0], totals[1]);`；
  - `:159` `const rows = mergeRows(parseFileRows(runs[0].stdout), parseFileRows(runs[1].stdout));`；
  - `:161` 失败判定用的是 `evaluateCoverage(conservative)` 和 `evaluateFileFloors(rows)`，即合并后的低值，而不是任一遍的原始读数。
- `mergeCoverage`（`:99-106`）与 `mergeRows`（`:108-125`）逐字段 `Math.min`；`mergeRows` 对只在一遍出现的模块也保留。**结论：不是"只打印 min of 2 runs"的装饰。**
- `test/coverage-gate.test.mjs:54-62` 用构造数据断言两遍合并取低值（cli 61/58 → 58；81/79 → 79）。它测的是 merge 函数，**没有**断言 `main` 确实调用了两次 `runSuite`；"跑两遍"的确认来自源码和墙钟时间（124s ≈ 2×62s）。

### 1.2 实跑结果

```text
$ time node scripts/coverage-gate.mjs
coverage-gate: ok (lines 92.92%, branches 80.59%, functions 87.9%; min of 2 runs, 42 modules, lowest branch coverage cli.mjs 57.82%)
exit 0, 124s
```

- 输出行与耗时均已记下；两遍 suite 的逐模块读数没有打印，只有合并后的最低分支模块。
- 小瑕疵：`:95-98` 的注释写 "the spread is printed for visibility"，但 `main()` 只打印合并总量、模块数和最低分支模块，**并不打印两遍的读数差（spread）**。这是注释与输出不一致，不影响取低值本身。
- 同一注释说 "the same suite can report cli.mjs at 57-62% branches"；本次实测 gate 读数 57.82、两次独立读数 62.11/62.60，上沿略超出注释写的 62%，区间描述偏窄。

---

## 2. (b) 两次独立覆盖率读数与 gate 对照

命令（两次均 `exit 0`，均 `tests 424 / pass 424 / fail 0`）：

```bash
node --test --experimental-test-coverage --test-concurrency=4   # 连跑两次
```

| 读数 | `cli.mjs` 行 | `cli.mjs` 分支 | `cli.mjs` 函数 | `all files` 行 / 分支 / 函数 | 耗时 |
|---|---|---|---|---|---|
| run1 | 97.09 | **62.11** | 92.92 | 92.82 / 81.19 / 87.90 | 62s |
| run2 | 97.09 | **62.60** | 92.92 | 92.88 / 81.29 / 87.90 | 62s |
| coverage-gate | 未打印 | **57.82**（lowest） | 未打印 | 92.92 / 80.59 / 87.9 | 124s（两遍合计） |

- 票据判据："gate cli 数字应等于或低于两次中的低值"。两次低值为 **62.11%**，gate 的 **57.82%** ≤ 62.11%，**满足**。
- 但注意这不是"min of 2"必然推出的结果：gate 取的是它**自己那两遍**的低值，两次独立跑是另外两遍。本例中 gate 的 cli 低了不少（-4.29pp），是保守方向；而 gate 的 `all files` 行数 92.92% 比两次独立跑的 92.82/92.88 都高，说明 gate 内部两遍的行数都 ≥92.92，跨调用时单次 gate 结果**不一定**低于任何两次独立读数。
- 与上轮（0.9.88）对照：上轮三次 cli 分支为 60.23/61.39/62.11，本轮为 57.82/62.11/62.60，抖动区间更大（约 4.8pp）。`cli.mjs` 行与函数两次独立读数为 97.09/92.92，完全一致；不稳定的是分支读数，与 V8 子进程覆盖率合并噪声一致。gate 的地板是 50% 分支，57.82 仍有 7.82pp 余量，不影响本轮通过。

---

## 3. (c) `test/agent-loop.test.mjs`

- 文件存在（`test/agent-loop.test.mjs`，62 行，2743 bytes）。
- 单跑：`node --test test/agent-loop.test.mjs` → exit 0；`tests 1 / pass 1 / fail 0`，用例耗时 1434ms、总耗时约 2s。
- 它通过真实 CLI（`bin/trellis.mjs ... --dir <tmp>`）走"技能的主动作循环"，断言内容：

| 步骤 | 断言 |
|---|---|
| 准备 | `initProject({ profile: 'generic' })`；用 `approveGate` 按角色批准 G0–G4（human:alice / architect:ann×2 / human:alice / coordinator:kim），不伪造状态 |
| status | `status.stage === 'executing'` |
| next | `next.kind === 'tasks'`；`next.tasks[0].id` 存在 |
| claim / evidence / finish | 依次执行 `task claim <id> --by executor:w1`、`evidence add --task <id> --kind test --uri manual --verdict pass --by executor:w1`、`task finish <id> --run true --disposition clear --by executor:w1`；CLI 任何一步非 0 都会让 `execFile` reject |
| task show | `shown.task.status === 'done'` |
| next again | `again.kind !== 'tasks'`（完成的 task 不再被提供） |
| SKILL.md 一致性 | 读取 `skills/trellis/SKILL.md`，循环断言包含 `task claim`、`evidence add`、`task finish`（`:55-58`） |

- 对票据问题的直接回答：**是**，它也检查 `SKILL.md` 提到这三个命令（对应 `SKILL.md:238` claim、`:248` evidence add、`:272` finish；另 `:265`、`:275` 也有命令示例）。它**没有**额外断言 `SKILL.md` 里 `status` / `next` 的字样，只断言了这三条。
- 该测试覆盖面的是文档主循环的"命令存在 + 端到端行为"，不涉及 `--observe`、gate 审批拒绝等负向路径（负向路径由其他测试覆盖）。

---

## 4. (d) `npm test`、health 与工作树

| 检查 | 结果 |
|---|---|
| `npm test` | exit 0，**约 67s**；`tests 424 / pass 424 / fail 0 / cancelled 0 / skipped 0` |
| `npm run health` | exit 0；`health: 38 modules, 0 cycle(s), 0 layering violation(s)`；`health: core imports node:fs in 11 file(s), store in 10 file(s), dead exports 0 (0 new)` |
| `git status --porcelain=v1` | 仅 `?? .scratch/quality-round-8/`（本轮 scratch 目录） |

- health 的 fs 11 / store 10 / dead 0 与本轮基线要求逐字一致；dead exports 为 0 且新增 0。
- 两次覆盖率运行同样报 `tests 424 / pass 424 / fail 0`，与 `npm test` 一致。
- 本轮没有改源码；`git diff v0.9.89..HEAD --stat` 只有 `.scratch/quality-round-7/report.md`（6 行），覆盖门与 agent-loop 测试都在 `v0.9.89` 标签内（提交 `e40e0fb`）。

---

## 5. 仍未消除 / 备注

1. **覆盖率读数噪声仍在**：同一代码、同一 Node 版本，`cli.mjs` 分支读数跨越 57.82–62.60；gate 的"取两次低值"只作用于一次 gate 调用内部，不能防止跨调用的单次读数偏高。本次 gate 的 cli 恰好在低侧，判据通过；若引用 CLI 精确分支数，应写成区间并保留一位小数以内的预期波动。
2. **spread 注释未兑现**：`coverage-gate.mjs:95-98` 说会打印两遍的差，实际只打印合并值；若要"可见"，需要在输出里加入两遍原始读数，目前无法从一次 gate 输出复算其内部两遍。
3. **两遍调用没有专门的测试锚点**：`test/coverage-gate.test.mjs` 只测 merge 纯函数；`main` 调用两次的事实靠源码审查与耗时（124s）确认。这不影响本次结论，但属于可观测性缺口。
4. 方法限制：research skill 要求起后台 agent，本会话委派深度为 0 无法起子 agent；已按第七轮同样方式在本地直接取证，临时产物均在 `/tmp`。

---

## 6. 结论

票据 01 的四组要求全部通过：(a) 覆盖门源码与实跑都证明会顺序跑两遍并逐模块取低值；(b) 两次独立运行的 `cli.mjs` 分支为 62.11% / 62.60%，gate 读数 57.82% 低于两者低值，但四次读数跨度达 4.78pp，门禁的"取两次低值"不是跨调用保证；(c) `test/agent-loop.test.mjs` 存在且单跑通过，走完 status→next→claim→evidence→finish→next 主循环并校验 SKILL.md 的三条命令；(d) `npm test` 424 通过、health fs 11 / store 10 / dead 0、工作树仅 `.scratch/quality-round-8/` 改动。
