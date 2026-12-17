# mote 真实试点方案（P0）

状态：**待授权**。本文件只是方案；到目前为止只对 mote 做过只读测量，并在 `/private/tmp` 的 `.trellis` 副本上做过 compaction 演练，没有修改 mote 主库或它的 worktree。

目标：用真实项目验证 0.9.96–0.12.1 的新流程是否减少 gate 重批、stale 和板规模成本，同时发现采用摩擦与回退风险。建议窗口：**10 个工作日（2 周）**。

## 0. 当前基线（2026-12-16 只读；T0 实际结果见 [pilot-t0.md](pilot-t0.md)）

| 指标 | 值 |
|---|---:|
| CLI | v0.12.1 |
| `TASKS.md` | 4,610,766 B（另一次只读快照 4,607,943 B，文件在变） |
| `gateApprovalsPer100TaskAdds`（历史累计） | 38.34 |
| task rows added / gate passed / gate waived | 965 / 369 / 1 |
| gate decisions | 370 |
| waiver ratio | 0.27% |
| stale gates | 4（G0–G3） |
| stale approval age | G0 508.96 h、G1 508.95 h、G2 774.58 h、G3 508.59 h |
| G5 coverage | 4.68% |
| `status`（3 次热运行） | 0.21 / 0.21 / 0.24 s |
| `next`（3 次热运行） | 0.34 / 0.30 / 0.30 s |
| `report`（单次） | 2.99 s |

说明：
- 当前 mote 主库的 state 是 schema 3、profile `library`，没有 `taskIdMode`、`changes.jsonl`、`trust.json`；G4 是 waived。也就是说，新结构尚未在 mote 中投入使用。
- 主库之外还有一个 linked worktree `/private/tmp/t1466-wt`，它自带独立 `.trellis`，且有未提交改动。当前 CLI 在它上面运行只读 `status` 仍会成功（`stage: executing`），因为 canonical 检查只在写入前执行——这是本轮复评发现的 P1 缺口；试点期间不要从该 worktree 写板。
- 这些数字是“采用前”的基线；其中 `report.metrics` 是历史累计值，试点期间要看两次快照的差值。

### 演练结果（只写副本）

把 mote 的 `.trellis` 复制到 `/private/tmp/mote-trellis-pilot` 后运行了 `compact --board`：

- `compacted`: 1453 行，`skipped`: 0
- `TASKS.md`: 4,610,766 B → 648,349 B，减少 3,962,417 B（约 86%）
- 压实前后任务的图字段（id、milestone、role、scope、dependsOn、status、priority、created、parent、source）逐字节一致
- 没有向 mote 写入任何文件

注意：`compact --board` 不只会搬任务板列，还会折叠 evidence 分片、在超过阈值时轮转 audit；因此正式执行前必须备份。若只想试任务板，当前 CLI 还没有 board-only 开关。

## 1. 需要先决定的事

1. 是否允许在主库修改 `.trellis`？试点的 compaction 会重写 `TASKS.md`、生成 `.trellis/reports/board/*.md` 与 `index.jsonl`，并可能重写 evidence 分片。
2. 备份目录放哪里（建议放到 mote 之外，避免把备份混进 Git 工作树）。
3. 开始前由 human 处理当前 G0–G3 stale 门（重新批准或 waiver），否则 stale 指标会从“带病状态”起算。Agent 不能代替这一步。
4. 是否把签名纳入本轮试点？若纳入，私钥必须只由 human 或外部 CI 持有；若 agent 也能读 `TRELLIS_SIGNING_KEY`，签名只会退化为自述。
5. 确认试点窗口内没有别的 agent 从主库的 linked worktree 写板；现有 `/private/tmp/t1466-wt` 保持不动。

## 2. 执行步骤

### T0：备份与基线快照

```bash
export TRELLIS=/Users/micoshowtime/Documents/trellis/bin/trellis.mjs
export MOTE=/Users/micoshowtime/Documents/mote
export BACKUP=/Users/micoshowtime/Documents/mote-pilot-backup-$(date +%Y%m%d-%H%M%S)

node "$TRELLIS" backup --dir "$MOTE" --out "$BACKUP"
mkdir -p /tmp/mote-pilot
node "$TRELLIS" report --dir "$MOTE" --json > /tmp/mote-pilot/report-T0.json
for i in 1 2 3 4 5; do
  /usr/bin/time -p node "$TRELLIS" status --dir "$MOTE" --json > /tmp/mote-pilot/status-T0.json 2>> /tmp/mote-pilot/status-T0.time
  /usr/bin/time -p node "$TRELLIS" next --dir "$MOTE" --json > /tmp/mote-pilot/next-T0.json 2>> /tmp/mote-pilot/next-T0.time
done
shasum -a 256 "$MOTE/.trellis/docs/TASKS.md"
stat -f %z "$MOTE/.trellis/docs/TASKS.md"
```

先记录当前快照，不要在 human 处理 stale 门之前就改板。`report-T0.json` 的 `data.metrics` 后面用于计算窗口差值。

### T0.5：human 处理当前 stale 门

由 human 选择重新批准或 waiver（`check` 会列出缺什么）；这一步完成后重跑一次 `check`、`status` 和 `report` 作为新的起点。若决定不处理，就把“起点已有 stale”写进最终结论，不要把后续变化归因给试点。

