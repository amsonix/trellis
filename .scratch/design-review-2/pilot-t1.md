# mote 试点 T1：任务板压缩（2026-12-17）

状态：**接受板压缩结果；提交前先只回滚 evidence 折叠**。

## 冻结与备份

- T1 开始时无 `.trellis/.lock`、lease status 为 []、无其他 trellis CLI/cargo 进程；仅 MCP 进程在。
- 备份：`/Users/micoshowtime/Documents/mote-pilot-backup-20261217`（mote/trellis 之外，24 MB；完整 `.trellis/` + manifest.json）。
- T0 到 T1 之间板上新增 1 行（1536→1537）；T1 以瞬时快照为基线。

## 压缩结果

| 项 | 值 |
|---|---:|
| TASKS.md 前 | 4,664,413 B；sha256 `8017afaf…a9704` |
| TASKS.md 后 | 675,273 B；sha256 `6219a6c0…bf91b` |
| compacted / skipped | 1472 / 0 |
| bytesSaved | 3,989,140 B（约 85.5%） |
| evidence 折叠（dry-run 与 apply 相同） | lines 2149→2134；1,054,090→1,087,625 B；archived 0 |
| audit / logs | null / null |
| 归档文件 | 1472 个 `T-*.md` + `index.jsonl`，合计约 7.3 MB |

## 验证结果

- 图字段：`task list --json --limit 0 --full` 前后各 1537 条，ids 全同、0 diff；比对 id / milestone / role / scope / dependsOn / status / priority / createdAt / parent / source。
- 状态分布不变：done 1472 / canceled 42 / todo 23。
- `check` 前后完全一致：pass 9 / warn 42 / fail 15 / unavailable 0 / total 66；fail 多重集为 11 `SECTION_MISSING` + 1 `CONTAINERS_TABLE_MISSING` + 3 `GATE_STALE`（无新 fail code）。
- stale 门仍是 G0/G1/G2；G3 passed 未 stale，G4 waived。
- `health.board`：bytes 4,664,413 → 675,273；rows 1,537；maxRow 20,893 → 3,595；`BOARD_LARGE` 与 `ROW_TOO_LARGE` 消失，仅 `ROW_LARGE` warn。
- 中位耗时：status 0.26→0.10 s；next 0.39→0.12 s；report 压缩后 0.70 s。
- `report.metrics` 除时间年龄外相同：gateApprovalsPer100TaskAdds 37.04、totals 999/369/1/9、waiverRatio 0.27、g5Coverage 4.62、staleGates 3。

本次只读交叉核对确认：TASKS sha256 6219a6c…一致；无 `.trellis/.lock`；`check` fail 构成一致；`board stats` 675,273 B / rows 1537 / maxRow 3,595 / 仅 ROW_LARGE。

## 两个成本/风险发现

1. **`compact --board` 实际改写了 1,306 个 evidence 分片**（git status：`.trellis/evidence/T-*.jsonl` 1306 个 M）。这不是板压缩必需的结果；在 T1 的冻结窗口外，会让巨大且无关的 diff 混进提交，也提高并发合并冲突风险。建议回滚 `.trellis/evidence` 到提交前状态，只保留板与归档；后续给 `compact` 增加 board-only/no-evidence 开关。
2. **读取成本下降，但磁盘/Git 体积上升**：板 4.66 MB → 0.675 MB，同时新增约 7.3 MB 归档文件，净增约 3.3 MB。P0 指标应把“仓库体积/Git diff 大小”也记下来，不能只说板小了。

## 推荐 T1.5：清理后提交

1. 冻结并确认 T1 后再无 `.trellis` 写入（TASKS sha 仍 6219a6c…、无 `.lock`、lease 为 []、evidence 无新增）；如果有新写入，不要用旧备份覆盖，先报告。
2. 仅恢复 `.trellis/evidence`（`git restore -- .trellis/evidence` 或从备份恢复），保留 `.trellis/docs/TASKS.md` 与 `.trellis/reports/board/`。
3. 再跑 `check` / `board stats`；fail 构成不变、TASKS sha 仍 6219a6c…、无 evidence diff。
4. 只提交这三部分：`TASKS.md`、`reports/board/` 归档与 index.jsonl；不要碰其他 13 个 pre-existing 非 .trellis 变更。提交信息单独标明是试点板压缩。
5. 提交后记录 T2-start 快照（report/status/next/bytes），然后可进入 T2。

## T2 条件

- 只对新需求使用 change 流程；不要人为造 change 数据。若两周内没有新需求，如实记录“T2 样本不足”。
- 不做 gate 批准/waiver、不启用签名、不修改 taskIdMode、不触碰 `/private/tmp/t1466-wt`、不再次 compact。
- 每周保存一份快照；T2 基线从 T1 后提交的瞬时值和 metrics totals 999/369/1/9 起算。
