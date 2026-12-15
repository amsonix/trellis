# Trellis 质量评估（第九轮，复评）

评估日期：2026-12-15　基线：`v0.9.91`（commit `c89eb30`）　方法：1 张验证票 + 合成，只读。
对照：2.55 → 2.65 → 3.4 → 3.7 → 3.8 → 3.9 → 4.0 → 4.1。

## 一、结论

**4.1 / 5（第八轮 4.1，持平）。** 读数稳定性、模块计数、行为测试三处修补都落地了，但分数不动：剩下的扣分点是结构债与真实 Agent 未测，不是这些修补能覆盖的。

| 维度 | 权重 | 第七轮 | 第八轮 | 第九轮 |
|---|---|---|---|---|
| 代码健康 | 0.15 | 3.5 | 3.5 | 3.5 |
| 测试有效性 | 0.20 | 4.6 | 4.7 | **4.8** |
| 契约一致性 | 0.20 | 3.8 | 3.8 | 3.8 |
| 性能与规模 | 0.20 | 4 | 4 | 4 |
| Agent 可用性 | 0.25 | 4.1 | 4.15 | **4.2** |
| **加权总分** | | **4.0** | **4.1** | **4.1** |

（0.525 + 0.96 + 0.76 + 0.80 + 1.05 = 4.095）

## 二、本轮证据

| 项 | 第八轮 | 第九轮 |
|---|---|---|
| 覆盖读数波动 | 4.8pp | **~1pp**（all-files Δ0.07/0.19；cli 分支 Δ1.34） |
| 模块数 | 41 | **42**（a2a 与 mcp 的 server 分开） |
| 进程内 CLI 测试 | 0 | **9 个消费套件**（10 个文件 import runCli） |
| 行为测试 | 4 | **5**（docs-behavior 4 + agent-loop 1） |
| 测试 | 424 | **430** |
| health | fs 11 / store 10 / dead 0 | 同 |

- 覆盖门连跑两次：all-files 91.89/82.98/86.81 与 91.82/82.79/86.81；42 modules；最低分支 `src/a2a/server.mjs` 66.67%（cli 不再是最低，门的单行输出也不列 cli）。
- 子进程覆盖率抑制已验证：`NODE_TEST_CONTEXT` 存在时删 `NODE_V8_COVERAGE`。
- `npm test` 430/430；health 通过。

## 三、两处笔误（我的）

1. CHANGELOG 写「六个套件」改为进程内——实际 **10 个文件 / 9 个消费套件**。
2. 我上一条说「docs-behavior 有 5 条行为测试」——实际它 **4 条**，第 5 条在 `agent-loop.test.mjs`。

## 三之二、第九轮整改（0.9.92）

- 结构债下降：`node:fs` 导入者 11 → **6**，`store` 导入者 10 → **7**。
- `STATE_DIR`/`AUDIT_FILE` 移到 `constants.mjs`；lease、evidence、compact 不再 import store。
- records、reports、evidence、lease、doctor 改走 util（`appendDurable`/`readText`/`writeText`/`ensureDir`/`statIfExists`/`isWritable`/`listDirStrict`）。
- AGENTS.md 那句「只有 store/evidence/lease 碰 .trellis」改成真实的六个 `node:fs` 导入者，并指向 `npm run health`。
- 430 测试；cov gate ok（42 模块，91.79/82.94/86.85）。
- 0.9.93：再降到 `node:fs` 导入者 **1**（只剩 util）；lock/backup/compact/project/store 走 util helper（openExclusive、touch、removeFile、removeTree、copyTree、writeTextExclusive、appendText、statIfExists）。AGENTS.md 改为「util 是唯一 fs 边界」。cov gate ok（42 模块，91.89/83.13/86.85，最低分支 src/core/lock.mjs 61.54%）。

## 四、仍未消除

- 真实 Agent 行为率、跨项目泛化、长期维护成本（第九次重申）。
- 覆盖读数仍有 ~1pp（cli 分支 1.34pp）波动，且门口输出不显示 cli 数字，只能靠复刻调用取得。
- 结构：`node:fs` 11、`store` 10；AGENTS.md 的「只有 store/evidence/lease 碰 .trellis」仍不成立。
- `src/a2a/server.mjs` 函数覆盖 7.84%（豁免，但可见）。
- 文档行为测试 4+1 条，其余仍是字面断言。

## 五、九轮轨迹

```text
2.55 → 2.65 → 3.4 → 3.7 → 3.8 → 3.9 → 4.0 → 4.1 → 4.1
```

分数第一次停住。要再动，只能动此前一直没动的东西：结构债（11/10 的 fs/store 导入者）与真实 Agent 测量。
