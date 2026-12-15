# Map: Trellis 质量评估（第七轮，复评）

## Destination

复核 0.9.85–0.9.88 的结构与覆盖率工作（fs/store 边界、死导出、CLI 分支覆盖、a2a serve 修复、`task claim --dry-run`、docs 行为测试），更新第六轮评分 3.9。

## Notes

- 基准：tag `v0.9.88`，422 测试，行覆盖 92.9%，分支 80.8%，health fs 11 / store 10 / dead 0。
- 第六轮 3.9（测试 4.5、契约 3.8、性能 4、Agent 4.0、健康 3）。
- 判据：覆盖用真实读数（并发下允许 ±2pp）；边界看是否真的把 I/O 移出领域模块；修 bug 要能复现原 bug 再验证修复。
- 只读。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [复核覆盖率与结构](issues/01-coverage-structure.md): fs 11/store 10/dead 0；I/O 真移出领域模块；cli 分支 61.4–62.1（我的 62.6% 未复现，基线 ~52% 也引错）；覆盖读数有噪声。
- [复核行为修复与回归](issues/02-behavior-fixes.md): a2a serve、claim --dry-run、--depends-on -、docs 行为测试四项全 PASS；钉住抽查 3/3 RED；422 测试通过。

## Not yet specified

- 真实 Agent 行为率、跨项目泛化仍未测；文档测试仍以字面/少量行为断言混合。

## Out of scope

- 本轮不改代码。
- [第七轮评分](issues/03-rescore.md): 4.0/5（+0.1）；代码健康 3.5、测试 4.6、契约 3.8、性能 4、Agent 4.1。
