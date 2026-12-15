# 01 — 复核覆盖门与 agent-loop

Type: research
Status: resolved

## Question

复核 0.9.89：(a) 读 `scripts/coverage-gate.mjs`，确认它真的跑两遍并逐模块取低值（mergeCoverage/mergeRows 被用到 main 里），而不是只打印 "min of 2 runs"；跑一次 `node scripts/coverage-gate.mjs` 记下输出数字。(b) 验证覆盖读数的不稳定性：同一版本连续跑两次 `node --test --experimental-test-coverage`，报告 cli.mjs 分支两次各是多少（预期不同）；用 0.9.89 的闸门时是否接受的是低值。(c) `test/agent-loop.test.mjs` 是否存在、单跑通过、断言什么（status/next/claim/evidence/finish/next 与 SKILL.md 命令）；(d) `npm test` 是否 424 通过、health 是否 fs 11/store 10/dead 0、仓库是否只含 .scratch 改动。

最后 10 行内回报数字与文件路径。

## Answer

**覆盖门确实运行两遍并取低值；agent-loop 测试存在并通过；424 测试无回归。不过，“取低值”只发生在单次覆盖门调用内部。**

- 覆盖门：`main` 依次 await 两次 `runSuite()`；`mergeCoverage`、`mergeRows` 的结果确实进入失败判定；实测 exit 0，耗时 124 秒，输出 `min of 2 runs`，cli 分支为 **57.82%**。
- 噪音没有消除：两次独立运行中，cli 覆盖分别为 62.11% 和 62.60%；覆盖门为 57.82%。四次读数跨 **4.78pp**。覆盖门的 all-files 行（92.92%）甚至高于两次独立运行（92.82%、92.88%），这说明它只是把同一次覆盖门内的两遍结果取低值，并不等同于跨次运行稳定。
- 注释（:95-98）说会打印 spread，但实际没有打印。
- `test/agent-loop.test.mjs` 实测通过（1.4s）：执行 init、批准 G0–G4，确认 status=executing、next=tasks，再 claim、evidence add、finish，最后确认 task show=done，且 next 不再提供该任务；它还断言 SKILL.md 含 task claim、evidence add、task finish 三条命令。
- `npm test` 424/424；health 为 fs 11、store 10、dead 0；仓库只改了 .scratch。

证据见 [`../research/01-verify-gate-agentloop.md`](../research/01-verify-gate-agentloop.md)。
