# Map: Trellis 质量评估（第四轮，复评）

## Destination

复核 0.9.81 的三项修补（hint 可执行性、D 的 10 个未钉住码、task answer/usage），用同一张扣分表更新评分。

## Notes

- 基准：tag `v0.9.81`，391 测试，行覆盖 91.6%，health 0 环 / 0 分层违规 / 33 死导出。
- 判据：hint = 能否原样执行；钉住 = fail→warn 后套件变红；文档 = 语义层。
- 第三轮分数 3.4（测试 4、契约 3.5、性能 4、Agent 2.5、健康 3）。
- 只读，不改仓库。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [全量突变复核](issues/02-pinning.md): 58/58 钉住（第三轮 48/58），无回退。
- [hint/文档/输出复核](issues/01-hints-docs.md): hint 可执行 73/84（86.9%）；文档 2/4 已修；CHANGELOG“all 84 runnable”过度声明。

## Not yet specified

- 真实 Agent 行为率、跨项目泛化、长期维护成本仍未测。

## Out of scope

- 本轮不改代码，只评分。
- [第四轮评分](issues/03-rescore.md): 3.7/5（+0.3）；钉住 58/58、hint 73/84、文档残留 2。
