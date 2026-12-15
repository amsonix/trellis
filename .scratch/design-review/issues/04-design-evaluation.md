# 04 — 功能设计多维度评估与改进建议

Type: grilling
Status: resolved
Blocked by: 01, 02, 03

## Question

依据 01–03 的调研与现有 SPEC/README/CLAUDE 实际行为，做一次**功能设计**（不是实现质量）的多维度评估：概念模型、生命周期与 gate、角色与信任、证据与可验证性、规模与并发、agent 人机工学、互操作与扩展性、采用成本。给每个维度：现状判断、业界对照、具体改进建议（优先级 + 可观察的验证方式）。

## Answer

**功能设计评分 3.4 / 5**（10 维：定位 4.5、概念模型 4.5、生命周期与门 3.5、变更粒度 2.5、角色与信任 2.5、证据与可验收性 4.0、规模与上下文 3.0、并发与多 agent 3.0、互操作 3.5、采用成本 3.0）。

核心判断：概念模型、治理规则、证据与审计是同类里最完整的；但设计假设了理想用户——会自觉填 `--by`、只用同一个根、任务板永远小。

**4 个 P0 建议**：
1. canonical board root + 全局唯一任务 ID（mote 4 个 worktree 板分叉、T-1472 冲突、T-1491 状态不一致）。
2. change 级循环（G3 已被重批 247 次后仍 stale、528 个新任务在 stale G3 下积压；OpenSpec/Kiro/BMAD 的 change/story 粒度）。
3. 验收条目化 + evidence 验证等级（Acceptance 自由文本、pass 自填；SLSA 的 L1/L2/L3 分级）。
4. 审批身份 + waiver 对象化（`--by` 自述；waiver 永久无范围；审批疲劳的厂商数据与 RFC 2026 variance）。

**P1**：门频率按不可逆决策（G3 仅计划形状、G4 写域重叠交运行时 lease、风险分级/快速通道、G5 明确）；板级 compact（4.58MB 全表读 5/9 次、49.2% 字节是未识别"出处"列、task list 200 卡 210KB；先统一 digest 语义再压缩）；lease liveness + integration 协调；record 强制关联任务（320 条仅 13 条 fromTask）；AGENTS.md 指针、skill hash、MCP 工具预算；solo profile 与文档漂移修正。

完整报告：[`../report.md`](../report.md)。调研：[01-tool-landscape](../research/01-tool-landscape.md)、[02-governance-evidence](../research/02-governance-evidence.md)、[03-scale-concurrency-adoption](../research/03-scale-concurrency-adoption.md)、[00-local-inventory](../research/00-local-inventory.md)。
