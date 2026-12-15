# 03 — 规模、并发与采用成本调研

Type: research
Status: resolved

## Question

大型任务板与多 agent 并行的现实约束是什么？至少覆盖：

- 任务跟踪器在大规模下的做法：Jira/GitHub Projects/Linear/Beads 如何对付上千任务（分页、索引、查询）
- 并发控制：文件锁、lease、git worktree、乐观并发、单写者 vs 服务器；多 agent 并行写代码的已知事故模式
- 上下文与文档规模：上下文窗口限制下 agent 如何读大文档；相关实践（渐进披露、skills、检索）
- 采用成本：类似工具被弃用的常见原因（仪式感、维护负担、与既有工具重复）

回答：以上对 Trellis 的"Markdown 真相源 + 本地文件 + 单写者 + 8 个 gate"意味着什么；给 Trellis 最多 3 条具体建议（带 URL）。

## Answer

调研完成（350 行，含来源与 12 条未证实边界）。核心发现：

1. **千级任务板仍可用但已是全表扫描**：mote `TASKS.md` 4,578,318 B / 1,482 行；`status` 一条命令读整表 **5 次**、`next` **9 次**；每次状态修改整文件重写；无板级 compact。`task list` 默认 200 卡 / 209,897 B（`next` 10 卡 / 10,198 B 的 20 倍）。49.2% 字节来自未识别的"出处"列。
2. **单写者保护的是"根"不是"项目"**：mote 4 个 linked worktree 各带独立 `.trellis`（非 symlink，`.trellis` 被 git 跟踪 1,447 文件）；行数 1,455/1,482、leases 4/6 vs 5、G4 passed vs waived；`t1454` 的 `nextTaskId()` 会生成主干已占用的 T-1472；T-1491 主干 done、worktree in_progress 且持租约。每根各有一把锁，互相看不见。
3. **8 gate 的成本在重批频率**：审计 gate passed 369 次，G3 247 次（全部 human），其中 138/247 发生在 task.added 后 1 分钟内；11-25 后新增 528 任务却无 G3 通过（快照 stale）。G4 通过 9 次后被 waive（38 个 open 任务粗 scope 必重叠；运行时 lease 更准）。G5 只覆盖 68 个任务。四个 profile 都加载 G0–G7。
4. **行业**：Jira/GitHub Projects/Linear 都是热冷分离 + 索引/分页 + 唯一 ID + 服务端写者；GitHub Projects 上限 50k；Beads 明确放弃 Markdown 板转 Dolt SQL（hash ID、embedded 单写者/server 多写者、compaction）。
5. **采用成本**：Thoughtworks Radar 称 SDD "elaborate/opinionated"；Böckeler 的体验与 Eberhardt 的 n=1（2,577 行 Markdown / 3.5 小时审阅 / 约 10x 慢）；CMU/Google 实践研究（选择性使用、规划/审阅成本更高）；ESEM 2026 88,052 PR 未发现规格工件降低缺陷。弃用率直接统计未找到（未证实）。

**3 条建议**：① canonical board root + 全局唯一任务 ID（worktree 仅隔离代码，非 canonical 根默认拒绝）；② G3 重批限定计划形状，G4 计划期 scope 互斥交给运行时 lease，G5/风险与 profile 明确；③ 保留所有行，把已完成行散文压缩成报告指针（不搬第二张表），先处理 49.2% 的"出处"列，并统一 SPEC 与实现的 TASKS digest 语义。

另发现三处文档/契约漂移：lock stale 在 README 20 秒 / SPEC 10 秒 / 代码 20 秒；lane-model 说 `.trellis` 通常未跟踪但 mote 全跟踪；TASKS digest 字段 SPEC 与实现不一致（影响 compaction 是否 triggers stale）。

证据见 [`../research/03-scale-concurrency-adoption.md`](../research/03-scale-concurrency-adoption.md)。
