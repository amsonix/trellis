# 01 — 同类 agent 工作流工具与规范的现状调研

Type: research
Status: resolved

## Question

2025–2026 年，业界有哪些**面向 agent 的项目流程/任务管理工具与规范**？至少覆盖：

- 规范驱动开发：GitHub Spec Kit、OpenSpec、AWS Kiro 的 specs、BMAD-METHOD
- agent 任务跟踪：Beads（Steve Yegge）、claude-task-master、Backlog.md、Vibe Kanban、Linear/GitHub Issues 的 agent 接口
- agent 协议与接入：MCP、A2A、AGENTS.md、Anthropic Agent Skills

对每类回答：它管什么（阶段/任务/验收/证据/审批/任务认领）？状态存哪里？多 agent 如何避免冲突？最受好评与最受批评的点？用了/没用 Trellis 的哪些概念？给 Trellis 的启示最多 3 条，附 URL。

## Answer

调研完成（289 行，56 个来源；覆盖 SDD / agent 任务跟踪 / agent 协议三类）。核心：

1. **三类里没有任何一家把 Trellis 的组合做齐**：stage + 角色审批 + artifact digest/staleness + 独立证据账本 + write lease。最接近的强先例：OpenSpec（change/archive）、BMAD（ticket tree、签核、worktree+integration lock）、Beads（TTL lease+heartbeat+reclaim、merge slot）、Linear（delegate 保留人类 owner）。
2. **Trellis 相对缺口**：无 change 级循环（项目级 stage 到 maintained 后无"提出→验证→归档"）；门集合对所有 profile 相同（无按风险降级/快速通道）；lease 只有人工 reap（无 liveness）；worktree 共享 board 靠手工 recipe；无 integration/landing 协议对象；只写 skill 不写 AGENTS.md；MCP 21 读 + 19 写无渐进发现。
3. **行业信号**：Vibe Kanban 已 sunset（Bloop 关闭，2026-04）；Backlog.md 退役 MCP 支持；GitHub Agent HQ / Linear 把 agent 做成一等用户。Agent Skills/MCP/A2A 的主要反对意见是上下文成本与 prompt injection。
4. **Trellis 的定位**：它是"项目治理协议"，四家 SDD 是"变更交付系统"——治理深度在它们之上，变更粒度与工具生态在它们之下。

**3 条启示**：补 change 级循环（而非再加项目门）；门的轻重变成风险/变更级数据（快速通道显式标注）；把 Acceptance 拆成可引用条目，让 evidence.proves 落到条目 ID。

证据见 [`../research/01-tool-landscape.md`](../research/01-tool-landscape.md)。
