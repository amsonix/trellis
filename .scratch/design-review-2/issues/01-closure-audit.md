# 01 — P0–P2 归因复核

Type: research
Status: resolved

## Question

旧评估（v0.9.95，3.4/5）的四项 P0、四项 P1 与 P2 接入项，在 v0.12.1 中分别落地到什么程度？哪些是完整闭合，哪些只是“能力存在”而没有成为默认流程？

## Resolution

核对 `SPEC.md`、`src/core/*.mjs`、`test/*.test.mjs` 与 `implementation.md`。结果如下。

| 旧建议 | 落地 | 判定 |
|---|---|---|
| P0 canonical root + 全局唯一任务 ID | `BOARD_NOT_CANONICAL` 写入前拒绝（0.9.96）；`init --task-id-mode hash` 让新任务使用 `T-<8 hex>`（0.10.0） | **部分**：canonical 根已闭合；hash ID 是 opt-in，默认仍是 `T-NNN`，clone/复制板仍可能碰撞 |
| P0 change 级循环 | `change add/list/show/archive`、`task add --change`、G3/G4 不因 change 任务 stale、归档要求关联任务全部关闭 | **完整** |
| P0 验收条目化 + evidence 验证等级 | `A1: ...` 编号；`--proves` 校验；done 前 coverage；`asserted/machine/independent`、`command/exitCode` | **完整** |
| P0 审批身份 + waiver 对象化 | identity 元数据；Ed25519 签名/trust 命令（0.10.0）；waiver 含 check/digest/until；无 `--until` 默认 30 天（0.11.0） | **完整**（签名是可选项，见 02 号票） |
| P1 门频率/风险分级 | G3 TASKS digest 只保留计划形状；coordinator/human 新增会刷新 G3/G4；G4 overlap 降 warn、claim lease 为硬约束；solo 仅 G0/G3/G6/G7；`report.metrics` | **完整**（风险分级只有 solo 一档内置） |
| P1 规模：热冷分离/板 compact | `compact --board` 搬 done 行散文和未知列；Title >120 截断；归档写 index.jsonl；图字段不变 | **部分**：工具已存在；`BOARD_LARGE` 仍只是 warn，没有自动路径，mote 仍 4.6 MB 未 compact |
| P1 lease liveness + integration | `lease heartbeat`、`lease reap --observe`、STALE 显示、`integration open/list/close` | **完整** |
| P1 record 与 task 关联 | `record add` 要求 `--from` 或 `--global`；`RECORD_TASK_UNKNOWN` | **完整** |
| P2 接入面 | AGENTS.md 指针（0.9.99 起默认在文件不存在时创建）、skill hash + doctor、MCP core 工具集、文档同步 | **完整**（MCP core 仍是 opt-in） |

### 已改变的量化事实

- P0–P2 的上线跨 **0.9.96–0.12.1**；新增/修改模块 47 个、`node:test` 测试 480 个。
- 旧评估里最痛的 G3 重批与 G4 硬门已经被“G3 只跟计划形状、G4 用 claim lease”替代；change 对象把追加工作从项目门迁走。
- waiver 从“默认永久”变成“默认 30 天后到期，`--permanent` 显式例外”。

### 仍未闭合

1. **全局唯一性仍依赖一个需要用户主动选择的模式**。默认 `seq` 项目仍使用 max+1，复制包/克隆板照样会生成同样的 ID；canonical 检查只覆盖 linked worktree，不覆盖普通 clone。
2. **规模的“触发机制”没变**。compaction 是手动命令，`BOARD_LARGE` 仍只 warn；`task list` 等读路径的规模成本仍在。
3. **P2 的 AGENTS.md 入口不是普遍存在**：只有新建/无 `AGENTS.md` 项目自动获得指针；已有项目需 `--agents-md`，没有 doctor 级提醒。
