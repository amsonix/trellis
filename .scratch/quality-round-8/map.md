# Map: Trellis 质量评估（第八轮，复评）

## Destination

复核 0.9.89 的两项变更（覆盖门取两次低值、agent-loop 行为测试），更新第七轮评分 4.0。

## Notes

- 基准：tag `v0.9.89`，424 测试；health fs 11 / store 10 / dead 0。
- 第七轮 4.0（代码健康 3.5、测试 4.6、契约 3.8、性能 4、Agent 4.1）。
- 判据：覆盖读数是否真的可复算；行为测试是否真的跑主循环。
- 只读。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [复核覆盖门与 agent-loop](issues/01-verify-gate-agentloop.md): 覆盖门真取低值（57.82），但 4 次读数跨 4.78pp——噪声未被消除；agent-loop 测试存在且通过。

## Not yet specified

- 真实 Agent 行为率、跨项目泛化仍未测。

## Out of scope

- 本轮不改代码。
- [第八轮评分](issues/02-rescore.md): 4.1/5（+0.1）。
