# Trellis 质量评估（第六轮，复评）

评估日期：2026-12-15　基线：`v0.9.83`（commit `2343bc9`）　方法：2 张验证票 + 合成，只读。
对照：2.55 → 2.65 → 3.4 → 3.7 → 3.8。

## 一、结论

**3.9 / 5（第五轮 3.8，+0.1）。** 5 条严格口径 hint 全部修好；三份文档不再教 `task ask` 阻塞；无回退。

| 维度 | 权重 | 第四轮 | 第五轮 | 第六轮 |
|---|---|---|---|---|
| 代码健康 | 0.15 | 3 | 3 | 3 |
| 测试有效性 | 0.20 | 4.5 | 4.5 | 4.5 |
| 契约一致性 | 0.20 | 3.5 | 3.5 | **3.8** |
| 性能与规模 | 0.20 | 4 | 4 | 4 |
| Agent 可用性 | 0.25 | 3.5 | 3.8 | **4.0** |
| **加权总分** | | **3.7** | **3.8** | **3.9** |

## 二、本轮证据

| 项 | 第五轮 | 第六轮 |
|---|---|---|
| hint 严格口径（触发态能消除错误） | 5 错误 | **0 错误**（5/5 修好，另 5 条抽查无回归） |
| `--depends-on -` | 无效（新增 `-` 依赖） | **清空依赖** |
| AGENTS/README/README.zh | 教 `task ask` 阻塞 | **已改口**，docs 测试覆盖三份 |
| 测试 | 393 | **395** |
| 覆盖门 | 91.85% / 78.43% | 91.89% / 79.43% |
| health | 0 环 0 分层 33 死导出 | 同（无回退） |

- 实测（触发态）：`task edit T-001 --depends-on -` → dependsOn=[] → claim 成功；legacy/bogus 行改 Status + check → report/claim 成功；finish 失败 → retract 失败证据 → finish 成功；无证据或 fail+pass → 按提示操作后 done。
- 钉住抽查：LOCK_UNREADABLE、TASK_PARENT_SELF 仍 RED（`test/blocking-checks.test.mjs:674`、`:567`）。

## 三、本轮发现的一处口径错误（我的）

票据 02 让我抽查 `TASK_BLOCKED_BY_DEPENDENCY` 是否 "钉住"——**它不是阻塞检查码**：只在 `project.mjs:1157` 抛 `RefusedError`，没有 `makeCheck` 站点；`negative-controls --code --run` 输出 `blocking codes: 0`。所以样本是 2 RED + 1 N/A。**我在写验证票时把拒绝码当成了检查码。**

## 三之二、第七轮整改（0.9.84）

- 新增 `test/hint-trigger-states.test.mjs`：5 条严格方向 hint 各有一个**触发状态测试**——构造错误，照 hint 动作做，断言错误被清除（加 pass、撤失败证据、清依赖、改板子行）。
- 33 个死导出全部收回 `export`（内部仍用）；health 棘轮到 **0** 死导出。
- 399 测试。

## 三之三、第八轮整改（0.9.85）

- **结构债**：`gates`、`adr`、`docs`、`board` 改用 `util` 的 `listDirStrict`/`ensureDir`/`writeText`，不再 import `node:fs`；`exportA2A` 改由调用方传入 state。health 记录 `node:fs` **15→11**、`store` **11→10**。
- **文档测试行为化**：`test/docs-behavior.test.mjs` 跑真实行为（ask 不改状态、`next` 上限）并断言文档写了同一件事。
- **CLI 覆盖**：`test/cli-usage.test.mjs` 跑 30 条用法错误；`test/cli-human.test.mjs` 覆盖人类 `next` 输出（含记录）。cli 分支 52.3%→51–56%（并发下波动），最低分支模块换成 `text.mjs`。
- 403 测试。

## 三之四、第九轮整改（0.9.86）

- **cli.mjs 分支 52.3% → 60.9%**（行 97.1%）；覆盖门里的 `cli.mjs` 分支地板 38 → 50。
- 新测试：人类输出（brief/next/report/task show）、guard commit 的 BLOCK/WOULD-BLOCK、claim 工作包、`--from -` 从 stdin、`--` 终止符、校验错误路径。
- 修一个真 bug：`task claim --dry-run` 在 help 里写着、代码里也有 `would claim` 分支，但被旗标校验拒绝 → 现在是可达的。
- 412 测试。

## 三之五、第十轮整改（0.9.87）

- 修一个真 bug：`trellis a2a serve` 永远报 `a2a supports: serve`——`a2a` 不在"可带子命令"清单里，子命令从未被解析。
- 分支覆盖：`text.mjs` 55.8→71.2%、`backup.mjs` 66.7→91.7%、`docs.mjs` 56.3→66.7%、`adr.mjs` 68.8→77.1%；`cli.mjs` 约 59–61%。
- `a2a serve` 测试曾不稳定（在 `agent card:` 出现时就结束，最后一行还没到），改为等最后一行；全套连跑两次 418/418。
- 418 测试。
- 0.9.88：CLI 分支 61.7→62.6%；补 brief 阻塞检查、claim 记录与报告、task show 父子、`--ready` 过滤、`guard commit --staged` 无 git 报错；422 测试。

## 四、仍未消除

- 文档测试仍是**字面断言**（"不含 blocks the task"），不是行为断言；hint 严格方向也没有自动化测试（靠人工构造触发状态验证）。
- 结构债：`node:fs` 15、`store` 11、死导出 33；`cli.mjs` 分支 ~49%。
- 真实 Agent 行为率、跨项目泛化、长期维护成本（第六次重申）。

## 五、六轮轨迹

```text
2.55 → 2.65 → 3.4 → 3.7 → 3.8 → 3.9
每一轮修复都曾被弱判据掩盖，下一轮按原判据复核才暴露。
```

本轮的弱判据残留：**文档测试是"不含某短语"，不是"与代码一致"**；**hint 严格方向靠人工，不靠测试**。
