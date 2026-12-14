# 03 — 任务板的规模控制

Type: research
Status: resolved

## Question

任务板应保持多大？面对 950 个任务、4.41 MB 的 `TASKS.md`，应采用归档（done 移出主表）、分片（按里程碑分文件）、还是摘要（只保留未完成 + 索引）？各自的代价是什么：对 gate digest 的影响、对 `next` 准确性的影响、对 git diff 可读性的影响？有无生产工具在同等规模下的做法可供对照？

## Answer

**决策：选「摘要」（compact），不选归档，暂不分片。**

1. **实测收益（mote 副本）**：4.41 MB → 摘要形态 0.442 MB；`parseTasks` 32 → 5.3 ms；`status` 523 → 154 ms；`next` 370 → 90 ms；**结构摘要 SAME → gate 只 `drift` 不 `stale`**；`next` 候选 4 个不变、无新阻断。
2. **归档在本协议里不成立**：done 行移出解析表后 structure CHANGED → stale G3/G4；`TASK_DEPENDENCY_UNKNOWN` 立即 fail；重批 gate 后 `next` 变成 waiting / 0 候选（**静默停摆**）；覆盖率 2/5 → 1/5 且无任何阻断。根因是 `parseMarkdownTable` 只读第一张表（`util.mjs:185-211`）——**第二张表在协议里等于删除**。
3. **分片只买到一半**：digest/next 按字节不变；3.4 KB 的行分片后单行改动仍是 27.1 KB diff；只改善跨片 merge，同片相邻行仍冲突。
4. **diff 定律**：`diff = 2×改动行 + 6×邻行`（git `-U 3`）。4.4 KB 行 → 36.8 KB；162 B 行 → 1.5 KB。
5. **一处纯成本**：`出处` 列占 2.14 MB（48% 字节），不在 `HEADER_ALIASES`、不校验、不进 digest。删或搬它一步就从 4.41 MB 降到 2.27 MB。
6. **阈值（按字节触发，行数只做护栏）**：整表 warn 1 MB / fail 8 MB（1 MB ≈ status 100 ms；8 MB ≈ 1.2 s）；单行 warn 1 KB / fail 8 KB；未完成行数 warn 200 / fail 1000（scope 重叠检查是 O(open²)）；完成占比**不设门槛**——≥50% 且板子 >1 MB 时 `compact` 必划算；总行数护栏 warn 2000 / fail 5000。
7. **生产对照**（均已核一手来源）：Jira 归档保留直链但退出 JQL；Linear 自动归档且要求"可取回才归档"；GitHub Projects 50,000 上限并分活跃/归档两桶；CODEOWNERS 单文件 3 MB 上限。共同形状是**热路径只留当前，历史留可查询的冷桶**——Trellis 的"第二张表"不可查询，所以归档不成立，摘要才是同构做法。
