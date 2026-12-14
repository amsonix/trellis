# 本地实测事实（Trellis 自身与 mote）

测量时间：2026-12-12。Trellis 0.9.47（仓库 `bin/trellis.mjs`），mote 项目 `.trellis/`。

## mote 的规模

| 指标 | 实测 |
|---|---|
| `TASKS.md` | 4,410,536 B（4.41 MB），**1,411 个任务行**（Trellis 实测解析 1,411 个；单表） |
| `records.jsonl` | 615 行事件；**309 条记录**（309 add + 306 resolve） |
| 已 resolved 记录 | 304 |
| 仍 open 记录 | 5 |
| `audit.jsonl` | 7,194 行 |
| `.trellis/` 总量 | 14.7 MB |
| 任务报告 | 4 个任务有报告（`T-1285/1334/1355/1417`） |

磁盘拆解（`du -sk`，KB）：

| 路径 | KB | 占比 |
|---|---|---|
| `evidence/`（1279 个文件） | 5,132 | 35% |
| `docs/`（`TASKS.md` 占 4,410） | 4,860 | 33% |
| `tools/` | 2,172 | 15% |
| `audit.jsonl` | 1,308 | 9% |
| `leases.archive.jsonl` | 492 | 3% |
| `records.jsonl` | 476 | 3% |
| `state.json` | 260 | 2% |

**结论：记忆的瓶颈不是体积，是检索。** records 只占 3%，换成任何数据库都省不下空间；而 309 条 add 事件的 text 合计 209,605 B（均值 678 B，最长 1,701 B），全量读入约 7–10 万 token，不可行。

## 读命令的实际载荷

`next --json`（6.4 KB）：

- 6 个 ready 任务，每项含 `id/title/role/scope/acceptance/priority/createdAt/ageDays`
- 4 条 attention，`needsUser: false`
- **不含任何 record、历史结论或已完成任务**

`status --json`（39 KB）按字段拆分：

| 字段 | 字节 |
|---|---|
| `taskGates` | 14,599 |
| `next` | 7,749 |
| `attention` | 5,646 |
| `checks` | 3,547 |
| `gates` | 1,477 |
| `leases` | 489 |
| `staleGates` | 175 |
| `tasks` | 86 |

`taskGates` 是 68 条历史 G5 门记录，**随已完成任务数增长**：板子越大，`status` 越贵，而 Agent 真正需要的只有 `attention` 与 `next`。

## 工具面与提示面

| 项 | 规模 |
|---|---|
| MCP 工具数 | 38 |
| `skills/trellis/SKILL.md` | 15,238 B |
| `SPEC.md` | 28,517 B |

## 已观测到的契约失效类别（来自 0.9.47 之前修复的 6 个缺陷）

1. 静默早退：重复 `--state done` 跳过证据门与租约释放（466 条 done 中 225 条无 `task.done` 审计）。
2. 静默破坏：`task edit --scope` 重写整格，吃掉格子里的散文。
3. 错误的失败：`lease release` 对"已释放"报错，且不写审计。
4. 参数歧义：`R-` 前缀不被识别为 id，被当成目录。
5. 误导的错误码：索引陈旧场景报 `RECORD_UNKNOWN`。
6. 静默无效：反引号路径使 scope 授权不到任何文件。

共同形状：**命令报成功或报一个误导性的错，而实际状态没变或变得不是使用者要的**。这类失败不会崩溃，所以能长期存活。

## 更正（2026-12-12，由票据 02 指出并复核）

先前记的「354 条 / 347 resolved / 7 open」是错的。以 `records.jsonl` 为准：**309 add 事件、304 resolved、5 open**。

任务数也曾记错为 950：那是 `^\| T-` 的正则漏掉了 384 行「竖线后有两个空格」的行。以 Trellis 自身解析为准是 **1,411 个任务**。`T-026b`/`T-034b` 是子号，不是重复 id。

另两条复核结果：

- `TASKS.md` 中 **0 个任务**的 `Source` 引用 `RECORD#R-NNN` —— 决策管道只写不读，ask/answer 产出的结论没有任何任务回引。
- 记录正文点名 `T-NNN` 的有 292/309（94.5%），覆盖 404/946 个任务；`fromTask` 字段只有 12/309（3.9%）。**正文点名才是真正可用的 join 键，不是 `fromTask`。**
