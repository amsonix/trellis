# mote 试点 T2：change 流程窗口（样本 0）

日期：2026-12-17（T2 开始当天）。状态：**暂停于样本 0，不建议继续等待空窗口**。

## T1.5 复核

- 提交 `73472f20 pilot: compact task board`：1,474 个文件（TASKS.md + 1472 个归档 md + index.jsonl），提交内 evidence 文件数 0。
- 恢复 evidence 后：`git status --short .trellis/evidence` 为空；TASKS.md sha256 仍为 `6219a6c0…`、675,273 B；`check` fail 仍为 11 SECTION_MISSING + 1 CONTAINERS_TABLE_MISSING + 3 GATE_STALE；`health.board` 仍只有 ROW_LARGE warn。
- 14 项 pre-existing 非 `.trellis` 工作区改动未暂存/未提交。
- 我的只读复核确认 HEAD 为 73472f20、`.trellis` 工作区干净、提交内 0 个 evidence 文件、无 `.trellis/.lock`。

## T2-start 快照

- report totals：taskRowsAdded 999 / gatePassed 369 / gateWaived 1 / digestRefreshes 9
- gateApprovalsPer100TaskAdds 37.04；waiverRatio 0.27%；g5Coverage 4.62%；staleGates 3
- status 0.14 s；next 0.16 s；TASKS.md 675,273 B，sha256 `6219a6c0…`
- 规则：只对新需求走 change；不启用签名；不批准/waive gate；不再 compact；不触碰 `/private/tmp/t1466-wt`。

## 窗口结果

**0 个新需求、0 个 change、0 个 change task。** 这不是 change 流程失败，而是样本不足：T2 假设（新需求不导致 G3/G4 重批、change 归档可追踪）仍未被真实验证。

周快照任务原定 2026-12-24、2026-12-31 10:00 Asia/Shanghai，只写 `/tmp`。建议取消这两个任务，避免用空快照制造试点进行中的假象；保留 `/tmp/mote-pilot-t2/start/` 与当前基线。将来出现真实新需求时重新开启 T2 窗口（重新记录起点），不得为凑数据编造 change。

## 当前已验证/未验证

- 已验证：真实 4.66 MB 板上 `compact --board` 将 TASKS.md 缩到 675 KB，图字段、check、stale 不变，status/next 中位 0.26/0.39 → 0.10/0.12 s。
- 未验证：真实 change 流程、G3/G4 重批率变化、签名流程、hash ID、solo 模式。3.8/5 设计分中的规模/变更/信任收益只能算部分有真实证据。
