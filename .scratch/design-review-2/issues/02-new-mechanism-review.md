# 02 — 新机制设计风险复核

Type: research
Status: resolved

## Question

0.10–0.12 新增的机制——opt-in hash 任务 ID、Ed25519 审批/evidence 签名与 trust 注册表、waiver 默认到期、板归档索引、stale gate 年龄指标——是否各自解决了目标问题？它们在信任、兼容性、真实采用和操作复杂度上引入了什么新风险？

## Resolution

### 正向变化

- **签名是真实密码学能力**：verification 会匹配记录角色（gates 用 `approvedBy`，evidence 用 `producedBy`）与 trust 中同角色的 key；篡改会被 `SIGNATURE_INVALID` 捕获。`withProof` 在无 key 重签时会移除旧 proof，避免“旧签名挂在新内容上”（0.12.1 修复）。
- **waiver 默认 30 天**，并有 `defaulted` 字段与 `--permanent` 显式出口，风险默认收敛。
- **板归档索引与 Title 截断**让 compaction 的产物可查，且不影响图字段和 next/coverage（测试覆盖）。
- **`check` 在无受信 key 时不做 evidence 扫描**，避免默认为未启用的签名能力支付读成本。

### 仍存在的设计缺口

1. **签名是“能力”，还不是“策略”。** 默认仍是 `asserted`；没有任何 profile/gate/evidence 规则要求必须签名。trust key 只绑定角色、不绑定 `role:name` 个体；没有 `trust remove`、轮换、有效期；`check` 在无受信 key 时不扫 evidence 签名。一个想伪造 gate 的 agent 只要不设置 `TRELLIS_SIGNING_KEY`，仍可产出 asserted 记录。
2. **hash ID 的默认值没有改变冲突面。** 默认 `seq` 仍是 max+1；选项只在项目主动采用时生效。8 位十六进制是 32 位空间，单板 1000 任务碰撞概率约 1.2e-4，够用但不是强唯一性证明。
3. **non-canonical 只拦写，不拦读。** 只读 `status` 在 `/private/tmp/t1466-wt`（mote 的 linked worktree、自带 `.trellis`）仍返回 `ok`、stage executing。agent 若先 `status`/`brief`/`next` 再尝试写，会被拒绝；但读到的是一块旧板，可能误导判断。
4. **evidence 的验证等级是自述标签。** `machine` 只校验 command/exit 与 verdict 的一致性，不重放命令，也不要求 CI 平台签名；`independent` 由身份角色决定。签名只证明“谁写了这个声明”，不证明“这个声明为真”。
5. **solo 仍然需要 human。** G0/G3/G6/G7 的批准与 waiver 仍绑定 human；没有 self-waive。对“一个人 + agent”已足够，但它不是无人值守模式，文档没有把这条边界写成硬承诺。
6. **mote 的只读抽查显示新结构尚未被采用**：`taskIdMode` 缺省、无 `changes.jsonl`、无 `trust.json`、无签名；一个 linked worktree 仍带着独立 `.trellis`；板仍 4,607,943 B。`status` 主库约 0.47 s、worktree 约 0.46 s（只读）。设计收益仍主要由测试证明，不是真实项目数据。
7. **复杂度上升。** 新命令/选项（change、integration、trust、compact --board、--task-id-mode、--agents-md、--permanent、签名环境变量）都合理，但 CLI 面和概念面变宽；采用成本未必随之下降。

### 结论

新机制方向正确，已把“缺对象”补成“有对象”；当前最大设计缺口是**默认流程没有把可信路径设为必须**，以及**缺少真实项目采用证据**。这些是策略与验证问题，不是再增加一个功能的量级。