### T1：压缩任务板

```bash
node "$TRELLIS" compact --dir "$MOTE" --board --dry-run --json > /tmp/mote-pilot/compact-dry.json
# 检查 board 的 bytesBefore/bytesAfter/compacted，以及 evidence/audit 部分后再继续
node "$TRELLIS" compact --dir "$MOTE" --board --json > /tmp/mote-pilot/compact-apply.json
```

随后验证：

- 用 `parseTasks` 对比压实前后的图字段（同 `pilot-plan` 演练）；不得丢行、改依赖、改状态、改 parent/source。
- 跑 `check`、`status`、`report`；旧 stale 门不应因为 compaction 新增。若出现新 stale 或解析错误，停止并按第 4 节回滚。
- 验证通过后先报告；是否以及何时单独提交 `.trellis` 改动由 human 决定，不要和产品代码提交混在一起。
- 记录 `TASKS.md` 字节数、归档数量和 `status`/`next`/`report` 的 5 次热运行中位数。

### T2：用 change 流程承接新工作（试点主变量）

新需求不再直接堆 `task add`，而是：
- coordinator/human 用 `change add` 记录范围、验收、spec；需要时由 human 决定是否批准相关 gate。
- 任务用 `task add --change C-NNN` 入板；这些任务进入 TASKS，但不让 G3/G4 因为新增行而重新批准。
- 完成后 `change archive` 归档；归档前关联任务必须全部关闭。
- 观察：change-only 的新增是否产生了额外的 G3/G4 批准/waiver；若出现，记录触发原因（是否改了里程碑/计划形状）。
- 不在本轮启用 hash ID 模式（mote 是已有项目，当前没有在不手改 state 的情况下切换模式的迁移命令）。

### T3（可选）：签名试验

只对一小部分 gate/evidence 启用，建议先由 human 用独立私钥批准一次 gate，再让一条 evidence 由角色对应的 key 签名。步骤：
- 生成 Ed25519 key pair；私钥只留在 human 的 shell/外部 CI。
- human 运行 `trellis trust add --role <role> --key <public.pem> --by human:<name>`。
- 只有 human/外部 CI 命令设置 `TRELLIS_SIGNING_KEY`；agent 不读取该变量。
- `check`/`doctor` 记录 `SIGNATURE_OK`，并验证篡改会被 `SIGNATURE_INVALID` 捕获。
- 记录操作摩擦（信任、轮换、丢失 key 的代价）；本轮不把“必须签名”加入策略，因为当前没有 required-proof 配置。

### T4：每日/每周采样

每次采样都保持只读：`report --json`、`status --json`、`next --json`、`stat` `TASKS.md`，并记录 change 数量、归档数、G3/G4 批准与 waiver 次数、签名覆盖。每次采样带时间戳，不要覆盖 T0。

## 3. 指标计算与判据

| 指标 | 算法/来源 | 试点判据 |
|---|---|---|
| gate decisions / 100 task rows | `100 × (ΔgatePassed + ΔgateWaived) / ΔtaskRowsAdded`；用 `report.metrics.totals` 两次快照相减 | 以 change-only 新工作为主时，G3/G4 不应因为新增任务再产生决策；窗口值应低于基线 38.34 |
| stale gate age | `report.metrics.staleGateAges` 与 `oldestStaleApprovalAgeHours` 快照 | 从干净 T0 起，不因 change 任务新增 stale；若仍有 stale，记录是哪个门及原因 |
| waiver ratio | `100 × ΔgateWaived / (ΔgatePassed + ΔgateWaived)` | 不高于基线，G4 不应因为新任务继续 waive |
| G5 coverage | `report.metrics.g5Coverage`（全局快照） | 不应下降；若上升，记录 reviewer 做了什么 |
| `TASKS.md` bytes | `stat -f %z` | 压实后显著下降（演练 4.61 MB → 0.65 MB）；不改变图字段 |
| `status` / `next` 耗时 | 5 次热运行中位数 | 不低于基线太多；压实后若下降更好，要在主库测，不用临时副本的计时 |
| 采用摩擦 | 过程记录 | 记录 change 多出的命令、审批/签名操作、失败与回退次数 |

判定成功需要同时满足：图字段与任务可执行集不变、`check` 没有因 compaction 新增失败、没有因 change 新增导致 G3/G4 重批、板明显缩小、没有丢任务。只降耗时或只缩字节不算成功。

## 4. 回滚

- 任何时刻出现问题：停止写入，使用备份 `trellis restore --dir "$MOTE" --from "$BACKUP" --force`（先确认备份路径），然后检查 `git status` 与 `check`。
- 若已经提交 `.trellis` 改动，按该提交回退；不要把 compaction 的归档文件与代码提交混在一起。
- 不要删除 `/private/tmp/t1466-wt` 或其未提交文件；worktree 清理另行决定。

## 5. 本轮不能验证的内容

- hash ID 模式（没有既有项目迁移命令；需后续实现 `task-id-mode` 迁移/确认）。
- solo profile（已有项目切换 profile 没有受支持的命令；且这是流程策略变更）。
- link worktree 的实际并发写（canonical 写保护已实现，但本轮只验证读路径问题）。
- “签名强制”策略（当前默认仍是 asserted）。
- 真人员工/多 agent 的长期行为（窗口只有 2 周；样本量有限）。
