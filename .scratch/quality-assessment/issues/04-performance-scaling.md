# 04 — 性能与规模的实测

Type: research
Status: claimed

## Question

在真实规模（1,400+ 任务、4.4 MB 板子、315 条记录）下，哪些命令的耗时或返回体会随数据线性增长、增长斜率是多少？请测量：`status`/`next`/`task list`/`record list`/`task show`/`search`/`plan coverage` 在 100/1,000/1,400 任务三种规模下的耗时与字节数，指出哪些是 O(n) 且没有分页保护，并给出 1–5 分的扣分点与最陡的那条曲线。
