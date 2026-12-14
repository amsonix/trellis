# Map: 提高 Trellis 项目与 Agent 的协作效率

## Destination

一份基于一手调研的改造路线图：问题清单、候选方案、优先级与验证方式，供人决策后再实现。本图不含实现。

## Notes

- 对象是 Trellis 的协议与信息架构，不是某个项目的用法。mote 只作为证据来源。
- 调研优先一手材料（官方文档、源码、规范、生产案例）；每条结论带来源链接；不采信二手博客的观点。
- 硬约束：本地文件、无运行时依赖、可 diff、可离线。任何方案必须在此约束下落地。
- 已测事实（mote，2026-12）：`TASKS.md` 4.41 MB / **1,411 个任务**；`status --json` 39 KB（其中 14.6 KB 是随任务数增长的 `taskGates`）；`next --json` 6.4 KB；records 309 条，其中 304 条 resolved；`.trellis/` 共 14.7 MB，但 `records.jsonl` 只占 476 KB（3%），大头是 `evidence/` 5.1 MB 与 `TASKS.md` 4.4 MB。
- **记忆的瓶颈是检索，不是存储**：把 records 换成数据库省不下体积；而 309 条记录的正文合计 209,605 B，全量读入约 7–10 万 token，不可行。
- 中文检索有硬约束：SQLite FTS5 默认 unicode61 把整段中文当一个 token，trigram 分词器要求查询 ≥3 字符；任何"上 FTS5 就有 BM25"的方案必须先解决分词。
- 契约分层：(a) 任务完成契约 (b) Gate 契约 (c) Agent 使用契约。调研重点在 (c)。

## Decisions so far

- [多 Agent 交接的最小可验证产物](issues/05-handoff-artifact.md): 这是 delegation 不是 handoff，关键信息不能只活在消息里；报告须从惯例升级为规则，强制面不对称（blocked/canceled 缺报告 fail，done 先 warn）；头部只放可判定的 outcome/artifacts/next/blockers/evidence，正文 8 KB 超限拒绝不截断。已确认报告当前零强制（checks/tasks 各 0 处提及）。

- [MCP 工具面](issues/07-mcp-tool-surface.md): 38 个工具数量不是瓶颈，5 组混淆对才是（`task_report` vs `task_reports` 最狠）；先加 `Use when / Not for` 描述与 `initialize.instructions`，零调用方改动；合并目标 18 个；人类专属动作（含 `task_answer`）应移出 MCP；返回体需 `structuredContent` + 分页；三个只读工具误放在 `writeTools`。

- [已裁决结论的检索](issues/02-decision-retrieval.md): 双通道——显式引用 join + 注入"id + 一行结论"指针（0.6 KB/任务）；bigram BM25 作按需兜底；不做全量、不做标签、不强制 `--from`。已复核 309/304/5，且 `TASKS.md` 里 0 个任务回引 `RECORD#`，决策管道目前只写不读。"减少重复"在产物层**找不到证据**（记录近重复 1/47,586），只能当假设做 A/B。

- [规格驱动工具的硬机制](issues/06-spec-driven-tools.md): 五个工具都不是文档驱动硬约束，真正挡人的是工具拦截/状态机/CLI 校验器；硬约束分级 L4>L3>L2>L1>L0，L2 的"硬"只在调用后成立（顺序硬、审批软）；应补 `guard write` pre-tool hook（默认 observe）与 acceptance→evidence 覆盖检查；不引入 workflow DSL、spec-as-source。

- [长时程记忆的载体选型](issues/08-memory-substrate.md): 不换载体——`records.jsonl` 保持唯一真源，索引进程内即时构建不落盘（20.8 ms/309 条，查询 0.015 ms）；SQLite 因 Node 20 无该模块且 API 在 v26 改名（DEP0210）而不能做硬依赖；图（Kùzu 已归档）与向量（onnxruntime 307 MB）均破零依赖；bigram BM25 与 FTS5 召回相同，SQLite 只买到代码量。最高杠杆：给更多记录写 `fromTask`（今天仅 12/309）。

