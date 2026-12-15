# Trellis 质量评估（第十轮，复评）

评估日期：2026-12-15　基线：`v0.9.93`（commit `97f4586`）　方法：1 张验证票 + 合成，只读。
对照：2.55 → 2.65 → 3.4 → 3.7 → 3.8 → 3.9 → 4.0 → 4.1 → 4.1。

## 一、结论

**4.2 / 5（第九轮 4.1，+0.1）。** I/O 收口属实：`node:fs` 导入者 11→1（仅 util），store 10→7；lock/backup/compact/init 语义测试全过。但新抽出一条由我引入的**恒真断言**。

| 维度 | 权重 | 第八轮 | 第九轮 | 第十轮 |
|---|---|---|---|---|
| 代码健康 | 0.15 | 3.5 | 3.5 | **4.0** |
| 测试有效性 | 0.20 | 4.7 | 4.8 | 4.8 |
| 契约一致性 | 0.20 | 3.8 | 3.8 | 3.8 |
| 性能与规模 | 0.20 | 4 | 4 | 4 |
| Agent 可用性 | 0.25 | 4.15 | 4.2 | 4.2 |
| **加权总分** | | **4.1** | **4.1** | **4.2** |

（0.60 + 0.96 + 0.76 + 0.80 + 1.05 = 4.17）

## 二、本轮证据

| 项 | 结果 |
|---|---|
| `node:fs` 导入者 | **1**（仅 `src/core/util.mjs`，git grep 证实） |
| `store` 导入者 | **7**（adr/backup/docs/doctor/gates/milestones/project） |
| health 基线 | 与读数逐项一致 |
| 语义回归测试 | lease 3/3、audit 3/3、backup 2/2、compact 5/5、init 5/5、core-branches 5/5、concurrency 4/4、lease-reap 5/5 |
| npm test | **430/430** |
| coverage-gate | ok：91.76 / 82.74 / 86.85，42 模块，最低分支 `src/core/lock.mjs` 61.54% |
| 文档 | AGENTS.md 与代码一致；CHANGELOG 0.9.92/0.9.93 数字与实现一致 |

## 三、新发现（我引入的）

`test/core-branches.test.mjs:84`：

```js
assert.equal(ok.restored ?? ok.entries ?? true, ok.restored ?? ok.entries ?? true);
```

两边完全相同，**恒真**——`restore --force` 的成功路径实际上没有被断言。下一轮必须改成真实断言（例如 `ok.root === dir`）。

另外，**没有 stale/重入锁的专门测试**；health 默认只打印计数，清单需要 `--json`。

## 三之二、第十轮整改（0.9.94）

- 修掉恒真断言：`restore --force` 现在断言 `root`、`restoredFrom`、`project`，不再是 `x === x`。
- 新增 `test/lock.test.mjs`：同调用栈重入、两个调用者串行化、死进程 stale 锁回收（旧 mtime + 死 pid）。
- 432 测试；coverage-gate ok（92.01/82.97/86.85，42 模块，最低分支 `src/a2a/server.mjs` 66.67%）。

## 三之三、定向验证（0.9.94 → 0.9.95）

- `restore --force` 断言（root/restoredFrom/project）：把 restore 返回的 project 改成 'WRONG' → **红**。
- `test/lock.test.mjs` 实为 **2 个 test() 块**（我此前说「3 条」不准确）。
- stale 回收突变（注释 removeFile+continue）→ 60 秒超时后 **红**；串行化突变（withLock 直接 fn()）→ 顺序错误 **红**。
- 重入突变（删 ALS 快路径）→ **死锁挂起**；已给测试加 3 秒 `bounded()`，复验为 3 秒内 **红**。
- 原仓库 432/432；coverage-gate 92.14/83.28/86.85，42 模块。记录在 `.scratch/quality-summary.md` 与 `research/02-targeted.md`。

## 四、仍未消除

- 真实 Agent 行为率、跨项目泛化、长期维护成本（第十次重申）。
- 上述恒真断言；lock 的 stale/重入无专门测试。
- `store` 7 个导入者仍需要 state；`src/core/lock.mjs` 分支 61.54% 是最低。
- 覆盖读数仍有 ~1pp 波动。
- `src/a2a/server.mjs` 函数覆盖 7.84%（豁免）。

## 五、十轮轨迹

```text
2.55 → 2.65 → 3.4 → 3.7 → 3.8 → 3.9 → 4.0 → 4.1 → 4.1 → 4.2
```
