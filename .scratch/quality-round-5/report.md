# Trellis 质量评估（第五轮，复评）

评估日期：2026-12-15　基线：`v0.9.82`（commit `93c885c` 之后的 0.9.82）　方法：2 张验证票 + 合成，只读。
对照：2.55 → 2.65 → 3.4 → 3.7。

## 一、结论

**3.8 / 5（第四轮 3.7，+0.1）。** hint 按 exit-code 口径 84/84 可执行；无回退；但严格口径下仍有 5 条 hint 方向错，且 AGENTS/README/README.zh 仍教 `task ask` 会阻塞任务。

| 维度 | 权重 | 第三轮 | 第四轮 | 第五轮 |
|---|---|---|---|---|
| 代码健康 | 0.15 | 3 | 3 | 3 |
| 测试有效性 | 0.20 | 4 | 4.5 | 4.5 |
| 契约一致性 | 0.20 | 3.5 | 3.5 | 3.5 |
| 性能与规模 | 0.20 | 4 | 4 | 4 |
| Agent 可用性 | 0.25 | 2.5 | 3.5 | **3.8** |
| **加权总分** | | **3.4** | **3.7** | **3.8** |

## 二、本轮证据

| 项 | 第四轮 | 第五轮 |
|---|---|---|
| hint 可执行（exit-code 口径） | 73/84 | **84/84** |
| hint 方向错（严格口径） | 1 | **5** |
| 抽查钉住 | 5/5 RED | 5/5 RED（无回退） |
| 测试 | 391 | **393** |
| 覆盖门 | 91.6% / 78.5% | 91.85% / 78.43% |
| health | 0 环 0 分层 33 死导出 | 同 |

- 84 条 hint 的 85 条命令，无一 exit 2；第四轮那 10 条补参全部通过；`ADR_STATUS_MISSING` 按触发态重判通过。
- 严格口径（按票据"错误=触发状态下方向错"重判）仍有 5 条不消除触发错误：`TASK_BLOCKED_BY_DEPENDENCY`、`TASK_STATE_LEGACY`、`TASK_STATUS_INVALID`、`TASK_FINISH_FAILED`、`EVIDENCE_REQUIRED`。
- 新行为测试的负控有效：删掉 `EVIDENCE_REQUIRED` 的 `--by` → 测试变红（9 中 1 败）。
- 无回退：LOCK_UNREADABLE、TASK_PARENT_SELF、TASK_NOT_DONE、TASK_ACCEPTANCE_EMPTY、SECTION_EMPTY 仍 RED；`negative-controls` 58/58 命名。

## 三、新发现（本轮）

1. **文档仍与代码矛盾**：`AGENTS.md:55`（"task ask, which blocks the task"）、`README.md:401-403`（"task ask blocks the task… returns to the status it had before"）、`README.zh.md:313-314` 同上；`README.zh.md:270` 仍写 `<Q-NNN>`。docs-consistency 的语义断言只覆盖 SPEC 与 README 的固定短语，查不到这三处。
2. **hint 行为测试只查 exit 2**：5 条 exit 3 的方向错误全绿。判据被弱化为"能跑不报 USAGE"，不是"能修"。
3. **过期注释**：`test/blocking-checks.test.mjs:398` 仍称 `LOCK_UNREADABLE` 无控制，`:675` 已有控制。

## 三之二、第六轮整改（0.9.83）

- `--depends-on -` 现在**清空依赖**（原来会加一个名为 `-` 的依赖）——修的是 hint 指向的命令本身。
- 5 条方向错的 hint 改为指向能清除触发的动作：legacy/bogus 状态让改板子行、`TASK_FINISH_FAILED` 让先撤失败证据、`TASK_BLOCKED_BY_DEPENDENCY` 可现在真的清除。
- `AGENTS.md`、`README.md`、`README.zh.md` 不再说 `task ask` 阻塞任务；`README.zh.md` 的 `<Q-NNN>` 改为 `<R-NNN>`；docs 测试扩到这三个文件加中文。
- 删掉那条"LOCK_UNREADABLE 无控制"的过期注释；补一条 `--depends-on -` 的测试。
- 395 测试。

## 四、仍未消除

- 严格口径 5 条 hint 方向错。
- AGENTS/README/README.zh 的 `task ask` 描述与 `README.zh` 的 `<Q-NNN>`。
- docs 测试不覆盖中文 README 与 AGENTS.md。
- 结构债：`node:fs` 15、`store` 11、死导出 33；`cli.mjs` 分支 ~49%。
- 真实 Agent 行为率、跨项目泛化、长期维护成本（第五次重申）。

## 五、五轮轨迹

```text
2.55 → 2.65 → 3.4 → 3.7 → 3.8
每一轮的"修复"都带着一个被弱化的判据；下一轮按原判据复核时才暴露。
```

本轮暴露的是：**exit-code 可执行 ≠ 能修错**；**英文 SPEC/README 修了 ≠ 中文 README 和 AGENTS.md 修了**。
