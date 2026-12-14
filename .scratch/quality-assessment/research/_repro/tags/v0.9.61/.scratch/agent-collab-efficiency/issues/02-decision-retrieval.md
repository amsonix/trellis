# 02 — 已裁决结论如何被后续 Agent 检索到

Type: research
Status: resolved

## Question

已 resolved 的决策与缺口，后续 Agent 应通过什么查询面拿到：全量列表、按任务、按关键词、还是自动注入当前任务的相关结论？在 347 条已关闭记录的量级下，哪种方式能在不爆上下文的前提下避免重复推导？业界对"结论回流"（decision log / ADR index / memory retrieval）有哪些可验证做法？

## Answer

**决策：双通道——显式引用 join 为主，注入"id + 一行结论"指针；bigram BM25 只作按需 search 兜底。不做全量通道，不做标签体系，不在写入时强制 `--from`。**

1. **数字修正（已复核）**：mote 实际 **309 条记录 / 304 resolved / 5 open**（615 个事件行）。票据里的 354/347/7 无法从 `records.jsonl` 复现，作废。
2. **全量通道不可行（实测）**：`record list` 全量 518,820 B ≈ 20–31 万 token，装不进 200K 窗口；只看已裁决决策仍有 103,225 B。
3. **真正的 join 键不是 `fromTask`**：只有 12/309（3.9%）有 `fromTask`；而记录正文点名 `T-NNN` 的有 292/309（94.5%），覆盖 404/946 个任务。**`TASKS.md` 里 0 个任务的 `Source` 引用过 `RECORD#R-NNN`**（已复核）——决策管道目前是**只写的**：ask/answer 产出记录，但没有任何任务回引它。
4. **三个已确认缺陷**：`task show --context` 的人类输出一行 record 都不打印（只有 `--json` 才有，且只按 `fromTask` 取）；`skills/trellis/SKILL.md` 第 74 行却教 Agent 用它；`record show R-NNN` 子命令根本不存在（`unknown record subcommand 'show'`）。
5. **中文检索实测（130 任务消融，屏蔽 T-id）**：字符 bigram BM25 70.8%@3 / 76.9%@5 / MRR .642；模拟 unicode61 为 64.6%@3 且纯中文单关键词归零；子串计数 54.6%@3。索引 31 ms、查询 0.03 ms——**不需要 FTS5，也不需要持久化索引**。
6. **方案**：主通道 = 显式引用（`Source`/正文点名）+ 自动注入"id + 一行结论"指针（0.6 KB/任务，全文是 4.7 KB）；兜底 = bigram BM25 的按需 `search`。
7. **重要反证（置信度 0.5）**：在产物层**找不到"重复推导"的痕迹**——记录近重复 1/47,586，任务标题近重复 11/446,985，open gap 与 resolved 的最高相似度 0.23。所以"注入结论能减少重复工作"目前只是假设，必须 A/B 验证，且**主指标不能是"重复记录数"**。
8. 附带三条验收负控：点名 3 个任务 → 必须打印 3 条；无点名 → 必须输出 "no related conclusions"，不得静默空。
