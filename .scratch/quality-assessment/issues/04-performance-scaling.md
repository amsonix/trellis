# 04 — 性能与规模的实测

Type: research
Status: resolved

## Question

在真实规模（1,400+ 任务、4.4 MB 板子、315 条记录）下，哪些命令的耗时或返回体会随数据线性增长、增长斜率是多少？请测量：`status`/`next`/`task list`/`record list`/`task show`/`search`/`plan coverage` 在 100/1,000/1,400 任务三种规模下的耗时与字节数，指出哪些是 O(n) 且没有分页保护，并给出 1–5 分的扣分点与最陡的那条曲线。
## Answer

**3/5。** 时间斜率为 7–21 ms/MB，7 点拟合 R² 0.97–0.99，`status` 只剩 20 次 readFile——解析缓存与 gateChanges 复用生效。执行态斜率翻 4 倍（78–86 ms/MB），因每个 ready 任务重读账本（1 次 next = 154 MB）；`report` 每 done 任务一次 `git rev-parse`（1,038 次 = 4.2 s）——两者已在 0.9.64 修。**无保护的大载荷**：`next`（exec 905 KB）、`status --json`（exec 1.39 MB，其中 850 KB 是内嵌 next.tasks、451 KB 是 attention）、`plan coverage`（34 KB，无上限）。唯一超线性：`status --json` 在 scope 重叠板上按 active² 增长。人类 vs JSON 差 9–41×。
