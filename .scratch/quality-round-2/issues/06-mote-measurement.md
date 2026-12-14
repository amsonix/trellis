# 06 — mote 只读实测

Type: research
Status: resolved

## Question

在真实项目 mote（约 1,400 任务、315 条记录、4.45 MB 板子）上只读测量当前版本的实际表现：`status`/`next`/`task list`/`record list`/`search`/`task show` 的体积与耗时；`next` 是否真的把该任务的结论带出来（挑 3 个有记录的任务验证）；`fromTask` 覆盖率与"正文点名"覆盖率；`board stats` 的列占比。与第一轮的实测数字对照（第一轮：status 1.39 MB、next 905 KB、task list 6.19 MB→210 KB、record list 524 KB→146 KB）。不要写 mote 的任何文件。

## Answer

真实项目上的表现与仓库内测试不同：**分页有效，但结论通道有洞，且最大载荷在别处。**

1. **分页在 mote 上真实生效**：task list 6.26 MB→210 KB、record list 531 KB→146 KB（旧形态用 `--limit 0 --full` 可复现，撤回第一轮"不可复现"的说法）。status 24,611 B、next 6,720 B（与第一轮执行态口径不同，不能直接比）。
2. **真缺陷（新发现）**：`next` 的 **in_progress 兜底分支完全不发 `records`**（`project.mjs:542–564`）。副本把 6 个 ready 全 claim 后，next 返回 10 个 in_progress，一个 records 字段都没有；T-1455 被 open R-318 点名也丢失。**Agent 认领任务后，结论消失。** ready 分支的通道是好的（正控验证 `records.open` / `records.conclusions` 都出现），但 mote 线上 6/6 ready 任务为空——不是代码，是数据形状（记录点名的是 done 的前序任务）。
3. **status 人类输出永远是 `records 0 open`**（`cli.mjs:544` 读 `data.records`，`projectStatus` 不返回；真值在 `health.records.open`）。已亲测复现：1 条 open 记录时仍打印 0。一行可修。
4. **`task show` 用窄通道**（`project.mjs:1518` 只认 `fromTask`），与 next/claim/`--related` 的宽通道不一致：T-1428 的 `--related` 2 条、`task show` 1 条，漏掉 85.8% 正文点名记录。fromTask 覆盖仅 13/318（4.1%），正文点名 281/318（88.4%）。
5. **mote 最大默认载荷不是任务板**：`evidence list --json` **1.34 MB**（2,041 条，无分页、无 meta），是 task list 默认的 6.4 倍。
6. **第一轮的"20 ms/MB 板子"模型在真项目不成立**：成本大头是 `check --json`（0.40 s CPU ≈ 整个 status）与 `doc list`（0.20 s），板子解析仅 0.14 s。
7. `next` 里的记录正文不截断：3,634 B 记录使 payload +3,788 B，上界 = 10×3×记录长。

完整证据见 [`../research/06-mote-measurement.md`](../research/06-mote-measurement.md)。
