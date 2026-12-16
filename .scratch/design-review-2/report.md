# Trellis 功能设计复评（v0.12.1）

评估日期：2026-12-16　基线：`v0.12.1`（commit `a3bf3bc`）　上一版：[功能设计评估](../design-review/report.md)（v0.9.95，3.4/5）
范围：**功能设计**（概念、生命周期、治理、规模、并发、接入、采用），不评实现质量。
方法：旧报告与实现映射核对 + 当前源码/测试复核 + mote 只读抽查；沿用上轮外部先例调研，本轮不新增网络调研。

## 0. 结论

**功能设计评分：3.8 / 5（上一版 3.4 / 5）。**

> 旧评估的三个结构性缺口——变更粒度、证据/验收链路、门与锁的规模/并发——已经有对应对象和命令。剩下的核心问题变成：**这些能力是否被默认流程强迫使用、是否在真实项目中被采用、以及非 canonical/未签名路径是否仍然太容易被静默接受。**

上一轮 4 个 P0 建议中，3 个完整落地、1 个部分落地（全局唯一 ID 仍是 opt-in）；P1 的 4 项中 3 项完整、1 项部分（规模触发机制）；P2 的入口与工具预算全部落地。

### 10 维评分

| 维度 | 上一版 | 本次 | 简评 |
|---|---:|---:|---|
| 定位与边界清晰度 | 4.5 | 4.5 | 新能力没有越出定位 |
| 概念模型与不变量 | 4.5 | 4.4 | 自洽，但多模式（seq/hash、asserted/signed、defaulted/permanent）增加理解成本 |
| 生命周期与门 | 3.5 | 4.0 | G3 仅计划形状、G4 overlap→lease、solo、waiver 默认到期 |
| 变更粒度 | 2.5 | 4.0 | change 对象、任务关联、归档门槛 |
| 角色与信任 | 2.5 | 3.3 | 可签名可校验，但默认仍是 asserted，且没有强制策略 |
| 证据与可验收性 | 4.0 | 4.4 | 验收条目覆盖、验证等级、签名 evidence；machine 不重放 |
| 规模与上下文 | 3.0 | 3.4 | compact / 归档索引 / hash ID 可选；仍缺触发机制 |
| 并发与多 agent | 3.0 | 3.4 | canonical 写保护、heartbeat/observe、integration intent；读路径未保护 |
| 互操作与接入面 | 3.5 | 3.8 | AGENTS 默认指针、skill hash、MCP core；core 仍 opt-in |
| 采用成本 | 3.0 | 3.1 | solo 与默认指针降低门槛；命令与模式变多，未真实试点 |

（综合为 10 维简单平均。）

## 1. 已经闭合的旧问题

| 旧 P0–P2 | 结果 |
|---|---|
| canonical board root | 写入命令与 `init` 拒绝非 canonical 工作树；symlink 到主库允许 |
| change 级循环 | `change add/list/show/archive`、`task add --change`，change 任务不触发 G3/G4 stale |
| 验收与证据 | `A1:` 编号、`--proves`、done 前覆盖率；`asserted/machine/independent` 与 command/exitCode |
| 审批/waiver | identity 元数据；Ed25519 审批与 evidence 签名；trust 注册表；waiver 默认 30 天 + `--permanent` |
| 门频率 | G3 TASKS digest 仅形状；G4 overlap warn、claim 时 lease 硬约束；solo 门集 |
| 规模 | `compact --board`（保留图字段、搬散文/未知列、Title 截断、归档索引） |
| 并发 | `lease heartbeat`、`lease reap --observe`、`integration open/list/close` |
| 接入 | AGENTS.md 指针默认（仅缺失时创建）、skill hash/doctor、MCP core 工具集 |

## 2. 仍未闭合的设计缺口（按优先级）

### P0 — 真实试点与量化验证

新设计几乎全部由测试证明：mote 主库仍没有 `taskIdMode`、`changes.jsonl`、`trust.json`，一个 linked worktree 仍自带独立 `.trellis`，板仍是 **4,607,943 B**；`status` 在 worktree 上仍然成功并显示第二块板的 stage。若要回答“设计是否真的更好”，下一步不是继续加功能，而是在 mote 上做一次可控试点并记录指标：
- gate decisions / 100 task rows、stale gate approval ages、waiver ratio、G5 coverage；
- `TASKS.md` 字节、`status`/`next` 耗时、首次使用新流程的摩擦；
- 至少在试点前后各取一次快照。