- [单次工具返回的上下文预算](issues/01-context-budget.md): 没有阈值只有梯度（10K 警告 / 25K 落盘 / 32K 模型开始塌）；按 token 记账、按字段截断、绝不按行。但第一优先级是**减少轮数**：TurnCost 实测轮数解释成本方差 84%、单次体积只解释 4%。Trellis 读命令硬上限 10K tokens、目标 2K；已核实 `status` 的 JSON 比人类视图多吐 70%（taskGates + 重复 next + 全量 attention）。

- [任务板的规模控制](issues/03-board-scaling.md): 选摘要不选归档——归档会因 `parseMarkdownTable` 只读第一张表而让任务"在协议里等于删除"，并使 next 静默停摆；摘要实测 4.41→0.44 MB、status 523→154 ms 且结构 digest 不变（只 drift 不 stale）。`出处` 列占 48% 字节却不校验、不进 digest，删它一步减半。按字节触发阈值，行数只做护栏。

- [契约最小化](issues/04-contract-minimalism.md): 按"减少往返轮数"重排（TurnCost：轮数解释成本方差 84%，观测大小 4%）；现状 8–9 轮/任务可降到约 4 轮。四处具体冗余：信息分散（brief+status+next+claim+show=5–6 轮）、失败后才告知（finish 先跑测试再拒绝 disposition 缺失）、id 二段式、结束三次仪式。错误集中在 gate 之前与 gate 之中，不在 gate 之后。已核实 `task decide` 仍写在 SPEC/README 但代码已删。

- ["重复工作"是否真实发生](issues/10-duplication-measurement.md): 现象真实但形态是**跨会话的上下文再获取/再验证**，不是重复产物；产物层不可见（置信度 0.90）。账本 7,204 条审计事件无 session id，无法归因。会话层实测：同 episode 完全重复调用 17.8%，跨 episode 首读已读文件 6.8%（其中 34.1% 无新提交）。测量设计分三级：加 session_id → 40 任务/臂金丝雀 → 300–600/臂整群随机，主终点"未检索的重复结论"+ 假注入负控。

- [读命令的重复解析成本](issues/11-read-path-cost.md): 重复单元是 `gateChanges`（一次 status 调 5 次、99 次 readFile），解析次数 = `2 + 10·N`。按请求复用 + 内容哈希 memo 可到 ~150 ms，不用缓存也不用 stat 失效键（mtime/size 可被构造为相同而内容不同）。去重是乘数项，先做；压缩是被乘数项。

- [改造路线图](issues/09-roadmap.md): P0 清除自相矛盾 → P1 记忆可达（`fromTask` 3.9%→>80%，`next` 内联结论）→ P2 减少轮数（8–9→~4）→ P3 可观测（session_id + 金丝雀）→ P4 规模（去重 3.9×、压缩 10×）。五个待决项已确认：报告成规则（blocked fail / done warn）、finish 保留加确认、task_answer 移出 MCP、协议版本先停、前缀保留。

## Not yet specified

- 读路径的重复解析：`status` 一次调用解析整表约 16 次（0.65 s vs 单次 38.9 ms），比压板子更便宜的优化，见票据 11。
- 健康度指标的落点：已定入 P3-2，但"谁来采、采完放哪"未定。
- 已有 347 条 resolved 记录的历史迁移策略：一次性摘要、留在原地、还是只做索引。
- skill 的分发与版本一致性：已加 `skill sync`，但旧项目仍可能跑旧 skill。
- 改造实施后的回归验证：P0–P4 每一阶段都需要一次 mote 侧实测（板子体积、status 延迟、`fromTask` 覆盖率、轮数）。
- 结论形成后，是否需要一次 mote 侧的最小改造试点来验证。

## Out of scope

- 在本次努力内实现代码改动。
- 需要外部服务或运行时依赖的存储（向量数据库服务等）；可在调研中评估，但不作为本协议的落地选项。
- 重写 Trellis 的 gate 模型本身（G0–G7 的顺序与角色）。
