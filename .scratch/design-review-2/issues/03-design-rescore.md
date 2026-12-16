# 03 — 功能设计复评与下一轮建议

Type: research
Status: resolved
Blocked by: 01, 02

## Question

基于 0.9.96–0.12.1 的改动与上述两项复核，10 维功能设计分数应是多少？下一轮 P0–P2 建议是什么？

## Resolution

### 10 维评分（v0.9.95 → v0.12.1）

| 维度 | 旧分 | 新分 | 判断 |
|---|---:|---:|---|
| 定位与边界清晰度 | 4.5 | 4.5 | 未变；新能力都在原边界内 |
| 概念模型与不变量 | 4.5 | 4.4 | 模型仍自洽，但 seq/hash、asserted/signed、defaulted/permanent 等多模式增加理解成本 |
| 生命周期与门 | 3.5 | 4.0 | G3 计划形状、G4 warn+lease、solo、waiver 默认到期；风险分级仍只有内置档 |
| 变更粒度 | 2.5 | 4.0 | change 对象、任务引用、归档门槛均落地 |
| 角色与信任 | 2.5 | 3.3 | 可签名、可验证；但默认 asserted、无强制策略、key 不绑定个体 |
| 证据与可验收性 | 4.0 | 4.4 | 验收覆盖、验证等级、签名证据；machine 不重放、independent 仍是角色声明 |
| 规模与上下文 | 3.0 | 3.4 | compaction/归档索引/hash ID 可选；默认板仍随使用增长，触发机制缺失 |
| 并发与多 agent | 3.0 | 3.4 | canonical 写保护、heartbeat/observe、integration intent；读路径、clone、实际 land 仍未闭合 |
| 互操作与接入面 | 3.5 | 3.8 | AGENTS.md 默认指针、skill hash、MCP core；core 仍 opt-in |
| 采用成本 | 3.0 | 3.1 | solo 与默认 AGENTS 指针降低门槛；命令/模式变多，未在真实项目验证 |

**综合：3.8 / 5**（简单平均 38.3/10，较旧评 3.4 提升约 0.4）。实现质量评分仍是另一条轴，不用此表替代。

### 下一轮 P0

**P0 — 在 mote 做一次真实试点并测量，而不是继续加功能。**
- 现状：新结构在 mote 中尚未使用；设计收益（G3 重批减少、stale 年龄、waiver 比例、板大小、读耗时、首次采用摩擦）都还没有真实数据。
- 具体做法：在合适的时机选择 mote 主库作为试点，先用 `compact --board --dry-run` 看收益，按 change 流程跑 2–4 周；用 `report.metrics` 对比基线；保留 worktree 清理作为单独决策。
- 验收：至少报告 gate decisions / 100 task rows、stale gate ages、waiver ratio、G5 coverage、TASKS.md 字节和 status/next 耗时；没有数据就不把新设计宣称为“已验证”。

### 下一轮 P1

1. **把签名变成可配置的策略，而不是可选动作。**
   - 增加校验：“哪些 gate/evidence 必须 signed”，可放 profile 或 `.trellis/trust.json` 的策略字段；`trust` 支持 `remove` / 轮换 / 可选有效期；key 可绑定具体 `role:name`。
   - 明确 `TRELLIS_SIGNING_KEY` 的持有者必须是人类/外部 CI，不能与 agent 共享；文档与 doctor 显示这一威胁模型。
2. **让非 canonical 板在读取路径也可见。**
   - `status` / `brief` / `next` / `check` 在 linked worktree 自带 `.trellis` 时给 `BOARD_NOT_CANONICAL` warn（或直接拒绝），不要静默读到旧板。
   - 新项目默认 hash ID 或给板一个稳定 `boardId` 前缀；提供旧项目迁移/确认命令。
3. **补“证据档次可执行”的缺口。**
   - 对 `machine` 证据记录可重放命令/CI run 标识，`check --strict` 可校验 command 仍存在且退出码一致；或至少把 L2/L3 的定义和当前仅自述的事实写进 `SPEC.md`。

### 下一轮 P2

- **规模的触发机制**：`BOARD_LARGE` warn 附带 `compact --board` 路径；把板大小与读取时间纳入 `report.metrics`；决定是否自动触发（建议只提示，不静默改板）。
- **waiver 运维**：`waiver list` 按到期/当前 state 筛选，续期/关闭命令；对历史永久 waiver 给出迁移策略。
- **solo 的边界**：明确 solo 仍然是 human-in-the-loop；若需要无人值守，单独设计一个带明确降级的 assurance profile，而不是悄悄放宽。
- **入口面**：把 `TRELLIS_MCP_TOOLSET=core` 作为默认/推荐，full 作为显式选项；已有 `AGENTS.md` 的项目在 `doctor` 提示指针缺失。
- **指标精度**：当前 stale age 是“自上次批准起算”的上界，不是实际 stale 时长；后续以持久化 `staleSince` 或在 check 首次发现时记审计，并考虑加入 session 归因。

### 证据与限制

- 本地复核基线：v0.12.1/commit a3bf3bc；480 测试、覆盖率门 92.79%/83.34%/88.45%、health 43 modules；仅测试证明，不代表真实使用。
- mote 抽查为 2026-12-16 的只读快照；工作树中还有未提交改动，未做清理，也未写入任何文件。
- 外部先例沿用上轮三张调研票；本轮没有新增网络调研，因此不新增 URL 引用。