### P1 — 把签名从“能力”变成“策略”

- 默认仍是 `asserted`；没有规则要求哪些 gate / evidence 必须 `signed`。
- trust key 只绑定角色（human/executor…），不绑定 `role:name` 个体；没有 `trust remove`、轮换、有效期；同一个 `TRELLIS_SIGNING_KEY` 若被 agent 读到，签名会退化为自述。
- 建议：在 profile 或 trust 文件中加入 required-proof 策略；key 可绑定 actor；支持移除/轮换；doctor/status 显示签名覆盖情况。

### P1 — 非 canonical 板的读路径与 hash ID 默认

- `BOARD_NOT_CANONICAL` 只拦写；`status/brief/next/check` 仍可读取第二块旧板（已只读复现）。
- hash ID 是 `--task-id-mode hash` opt-in；普通 clone 或默认 `seq` 板仍会生成重复 `T-NNN`。
- 建议：读路径给 warn/拒绝；新项目默认 hash ID 或 boardId 前缀；给旧板提供迁移/确认。

### P1 — evidence 的“等级”还不是可执行验证

- `machine` 只检查 command/exit 与 verdict 的元数据一致，不重放命令、不验证 CI 平台；`independent` 只是角色字段。签名增加的是“谁说的”，不是“说的是否为真”。
- 建议：至少对 `machine` 加可重放/CI run 标识与 `check --strict` 校验；否则在 SPEC 里明确当前等级是声明而非证明。

### P2

- **规模触发**：`BOARD_LARGE` 仍只是 warn；`compact --board` 需手动，指标里没有板字节/读成本。建议 status 提示命令+board 指标；是否自动触发由人决定。
- **waiver 运维**：无 `waiver list`/续期/到期筛选；历史永久 waiver 不会自动迁移。
- **solo 边界**：solo 仍要求 human 批 G0/G3/G6/G7、没有 self-waive；应明确写为 human-in-loop，若要做无人值守需单独设计 assurance profile。
- **入口/预算**：MCP core 仍 opt-in；已有 AGENTS.md 但没有指针的项目没有 doctor 提醒。
- **指标精度**：stale age 是“自上次批准起算”的上界，不是实际 stale 时长；无 session 归因。

## 3. 做得好的地方（不要改掉）

1. change 与 evidence/acceptance 的对象化仍然不引入数据库/服务端，保持文件真相源。
2. 签名、trust、hash ID 都是 opt-in/兼容式加入，没有破坏旧项目。
3. compaction 保留所有图字段与行，只搬散文并写索引——没有通过删行来假装规模问题解决。
4. 默认 waiver 到期与显式 `--permanent` 把默认值设成安全方向，同时保留例外。
5. `check` 在没有受信 key 时避免扫描全部 evidence，守住读命令性能。

## 4. 结论与下一步

设计本身已从“缺对象”进入“验证与强制”阶段。**不建议继续展开新功能面**；建议的顺序是：

1. **mote 试点与数据**（P0）；
2. **签名策略、key 生命周期与读路径 canonical 警告**（P1）；
3. **evidence 可重放/CI 凭据、规模触发、waiver 运维**（P1/P2）。

本轮没有修改任何源码；评估文件在本目录。下一轮实现后，用同一 10 维表再次复评，并用 mote 的实测数字验证评分。

## 5. 参考

- 旧评估：[report.md](../design-review/report.md)
- 实现映射：[implementation.md](../design-review/implementation.md)
- 本次票据：[P0–P2 归因复核](issues/01-closure-audit.md)、[新机制风险复核](issues/02-new-mechanism-review.md)、[功能设计复评与下一轮建议](issues/03-design-rescore.md)
- 试点执行方案：[pilot-plan.md](pilot-plan.md)
- 本地只读抽查：mote @ 2026-12-16，主库 state schema 3、profile library、G4 waived，`TASKS.md` 4,607,943 B，`/private/tmp/t1466-wt` 自带 `.trellis`；未写入 mote。
