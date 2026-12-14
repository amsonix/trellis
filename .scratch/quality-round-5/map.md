# Map: Trellis 质量评估（第五轮，复评）

## Destination

复核 0.9.82 的 hint 修补与文档，更新第四轮评分 3.7。

## Notes

- 基准：tag `v0.9.82`，393 测试，行覆盖 91.9%，health 0 环 / 0 分层违规 / 33 死导出。
- 判据：hint = 每条命令能否原样执行（exit 2 即不可执行）；钉住 = 突变后套件红；文档 = 语义层。
- 第四轮 3.7（测试 4.5、契约 3.5、性能 4、Agent 3.5、健康 3）。
- 上轮改动：10 条 hint 补参数、ADR_STATUS_MISSING 修复、hint 行为测试、CHANGELOG 两处更正、docs 语义断言。
- 只读。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [抽样复核钉住与回归](issues/02-pinning-regression.md): 5/5 抽查仍 RED，58 码一致，393 测试/覆盖门/health 通过；发现一处过期注释（LOCK_UNREADABLE 已无控制）。
- [复核 hint 可执行率与文档](issues/01-hints.md): exit-code 口径 84/84；严格口径 5 条方向错；AGENTS/README/README.zh 仍说 ask 阻塞任务。

## Not yet specified

- 结构债（fs 15 / store 11 / dead 33）未降；真实 Agent 行为率未测。

## Out of scope

- 本轮不改代码，只评分。
- [第五轮评分](issues/03-rescore.md): 3.8/5（+0.1）。
