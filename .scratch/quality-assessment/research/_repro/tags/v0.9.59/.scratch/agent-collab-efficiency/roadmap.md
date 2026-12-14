# 改造路线图（票据 09 草稿）

依据：票据 01–08、10、11 的结论 + 本地实测。约束：零依赖、本地文件、可 diff、可离线。

排序原则：**先消除自相矛盾，再补可达性，再减轮数，最后才动规模。** 因为错误集中在"gate 之前"与"gate 之中"，而不是"gate 之后"——加更多门不解决问题。

---

## P0 自相矛盾清除（半天，纯文案/小改，无协议变更）

| # | 改动 | 修的症状 | 验证（负控制） |
|---|---|---|---|
| P0-1 | 删除 `SPEC.md:297`、`README.md:424` 的 `task decide`；修 CLI 过期子命令清单 | 照文档走撞不存在的命令 | 文档中出现 `task decide` 即测试失败 |
| P0-2 | `skill` 里 `task show --context` 的承诺与实现对齐（要么让人类输出打印 record，要么改 skill 措辞） | 教了 Agent 一个不产出内容的命令 | 跑 `task show` 必须出现 record 行 |
| P0-3 | `status --json` 字段投影：`taskGates` 改计数摘要、去重复 `next`、`attention` 加 `total` 并限流 | status 39 KB → 约 12 KB；JSON 比人类视图更臃肿的设计倒置 | JSON 体积上限测试；attention 超限必有 `total` |
| P0-4 | MCP：3 个只读工具移出 `writeTools`；加 `annotations`；`initialize` 不回显客户端版本；禁用工具用 `isError` 而非 `-32601`；每条描述加 `Use when / Not for (use X)` | 只读服务器看不到记录列表；`task_report` vs `task_reports` 选错 | 只读模式下列出 record_list；annotations 存在性断言 |

**为什么排第一**：这些都是"命令看起来成功了但实际不是你要的"这一类，成本以小时计，且不改变协议语义。

---

## P1 记忆可达性（约 1 周，你最初的痛点）

| # | 改动 | 修的症状 |
|---|---|---|
| P1-1 | `task show` 人类输出打印该任务相关记录（正文点名 + `fromTask` 合并） | 304 条已裁决结论在所有人类视图里不可见 |
| P1-2 | 补 `record show R-NNN` 子命令（现在只有 list/add/resolve） | `unknown record subcommand 'show'` |
| P1-3 | `next` 内联当前任务的 `openRecords` + 相关结论指针（id + 一行，约 0.6 KB/任务） | Agent 在决策点拿不到已定结论，必须额外 1–2 轮 |
| P1-4 | 写入侧自动双向链接：`task finish --gap/--decision` 自动写 `fromTask`；`task add --source` 自动补 `RECORD#` 反向引用 | `fromTask` 只有 12/309（3.9%）；0/1,411 任务回引 `RECORD#`，决策管道只写不读 |
| P1-5 | 按需 `search`：进程内 bigram BM25，不落盘（20.8 ms 建 309 条索引，查询 0.015 ms） | 103 KB 的已裁决结论无法按需检索；中文 unicode61 归零 |
| P1-6 | `record list` 增加 `--status`/`--severity`（已完成）与 `--related <T-NNN>` | 从任务反查结论需要扫全表 |

**硬约束（来自实测）**：不能用 FTS5（Node 20 无 `node:sqlite`；中文 unicode61 失效；trigram 要 ≥3 字）。不用向量（`onnxruntime-node` 307 MB）。不换存储（records 只占磁盘 3%）。

**验证**：`fromTask` 覆盖率从 3.9% 提到 >80%；点名 3 个任务 → 必须打印 3 条；无点名 → 输出 `no related conclusions` 而非静默空。

---

## P2 减少往返轮数（约 1–2 周）

现状 8–9 轮/任务，目标约 4 轮（−55%）。依据：轮数解释成本方差 84%，观测大小只解释 4%。

