# Map: Trellis 功能设计复评（v0.12.1）

## Destination

基于 0.9.96–0.12.1 已落地的改动，重新评估 Trellis 的功能设计：逐项核对旧评估 P0–P2 的闭合情况，判断新机制是否引入新的设计缺口，给出 10 维设计评分和下一轮 P0–P2 建议。只读评估，不改代码。

## Notes

- 旧评估：[`report.md`](../design-review/report.md)（基线 v0.9.95，设计分 3.4/5）；实现映射：[`implementation.md`](../design-review/implementation.md)。
- 本次基线：v0.12.1，commit `a3bf3bc`；480 个 `node:test` 测试通过。
- 沿用上轮外部先例调研，不新增网络调研；本轮新增本地源码/测试复核与 mote 只读抽查。
- 只评功能设计，不评实现质量（测试、覆盖率、fs 导入者）。
- 判据：每条判断能指向具体对象/命令/状态，或本地可复现的只读事实。

## Decisions so far

- [P0–P2 归因复核](issues/01-closure-audit.md): 旧 P0/P1 各有 1 项部分闭合（全局唯一 ID 仍是 opt-in、规模触发仍是工具而非机制）；P2 全部落地；其余 P0/P1 闭合。
- [新机制风险复核](issues/02-new-mechanism-review.md): 签名、hash ID、默认到期、归档索引都在正确方向，但签名是能力而非策略、hash ID 默认仍冲突、非 canonical 读路径仍会读到第二块板；mote 尚未使用任何新结构。
- [功能设计复评](issues/03-design-rescore.md): 3.8/5（+0.4）；结构性缺口已闭合，剩余问题从“缺对象”转为“信任策略、真实采用验证、规模强制”。

## Not yet specified

- 用 mote 做一次真实试点后的量化结果（gate 重批、stale 时长、waiver 比例、板大小、读耗时）。
- 哪些 gate / evidence 必须要求签名，哪些允许 asserted。
- 是否把 hash ID 设为新项目默认，以及旧板迁移策略。
- solo 模式是否需要无人值守路径，还是明确保持 human-in-loop。

## Out of scope

- 实现质量（测试、覆盖率、fs 导入者、代码风格）。
- 本轮修改代码。
- 需要外部服务/运行时依赖的方案（数据库、服务端、托管审批）。
