# Map: Trellis 质量评估（第九轮，复评）

## Destination

复核 0.9.90–0.91 的覆盖率测量变更（进程内、子进程不产生覆盖率、按路径统计模块）与两条文档行为测试，更新第八轮评分 4.1。

## Notes

- 基准：tag `v0.9.91`，430 测试；health fs 11 / store 10 / dead 0。
- 第八轮 4.1（代码健康 3.5、测试 4.7、契约 3.8、性能 4、Agent 4.15）。
- 判据：覆盖读数是否稳定可复算；模块数是否为 42；行为测试是否真的成对断言文档与代码。
- 只读。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [复核进程内覆盖率与行为测试](issues/01-verify.md): 门稳定在 ~1pp、42 模块；10 个测试文件用 runCli；docs-behavior 4 条 + agent-loop 1 条；修正「六个套件」「5 条在 docs-behavior」两处笔误。

## Not yet specified

- 真实 Agent 行为率、跨项目泛化仍未测。

## Out of scope

- 本轮不改代码。
- [第九轮评分](issues/02-rescore.md): 4.1/5，持平。
