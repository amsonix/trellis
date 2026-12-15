# Map: Trellis 质量评估（第六轮，复评）

## Destination

复核 0.9.83 的六项修补（`--depends-on -`、5 条 hint、AGENTS/README 文档、测试注释），更新第五轮评分 3.8。

## Notes

- 基准：tag `v0.9.83`，395 测试，行覆盖 91.9%，health 0 环 / 0 分层违规 / 33 死导出。
- 判据：hint = 严格口径（触发状态下能否消除错误）；文档 = 语义层覆盖 AGENTS/README/README.zh；钉住 = 突变后套件红。
- 第五轮 3.8（测试 4.5、契约 3.5、性能 4、Agent 3.8、健康 3）。
- 上轮改动：`--depends-on -` 清空依赖；5 条 hint 改向；三份文档改口；docs 测试扩到中文与 AGENTS。
- 只读。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [回归与钉住抽查](issues/02-regression.md): 无回退；2 RED + 1 N/A（TASK_BLOCKED_BY_DEPENDENCY 不是检查码，票据口径错）；395 测试、覆盖门与 health 通过。
- [复核 hint 严格口径与文档](issues/01-hints-docs.md): 5/5 严格口径通过；`--depends-on -` 真清空；三份文档改口；395 测试。

## Not yet specified

- 结构债（fs 15 / store 11 / dead 33）未降；真实 Agent 行为率未测。

## Out of scope

- 本轮不改代码，只评分与验证。
- [第六轮评分](issues/03-rescore.md): 3.9/5（+0.1）。