| # | 改动 | 省 |
|---|---|---|
| P2-1 | `next --context` 吸收 `brief` 的 write/prohibitions；`claim` 返回工作包（read/acceptance/openRecords/reports/lease） | 3–4 轮/任务 |
| P2-2 | `finish` 参数前置校验（先验 `--disposition` 再 spawn 测试） | 1 轮 + 1 次测试 |
| P2-3 | `next` 预计算 `claimable`/`blockers`，避免 claim 被拒后重跑 next | 0.5 轮/批 |
| P2-4 | 响应内联 id 或 `--latest` 选择器（evidence/record/report 三处二段式） | 1 轮/次 |
| P2-5 | `finish` 合并 `report-save` + `worktree remove` | 2 轮/任务 |

**验证**：每项都要同时测成功率——原文明确"不能在不影响成功率的前提下证明轮数可减"。负控制：合并后的命令必须仍能拒绝缺参数的情况。

---

## P3 可观测性（与 P1/P2 并行）

| # | 改动 | 理由 |
|---|---|---|
| P3-1 | `audit`/`evidence` 加 `session_id` | 当前 0/7,204 条事件有 session id，账本无法 join 到会话，重复工作不可归因 |
| P3-2 | 健康度指标：板子字节、单行最大、解析次数、轮数、`fromTask` 覆盖率 | 没有指标就无法证明改造有效 |
| P3-3 | 金丝雀：40 任务/臂判机制；再 300–600/臂整群随机，主终点"未检索的重复结论"，带假注入负控 | 票据 10 的最小可信设计 |

**停止条件**：金丝雀 C 臂违规率 < 5% → 该投资线停止。

---

## P4 规模与性能（P0–P2 之后）

| # | 改动 | 收益 |
|---|---|---|
| P4-1 | 去重 `gateChanges`（一次 status 调 5 次、99 次 readFile）+ `parseTasks` 内容哈希 memo | 580 → ~150 ms（3.9×）；解析次数 = `2 + 10·N` |
| P4-2 | 删除或搬走 `出处` 列（2.14 MB，占 48% 字节，不校验、不进 digest） | 4.41 MB → 2.27 MB，一步 |
| P4-3 | `compact --board` 摘要形态 + 阈值告警（整表 1 MB warn / 8 MB fail；单行 1 KB / 8 KB） | 4.41 → 0.44 MB；status 523 → 154 ms |
| P4-4 | `trellis status` 增加 `--slim` 默认值 | 让 Agent 默认拿到小载荷 |

**顺序**：先去重，再压缩。去重是乘数项，压缩是被乘数项；去重后压缩只剩 20–25% 边际。

---

## 明确不做

| 项 | 理由 |
|---|---|
| 归档到第二张表 | `parseMarkdownTable` 只读第一张表，第二张在协议里等于删除；实测会让 `next` 静默停摆 |
| SQLite / 图 / 向量 | Node 20 无 `node:sqlite` 且 API 在 v26 改名；Kùzu 已归档；向量模型 307 MB |
| 持久 digest 缓存 / 增量 digest | 键要覆盖全部工件字节，漏一个即陈旧；收益仅 36 ms |
| workflow DSL / spec-as-source | Tessl 自己已放弃该路线 |
| 38 个工具立刻合并成 18 个 | 先改描述与归类，观察选择错误率后再动 |
| 重写 G0–G7 | 不是本次范围 |

---

## 需要人类拍板的 5 个决策

1. **报告是否变成规则**：`blocked`/`canceled` 缺报告 `fail`（`done` 先 `warn`）。影响现有项目——升级后 `check` 会开始报错。
2. **MCP 协议版本**：停在 `2025-06-18` 还是升级。
3. **`task_finish` 是否移出 MCP**：它三合一（跑 shell + 记账 + 改状态），是安全面单点。
4. **五个人类专属动作是否移出 MCP**（`init`/`task_answer`/`task_cancel`/`task_recover`/`adr_new`）。
5. **`trellis_` 前缀去留**（建议保留）。

---

## 症状 → 改动对照

| 已观测症状 | 对应改动 |
|---|---|
| 忘记已定结论、重复推导 | P1-1、P1-3、P1-4、P1-5 |
| Agent 出现"奇怪的问题" | P0-1、P0-2、P0-4、P2-2 |
| 命令报成功但状态不对 | P0-3、P0-4（`isError`）、P2-2 |
| 板子越来越大、越来越慢 | P4-1、P4-2、P4-3 |
| 不知道改造有没有效 | P3-1、P3-2、P3-3 |
