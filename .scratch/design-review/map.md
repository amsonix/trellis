# Map: Trellis 功能设计评估（含网络调研）

## Destination

一份多维度功能设计评估：把 Trellis 的流程模型放到业界先例里对照（agent 任务跟踪/规范驱动开发工具、评审与证据机制、阶段门治理），给出**功能设计层面**的优化与改进建议。与前十轮不同：那十轮评的是实现质量；这一轮只评功能设计。

## Notes

- 基线：v0.9.95。Trellis 定位：agent-facing protocol，固定 `.trellis/`，阶段 → gate → 产物 → 任务 → 证据 → 记录，CLI + MCP + skill，零依赖。
- 方法：先做网络调研（三张 research 票），再做设计评估与建议（综合票）。
- 判据：建议必须能指出"现在哪个具体设计造成问题"和"改后哪个可观察量会变"；引用要带 URL。
- 只读仓库，不改代码。
- 2026-12-16 复评（v0.12.1）：[设计复评地图](../design-review-2/map.md)。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

## Not yet specified

- 是否有值得借鉴的具体协议/工具，取决于调研结果。

## Out of scope

- 实现质量（覆盖率、测试、fs 导入者）——已在前十轮评估。
- 本轮不改代码。

- [治理、证据与阶段门的先例](issues/02-governance-evidence.md): Stage-Gate 要稀疏而非严格；审批疲劳有实证；证据要分自述/独立验证（SLSA）；`--by` 自述是最大治理缺口；waiver 应对象化、可过期。

- [规模、并发与采用成本](issues/03-scale-concurrency-adoption.md): 单写者只保护根（mote 4 个 worktree 板分叉、T-1472 冲突）；G3 重批 247 次后 stale、G4 被 waive；板 4.58MB 全表读 5/9 次；行业热冷分离 + 唯一 ID；建议 canonical root、稀疏门、板 compaction。

- [同类工具与规范全景](issues/01-tool-landscape.md): 没有一家做齐 stage+审批+digest+证据+lease；缺 change 级循环、风险分级的门、lease liveness、integration 对象、AGENTS.md 入口；建议补 change 循环、按风险降级、Acceptance 条目化。

- [功能设计综合评估](issues/04-design-evaluation.md): 3.4/5；强在概念/治理/证据，弱在 change 粒度、信任身份、规模/worktree 并发；P0=canonical root+唯一 ID、change 循环、验收条目+验证等级、审批身份+waiver 对象化。
