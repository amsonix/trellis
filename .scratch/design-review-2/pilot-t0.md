# mote 试点 T0 实际基线（2026-12-17，只读）

来源：mote agent 的 T0 报告；另有本次只读交叉核对（v0.12.1）。T0 未写 `.trellis`、未提交、未触碰 `/private/tmp/t1466-wt`；`TASKS.md` sha256 26046dc9… 前后一致。

## 快照

| 指标 | 值 |
|---|---:|
| CLI | 0.12.1（全局与本地路径均已升级） |
| project / profile / stage | kinemo / library / executing |
| `TASKS.md` | 4,663,095 B（1,564 行） |
| board rows | 1,536 |
| `status` 中位数（5 次） | 0.23 s |
| `next` 中位数（5 次） | 0.31 s |
| gate decisions / 100 task rows | 37.07 |
| task rows / gate passed / gate waived / digest refreshes | 998 / 369 / 1 / 8 |
| waiver ratio / G5 coverage | 0.27% / 4.62% |
| stale gates | 3（G0/G1/G2；G3 不 stale，G4 waived） |
| oldest stale approval age | 790.11 h |
| `status.checks` | pass 9 / warn 42 / fail 15 / unavailable 0 / total 66 |
| `compact --board --dry-run` | 1472 compacted / 0 skipped；4,663,095 → 673,955 B；saved 3,989,140 B |
| dry-run evidence 段（非 board-only） | 2149 → 2134 lines；1,054,090 → 1,087,625 B；archived 0 |

t0 后本次只读交叉核对时文件仍在增长：`TASKS.md` 已到 4,664,413 B（1,537 行）。因此 T1 前需要冻结并重新拍一次瞬时基线，不要直接把 T0 的字节数当作 T1 前值。

## 15 个现有 fail 的构成（交叉核对）

- 11 × `SECTION_MISSING`（ARCHITECTURE 的 Context、Containers、Components、Data model、Interfaces、Failure modes、Security、Deployment、Observability、Open questions；GLOSSARY 的 Terms）
- 1 × `CONTAINERS_TABLE_MISSING`
- 3 × `GATE_STALE`（G0/G1/G2）

这些是历史债务，不是试点动作造成的。T1 后应比较完整的 fail code 计数是否仍是同一组；出现新 code 才视为回归。另在 `health.board` 中：`BOARD_LARGE`，以及 line 344 的 `ROW_TOO_LARGE`（20,893 B，任务 T-382，状态 done）；压缩后应复查这两个是否消失。

## 推荐决定（待 human 确认）

1. **备份**：执行 T1 前做 `trellis backup --out`，目标放在 mote 和 trellis 仓库之外，例如 `/Users/micoshowtime/Documents/mote-pilot-backup-20261217`。
2. **stale 门**：试点期间不清理 G0/G1/G2；把它们作为 T0 基线记录下来，只统计 T1 之后“新增 stale”。重新批准/waive 会引入额外 gate 决策，污染对照；若项目本身要清理，放到试点窗口结束后作为单独治理动作。
3. **签名**：本轮默认不启用。P0 的测量目标不依赖签名；等 T1–T4 的核心流程跑完，再单独做一次 human-key 签名演练。
4. **compaction 副作用**：接受 `compact --board` 同时折叠 evidence（有备份，dry-run 已可见）；若要求严格 board-only，需要先加新开关并发版，不建议为试点临时改变工具。
5. **提交**：mote agent 完成后先不自动 git commit；报告验证结果，由 human 确认后单独提交 `.trellis` 改动。
6. **冻结与新鲜基线**：T1 前短暂冻结板写入，重新记录 bytes/sha256/report/check；完成压缩并验证后再恢复其他 agent 写板。
