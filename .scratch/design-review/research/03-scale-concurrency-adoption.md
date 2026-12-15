# 03 — 规模、并发与采用成本

- 日期：2026-12-15
- 基线：Trellis v0.9.95（`2cc5e85`）；只读使用现场 `/Users/micoshowtime/Documents/mote/.trellis`（项目名 kinemo）
- 方法：已加载 `research` skill。本会话的 delegation depth 为 1，不能再启动后台 agent，因此由本会话直接检索与复测。外部事实给一手 URL；本地事实给文件/行号或使用现场数据；厂商材料、同行评议研究、预印本、个人体验报告分别标注。找不到证据的地方写“未证实”。
- 相关同轮底稿：[`00-local-inventory.md`](00-local-inventory.md)（本地盘点）、[`02-governance-evidence.md`](02-governance-evidence.md)（治理与 gate 先例）。本票不重复治理理论，重点是规模、并发、采用。

---

## 0. 结论先行

1. **1,482 个任务、4.58 MB 的 Markdown 板在单机上仍然可用，但它已经是一张“每次查询全表扫描”的数据库表。** 在只读副本上，v0.9.95 的 `status` 会在一条命令里读 `TASKS.md` **5 次**，`next` 读 **9 次**（readFile 调用计数）；每次状态修改都会整文件重写（`src/core/tasks.mjs:602-628`）。给 agent 的视图是受控的（`next` 默认 10 个任务、10,198 B），但诊断面不是：`task list` 默认返回 200 张卡、209,897 B，而板子本身 4.58 MB。**把板子当提示词读会进入上下文/context-rot 的高风险区；查询接口才是正确方向。**
2. **“单写者”保护的是一个“根”（`.trellis`），不是一个仓库/项目。** mote 的 4 个 linked worktree（`/private/tmp/t1454-r71`、`t1466-wt`、`t1483-wt`、`t1488-before`）各自带独立的 `.trellis` 目录（不是 symlink；行数 1,455/1,482，leases 4/6 vs 主干 5，G4 在 worktree 为 passed、在主干为 waived）。这是**已在真实使用中发生的多板分叉**，而不只是理论风险：`t1454-r71` 里按现行 `nextTaskId()` 会生成 `T-1472`，而主干已经有 `T-1472`；`T-1491` 在主干是 `done`，在 `t1483-wt` 仍是 `in_progress` 且持租约。每个根有自己的 `.lock`，互相看不见。
3. **8 个 gate 的规模成本不在“数量”，在“重批频率”。** mote 的审计中有 **369 次 gate passed**，其中 G3 占 **247 次**（全部由 `human:amsonix`）；同期 `task.added` 942 次，**138/247** 个 G3 批准发生在某次 task.added 后 1 分钟内，**185/247** 在 1 小时内（时间相关性；未逐事件归因）。自 2026-11-25 最后一次 G3 批准之后，又新增 528 个任务、却没有再批准 G3；快照时 G3 是 stale。按 `SPEC.md:113-116` 与 `SPEC.md:239-245`，普通 task add 会让计划门 stale（follow-up 例外）。这把“板子增长”直接换算成了“人的审批小时”；快照显示流程随后在 G3 stale 状态下继续增长。
4. **G4 的计划期 scope 互斥在 mote 这块真实板上不可满足，已经被 waive；运行时 lease 才是实际起作用的并发控制。** waiver 原话是：38 个 open 任务共享少数文件，粗 scope 下要么在 `crates/mote-core` 撞、要么在 `raster.rs` 撞；“the invariant is a plan-time approximation of a runtime fact”，而 claim 时的 lease 是“strictly better because it is per-moment rather than per-plan”。快照的 `check` 仍报 `T-1485` 与 `T-1496` 共享 `crates/kinemo-cabi/src`。
5. **业界处理千级任务的共同结构是：热/冷分离 + 索引/查询/分页 + 唯一 ID + 明确受控的写者。** Jira、GitHub Projects、Linear 都把冷数据放进可恢复、可链接但退出热查询的归档；Beads 更是明确说它“replaces messy markdown plans”，把任务放进 Dolt SQL，用 hash ID 防多分支冲突，并提供 embedded 单写者 / server 多写者两种模式。Trellis 仍是单表全扫、无冷桶、无查询索引；但“把行挪到第二张表”不可行，因为解析器只看第一段连续表格（`src/core/util.mjs:272-285`）。
6. **采用成本的证据主要指向流程/审阅/维护/重复工具，而不是“Markdown 不可读”。** 对 Spec Kit 的一手复现是 2,577 行 Markdown、3.5 小时人工审阅换 689 行代码，作者报告约 10 倍慢（n=1，个人体验）；Thoughtworks 把 SDD 放在 Assess，并称其工作流“elaborate and opinionated”；CMU/Google 的实践研究说用户是选择性使用，且“greater planning and review costs”；ESEM 2026 对 88,052 个 PR 的研究没有发现规格工件降低缺陷，样本中甚至没有仓库提交 SDD 工具的产物。**没有找到这类工具“弃用率”的直接统计（未证实）**；mote 是一个仍在活跃使用的例子，但它的 gate 使用是选择性的（G4 waiver、G5 一次性批量、G3 长期 stale），更像“与设计不同步”而非弃用。

---

## 1. 方法与现场快照

- 只读测量在 `/tmp/mote-ticket03` 的整目录副本上完成；mote 主目录未修改。
- 主机在测量时 load average 约 56，毫秒级耗时抖动很大，**本票不使用绝对耗时下结论**；只用文件字节数、整表读取次数、输出载荷、lease/审计计数等结构性数字。
- 读取次数用 `fs.readFile` 包装计数，重复 3 次均为 `status=5`、`next=9`。
- 快照时刻约为 2026-12-15 19:46（Asia/Shanghai）；mote 是活项目，之后状态会变。

| 指标 | 快照值 |
|---|---|
| `TASKS.md` | 4,578,318 B、1,482 行、最大 ID `T-1498` |
| 任务状态 | done 1,419、canceled 42、todo 16、in_progress 5 |
| 板列字节 | `出处` 2,251,194 B（49.2%）、Acceptance 1,740,321 B（38%）、Title 5.1%、Verification 2.7% |
| 健康警告 | `BOARD_LARGE`（4.58 MB > 1 MB warn）、`ROW_TOO_LARGE`（最大行 20,893 B > 8 KB fail） |
| `check` 快照 | 8 pass / 42 warn / 17 fail（G0–G3 为 GATE_STALE；另有 T-1485/T-1496 scope overlap；其余见 00 底稿） |
| 审计 | `task.added` 942、`task.claimed` 1,395、`task.taken_over` 108；gate passed 合计 369 |
| gate passed | G0 8、G1 33、G2 2、G3 247、G4 9、G5 70；另有 G4 waived 1 |
| G3 的时间特征 | 全部由 human；138/247 在 task.added 后 1 分钟内；161 次集中在 11-18/19；最后一次 G3 通过 11-25 |
| 最后一次 G3 之后 | task.added 528、followUp 1、digest.refreshed 1、G3 passed 0 |
| G5 | 70 次 passed，全部在 11-03；`state.taskGates` 中有 68 个任务 |
| 活跃 lease | 5 个，均 `executor:main`，创建约 3.2 小时（无自动 TTL） |
| 整表读取 | `status` 5 次、`next` 9 次 |
| CLI 载荷 | `next` 10,198 B（10 任务）、`status` 25,908 B、`task list` 209,897 B（200 卡）、skill 15,623 B |
| 跟踪情况 | `.trellis` 在 mote 被 git 跟踪，共 1,447 个文件；`.lock` 未跟踪 |

**字段级事实**：

- Markdown 是真相源、JSON 是索引（`README.md:26-30`、`SPEC.md:43-57`）；单写者本地文件、无 server、无 SQLite 是明确的设计边界（`README.md:444-451`、`docs/security-model.md:7,44,53`）。
- `status`/`check` 不写，写命令被锁；lock 的 stale 判定在 README 是 20 秒（`README.md:206-209`）、在 SPEC 是 10 秒（`SPEC.md:394-400`）、代码是 20 秒（`src/core/lock.mjs:14`）；这是一处会让人对“何时可抢锁”产生分歧的文档漂移。
- `TASKS.md` 的写入是整文件重写（`src/core/tasks.mjs:602-628` 的 `updateTaskStatus`）；`parseMarkdownTable` 只读第一段连续 `|` 行（`src/core/util.mjs:272-285`）。
- TASKS 的 **structure digest** 当前只含 id/milestone/role/scope/dependsOn/parent/source，不含 title/acceptance/verification（`src/core/gates.mjs:52-94`）；但这与 `SPEC.md:113-114` 的文字（把 title/acceptance/verification 也算入 TASKS digest）不一致。`gateChanges` 只有在 structure 变化时才判 stale，否则判 content drift（`src/core/gates.mjs:138-161`）。这条契约分歧会直接决定“压缩已完成行”是 stale 还是 drift（见建议 3）。
- `task list` 默认页大小 200（`src/core/page.mjs:8,16,64`）；`next` 最多 10（`SPEC.md:432-435`），skill 明确说不能绕过 `next` 去打开板子选任务（`skills/trellis/SKILL.md:162-170`）。

**工作树证据**（只读）：

| 路径 | 是否 `.trellis` 副本 | TASKS 行数 | 活跃 lease 数 | 备注 |
|---|---|---|---|---|
| 主干 `/Users/micoshowtime/Documents/mote` | — | 1,482 | 5 | G4 waived |
| `/private/tmp/t1454-r71` | 是，独立 inode，不是 symlink | 1,455 | 4 | max id T-1471；`nextTaskId` 会返回 T-1472 |
| `/private/tmp/t1483-wt` | 是，独立 inode，不是 symlink | 1,482 | 6 | G4 passed；T-1491 在主干 done、此处 in_progress |
| `/private/tmp/t1466-wt` | 是，独立 inode，不是 symlink | 1,455 | 4 | 与 t1454 同 board 快照 |
| `/private/tmp/t1488-before` | 是，独立 inode，不是 symlink | 1,482 | 6 | 与 t1483 同 board 快照 |

`docs/lane-model.md:35-37` 说“Trellis has no global sequence to protect: tasks and evidence are per-file”，但 `T-NNN` 明明由 `nextTaskId()` 从本板最大编号 +1 生成（`src/core/tasks.mjs:455-461`），而任务都在一个 `TASKS.md` 里；`docs/lane-model.md:43-56` 的 worktree 配方依赖 `.trellis` “usually untracked”，但 mote 的 `.trellis` 完全被跟踪（1,447 文件），所以 worktree 天然带一块旧板。**是否有人真的在这些 worktree 中运行过 Trellis 命令，未证实**；但板子已经分叉是事实，按现有规则，任何误用都会被本根的锁/lease 视为合法。

---

## 2. 千级任务板：Jira / GitHub Projects / Linear / Beads 怎么做

### 2.1 Jira：索引、JQL、归档出热路径，但直链仍可解析

- Atlassian 的 Enterprise 容量建议把 500 万个 issue 作为推荐上限（不含归档），超过后应归档不活跃 issue；官方示例用 `updated <= -104w`（约 24 个月）找不活跃项（[Too many issues](https://confluence.atlassian.com/enterprise/too-many-issues-1402420938.html)）。
- 归档后，issue 变成只读，仅在直链、其他 issue 的提及、Archived issues 页面可见；它会从项目列表、搜索结果、JQL 自动完成、仪表盘、报表、Scrum/Kanban 板和 backlog 中消失，并从索引中移除。每个 issue 连同子任务归档；批量归档默认上限 1,000，REST 可更多（[Archiving an issue](https://confluence.atlassian.com/adminjiraserver/archiving-an-issue-968669980.html)）。
- 检索走 JQL API；Jira Cloud 的旧式 `startAt` 搜索端点已标记 deprecated，当前使用 `/rest/api/3/search/jql`（[Issue search](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/)），并支持 `nextPageToken`/`maxResults` 分页。（Jira 的内部索引实现细节不是公开规范，**未证实**。）
- **可迁移的点**：它敢把冷数据移出热查询，是因为归档后“直接链接/提及/归档页”仍能解析引用。Trellis 的第二张 Markdown 表没有这种解析路径，所以不等价。

### 2.2 GitHub Projects：明确 50,000 上限，archived page 与 active views 分开

- GitHub Projects 的官方上限是 **50,000 items（active views 和 archive page 合计）**；归档项保留自定义字段、可从 Archived items 恢复；也可用内置自动化按 filters 自动归档（[Archiving items](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project)）。
- GitHub 的 REST API 是分页响应：默认 30，`per_page` 最大 100（[REST pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api)）。
- **可迁移的点**：连有数据库/索引的托管产品都要把热视图和归档页分桶并各自/合计设上限；Trellis 的单表没有这种桶。

### 2.3 Linear：归档自动化 + 按需加载 + 不破坏图计算

- Linear 的归档是自动的（无手动归档选项）；已关闭且长时间不活跃才会被自动归档；归档 issue 在 team archive 中按需加载、仍可搜索/恢复。归档周期可配置（[Delete and archive issues](https://linear.app/docs/delete-archive-issues)）。
- 项目归档前要求项目里的 issue 都可归档：“This helps to prevent missing data when looking at a project's graph or other calculations.”（同上）
- API 使用 Relay cursor 分页，默认 50 条（[Pagination](https://linear.app/developers/pagination)）。
- **可迁移的点**：Linear 的归档规则明确把“图/计算完整性”放在前面；Trellis 的依赖图、coverage、next 都从任务行推导，所以不能简单删行/移表。Linear 是否还有更硬的 issue 数上限，本次未找到公开数字，**未证实**。

### 2.4 Beads：同类工具明确放弃 Markdown 板，转向 SQL + 唯一 ID + 双写者模式

- Beads 的 README 第一句就把自己定位为“replaces messy markdown plans with a dependency-aware graph”，它使用 **Dolt（版本控制的 SQL 数据库）**，`bd ready` 做自动 ready 计算；提供 hash-based ID 来避免多 agent/多分支合并冲突；用 compaction 摘要旧 closed 任务以节省 context window；支持 `bd github sync` 与 GitHub Issues 互操作（[Beads README](https://github.com/gastownhall/beads)）。
- 存储模式写得很清楚：默认 embedded 是 **single writer**；`bd init --server` 连接外部 SQL server 以支持 **multiple concurrent writers**（同上）。
- 其 benchmark 文档使用 10K/20K issue 数据集测试 ready、search、cycle detection、CRUD；例如 M2 Pro 上 10K 数据集的 GetReadyWork 典型值 30 ms、Create Issue 2.5 ms（[BENCHMARKS.md](https://github.com/gastownhall/beads/blob/main/BENCHMARKS.md)）。这是特定主机/夹具的厂商基准，不能直接与 Trellis 对比，但说明它把“千级/万级任务”当常态数据规模设计。
- **可迁移的点**：Beads 不是靠“更好的 Markdown 约定”解决并发和规模，而是换了存储/唯一 ID 层。Trellis 选择保留 Markdown 真相源，就必须在“单根本地”边界内解决，而不能把 worktree 当成免费的并行方案。

### 2.5 共同形状对照

| 维度 | Jira | GitHub Projects | Linear | Beads | Trellis v0.9.95 |
|---|---|---|---|---|---|
| 热/冷分离 | 归档出索引，链接仍可用 | active views / archive page，合计 50k | 自动归档，按需加载 | compaction 摘要旧 closed 任务 | 无协议层冷桶；第二张表不被解析 |
| 查询/分页 | JQL + API 分页 | REST/GraphQL 分页 | cursor，默认 50 | SQL 查询 + 命令行过滤 | 每次命令解析整板；CLI 层有 limit |
| 唯一身份 | DB issue key | item + repo issue | issue identifier | hash-based ID | `T-NNN` = 本板 max+1 |
| 并发写者 | 服务器/索引 | 服务端 | 服务端 | embedded 单写者 / server 多写者 | 单根文件锁，无 server |
| 规模信号 | 5M 推荐上限（Enterprise） | 50k hard cap | 未找到公开硬上限（未证实） | 10K/20K benchmark | `BOARD_LARGE` / `ROW_TOO_LARGE` 健康警告 |

**结论**：千级任务本身不是分水岭；真正的分水岭是 **热路径是否可查询、身份是否全局唯一、写者是否被一个明确边界收拢**。Trellis 目前第一项用“命令+limit”部分补上了，第二、三项在 worktree/多分支场景下缺失。

---

## 3. 并发控制

### 3.1 文件锁与单写者：正确，但只覆盖一个根、一台主机

- SQLite 的 WAL 模式明确写着“since there is only one WAL file, there can only be one writer at a time”；并且“WAL does not work over a network filesystem”，所有进程必须在同一台机器上（[SQLite WAL](https://www.sqlite.org/wal.html)）。这不是 SQLite 的缺陷，而是“本地文件 + 单写者”这一类设计的固有边界。
- Trellis 用 `.trellis/.lock` 做跨进程、可重入锁；锁文件用独占创建，心跳刷新 mtime，stale 后检查 pid 是否存活（`src/core/lock.mjs:13-59`）。这能在同一根的多个进程之间串行化读改写。`SPEC` 也明确说它是 advisory：不跑 guard 的写者、直接改文件的人不受约束，它不是内核锁/安全边界（`SPEC.md:469-470`）。
- 对多 agent 同机、同根的运行，这个设计是合理的；对 worktree/多根、多机它无效（NFS 上的行为未声明，未证实），而且失败是**静默**的（每个根都认为自己合法）。mote 的 worktree 分叉就是这个后果。
- 文件锁的 advisory 性质在 POSIX 传统里也是常态；`flock(2)` 定义的锁只对协作进程生效（[flock(2)](https://man7.org/linux/man-pages/man2/flock.2.html)）。和 Trellis 一样：选择本地文件锁，就必须先把“谁可以写哪个根”做成显式规则。

### 3.2 lease、worktree：隔离的是文件，不是共享账本

- Trellis 的 lease 记录 task/actor/domains；claim 时冲突拒绝；`task finish` 释放；无自动 TTL，`lease reap --older-than ... --by human:...` 是人工恢复路径（`SPEC.md:449-470`）。设计解释是“silently stealing a live lease is worse than making a human decide”（`docs/lane-model.md:83-85` 的同节说明）。mote 快照里 5 个活跃 lease 已持续约 3.2 小时，正说明这一点：没有 TTL 时，“死亡/卡住”的判别只能靠人。
- 对照 Kubernetes 的 Lease：它用 `leaseDurationSeconds`、`renewTime` 和带 holder 的续约来表示归属，过期后可被回收/接管（[Leases](https://kubernetes.io/docs/concepts/architecture/leases/)）。Trellis 选择“不自动抢”，这是明确的权衡，不是实现遗漏；但它把孤儿 agent 的恢复变成了人工队列。
- git worktree 是一个仓库挂多个工作树、共享 refs；`git worktree lock` 是防止 prune/move/delete 的管理锁，不是文件写锁；官方还提醒“Multiple checkout in general is still experimental”，不建议对 superproject 做多 checkout（[git-worktree](https://git-scm.com/docs/git-worktree)）。
- Claude Code 现在是 worktree 的一手用户：官方文档说每个 session 一个 worktree，“separate copy of the files”使编辑不互相碰撞；子代理也能用 worktree 隔离编辑（[Run parallel sessions with worktrees](https://code.claude.com/docs/en/worktrees)）。但同一份文档系统也承认：**“Two teammates editing the same file leads to overwrites”**，要按文件所有权切分；agent teams 的共享任务认领用文件锁避免抢同一任务，并明说 agent teams 是实验性的、协调开销和 token 消耗显著（[Orchestrate teams](https://code.claude.com/docs/en/agent-teams)）。
- 结论：worktree **隔离不了 Trellis 的板子**。代码在 worktree 中隔离，Trellis 板子必须仍在唯一的主根；否则像 mote 一样，lease、gate 状态、状态列都会出现“同名不同世界”。lane-model 的 symlink/`--dir` 菜谱是对的，但只是操作建议，没有协议层的强制/检测；而且当 `.trellis` 被跟踪时，菜谱里的 `ln -s "$MAIN/.trellis" .trellis` 会因目标已存在而失败（`docs/lane-model.md:43-56`）。

### 3.3 乐观并发与“单写者 vs 服务器”

- 经典乐观并发是写入时带版本/校验条件、冲突则失败重试。HTTP 的标准形状是条件请求 `If-Match`（[RFC 9110 §13.1.1](https://www.rfc-editor.org/rfc/rfc9110#name-if-match)）；MAS 研究也把 optimistic validation 与 pessimistic locking 作为两种基本策略（后果分别是重试浪费与阻塞/死锁）。
- Trellis 的 gate digest 是对“批准时的产物”的乐观内容校验（`SPEC.md:99-116`），不是对“本次写入基于哪个版本”的 CAS。单根内，`.lock` + 原子重命名让读改写串行；多根/多机时，没有跨根的版本比较，也没有“两个副本合并后 lease/task 身份冲突”的检测。`T-NNN` 的 max+1 就是一个可构造的冲突源（本节 3.2 与 §0 第 2 点）。
- Beads 把两种选择显式化：embedded 单写者（本地快路径）或 server 多写者（像数据库一样协调）。Jira/GitHub Projects/Linear 全部是服务端。Trellis 在 README 里也明确说“Not a multi-user server; use a shared store only after the single-writer design is tested”（`README.md:444-451`）。**这不是缺陷，而是范围声明**；问题是当前 worktree 路径让用户可以在不知情的情况下创建多个“单写者”。

### 3.4 多 agent 并行的已知事故模式

- ICML 2026 的 position paper 把很多“协调/沟通失败”重新表述为并发控制问题：并发读改写共享状态、LLM 推理窗口长，导致 stale reads、lost updates、inconsistent outcomes；它引用的 MAS 基准失败率为 41%–86.7%，并区分 pessimistic locking（长时间推理会阻塞别人）与 optimistic validation（冲突后浪费推理）（[Position paper](https://proceedings.mlr.press/v306/yang26dy.html)、[arXiv 全文](https://arxiv.org/html/2608.18092)）。该文还列举了 coding MAS 的具体例子：一个 agent 读 `utils.py` 后基于旧接口改 `main.py`，另一个 agent 同时把 `f_A` 改名为 `func_A`，最终系统处于“各自都对、合起来坏”的状态；两个 agent 改同一文件不同函数时，后来的写回会静默覆盖先前的修改。
- Cognition 的产品视角文章更强调“冲突的隐式决定”：并行子代理各自形成假设，最后聚合者只能收拾不一致；他们主张默认用共享完整上下文的单线程 agent（[Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)）。这是厂商 blog 而非同行评议研究，但与 Claude Code 对同文件覆盖、协调开销的官方提醒一致。
- 行业并没有放弃并行，而是把代价移到隔离与合并：worktree 隔离、子代理隔离、合并时校验。ICML 论文引用的 CAID 结果（隔离分支 + merge-time validation 63.3% vs 未隔离 55.5%，单 agent 57.2%）说明隔离能改善但不能消除代价；它批评只把冲突检测推到合并时，因为那时推理已经花掉（[arXiv](https://arxiv.org/html/2608.18092)）。Claude Code 的 worktree 文档也承认 worktree 不会自动解决合并/所有权问题，只是让文件编辑不互相碰撞。
- 对 Trellis 的直接含义：**代码可以在 worktree 隔离，板子不行。** 板子分叉会制造任务身份冲突、重复认领、gate 状态不一致；而这些恰好是上面几种事故模式在“控制面”的版本。

---

## 4. 上下文与文档规模

### 4.1 上下文窗口不是免费的

- Anthropic 的官方上下文文档说明：当前模型上下文窗口为 200K 或 1M tokens（按模型）；但“more context isn’t automatically better”，随着 token 数增长，准确率和召回率下降，即 context rot（[Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows)）。
- Chroma 的 Context Rot 技术报告对 18 个模型做了控制实验，发现即使任务本身不变，输入越长性能越退化；且语义相似度、干扰项、文本结构都会影响（[Context Rot](https://research.trychroma.com/context-rot)）。
- “Lost in the Middle” 早就指出：相关信息位于长上下文中间时，模型表现显著下降，即使显式长上下文的模型也一样（[Liu et al., TACL 2024](https://aclanthology.org/2024.tacl-1.9/)）。
- 所以“等模型窗口变成 1M/10M 再把整个 `TASKS.md` 塞进去”不是可靠方案。即使未来窗口能容纳 4.58 MB 的板子，也不等于模型能稳定使用它；确切 token 数本轮未测（未证实）。

### 4.2 渐进披露与 skills 已经是正确的接口

- Agent Skills 的官方机制是三级渐进披露：Level 1 元数据（约 100 tokens/Skill，永远加载）→ Level 2 `SKILL.md` 正文（被触发时，少于 5k tokens）→ Level 3 资源/脚本（按需读取）（[Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)）。
- Trellis 的 skill 只有 15,623 B，且不包含板子；它明确要求只从 `next` 领取任务，claim 失败后重跑 `next` 而不是去读板子（`skills/trellis/SKILL.md:162-170`）。这与渐进披露的方向一致。
- 当前面向 agent 的载荷也基本受控：`next` 默认 10 条/10,198 B、`status` 25,908 B、`brief` 5,764 B；但 `task list` 的默认页是 200 条/209,897 B（`src/core/page.mjs:8`），板子全量 4.58 MB。**`task list` 默认页（210 KB）是 `next`（10 KB）的约 20 倍，整板（4.58 MB）约为 450 倍**；skill 的规则是对的，但 CLI 的默认值仍会给误用留出很大的坑。

### 4.3 行业做法：冷数据不进入 agent/UI 的即时上下文

- Jira/Linear 的归档使冷数据退出搜索/视图，改为直链或按需加载；GitHub Projects 用归档页控制热视图；Beads 用 compaction 摘要旧 closed 任务以节省 context window（见 §2 的来源）。这些都在承认：**历史需要保留，但不该默认进入当前工作集**。
- Trellis 的设计已经用 `next`（候选集）而不是“读整板”来避免这个陷阱；问题转移到“板子本身太大”与“gate digest 让板子增长有额外成本”。所以下一步不是“让 agent 少看板”（基本已做到），而是“让板子作为数据源保持小/可查询/可压缩”。

---

## 5. 采用成本：仪式感、维护负担、重复既有工具

### 5.1 仪式感/审阅负担

- Thoughtworks 的 Radar 将 SDD 放在 Assess（2025-11），描述是“workflows remain elaborate and opinionated”，有些工具生成“lengthy spec files that are hard to review”，并说“We may be relearning a bitter lesson — that handcrafting detailed rules for AI ultimately doesn’t scale”（[Technology Radar](https://www.thoughtworks.com/en-ca/radar/techniques/spec-driven-development)）。
- Böckeler 的一手试用心得：一个小的 bug fix 被 Kiro 变成 4 个 user story、16 条 acceptance criteria；Spec Kit 生成大量重复、冗长的 Markdown，作者明说“I’d rather review code than all these markdown files”，并担心 elaborate workflow 造成 review overload 与“false sense of control”（[Understanding SDD](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)）。
- Eberhardt 的 Spec Kit 复现（一个约 1,000 行规模的功能）：总计 33.5 分钟 agent 执行、2,577 行 Markdown、689 行代码、3.5 小时人工审阅；他的常规迭代方式是 8 分钟 agent、1,000 行代码、15 分钟 code review，并报告“roughly ten times faster”、没有看到代码质量收益（[Putting Spec Kit Through Its Paces](https://blog.scottlogic.com/2025/11/26/putting-spec-kit-through-its-paces-radical-idea-or-reinvented-waterfall.html)）。这是 n=1、单个功能的体验报告，不是受控研究；但它对“人类审阅成本”的暴露是有用的。
- CMU/Google 等的实践研究（154 条 Reddit 讨论、21 位从业者访谈、266 个仓库、470,795 个 spec 文件 / 73,030 个仓库）发现：从业者认可 spec 应表达意图，但普遍把实现细节也写进去、**选择性地使用**、主要用于新功能；他们报告了更可靠的 agent 行为和**更高的规划/审阅成本**；实现细节使 spec 容易腐烂；团队收益可能依赖 SDD 成为共享流程（[Spec-Driven Development as Prescribed and as Practiced](https://arxiv.org/html/2608.25202v5)，预印本，2026-11）。
- 这些不是“gate 一定无效”的证据；它们说明：**在固定审阅能力下增加门/工件，边际收益会被审阅负担吞掉。**

### 5.2 维护负担

- SDD 实践研究报告 spec 会因为实现细节而 decay，且 spec–code 检查主要在变更完成时而非持续进行（[arXiv](https://arxiv.org/html/2608.25202v5)）。这和 Trellis 的“批准时 digest、之后 stale”是同一类时间结构问题。
- 过程债务的实证研究把“流程/工具本身造成的额外工作、信息在工具间复制、维护代价”列为 process debt 的风险，并提出用 debt 隐喻管理它（[Process Debt](https://onlinelibrary.wiley.com/doi/full/10.1002/smr.70017)）。
- GitLab 的厂商调查声称 64% 的 DevSecOps 从业者希望整合膨胀的工具链（[GitLab research](https://about.gitlab.com/the-source/platform/devops-teams-want-to-shake-off-diy-toolchains-a-platform-is-the-answer/)；厂商材料，非同行评议）。
- 本地证据非常具体：同一个 lock stale 规则在 README 是 20 秒、SPEC 是 10 秒、代码是 20 秒；lane-model 说没有全局编号、`.trellis` 通常未跟踪，而代码有全局 `T-NNN` 且 mote 跟踪 `.trellis`；SPEC 的 TASKS digest 字段与实现的 structure digest 不一致（`README.md:208`、`SPEC.md:400`、`src/core/lock.mjs:14`、`docs/lane-model.md:35-37,52-56`、`SPEC.md:113-114`、`src/core/gates.mjs:52-94`）。**规则同时存在于 README、SPEC、实现、skill 里，维护负担就是这些不一致。**
- mote 的“gate 重批债”：任务行持续增加，G3 需要人重批；实际在 11-25 后没有再同步，528 个新任务与 stale G3 并存。对用户而言，这比“Markdown 好不好写”更直接地消耗采用意愿。

### 5.3 重复既有工具

- 任务跟踪本身已经有 Jira/GitHub Projects/Linear/GitHub Issues；Trellis 再加一个固定在 `.trellis/docs/TASKS.md` 的板子，如果没有明确的取代/同步策略，团队就要在既有 tracker 和 Trellis 之间双重录入。Beads 选择了与 GitHub Issues 同步（pull/push）的路线（[Beads README](https://github.com/gastownhall/beads)）；Trellis v0.9.95 有 A2A 导出（`README.md:243-257,272-286`）、Spec Kit 捕获桥（`examples/spec-kit/`）和 `task add --from`，但没有 GitHub/Jira/Linear 的双向同步。
- Trellis 自己也说它“不是 code review、CI 或产品决策的替代品”（`README.md:444-451`）；这使其更像现有流程之上的一层，而不是替代品。作为“第二层”，它必须让增量价值（证据 + lease + gate）明显超过双份维护成本；否则团队会把它当作又一个要维护的状态机。
- 研究支持“共享流程”是团队收益的前提（[CMU/Google 研究](https://arxiv.org/html/2608.25202v5)）；如果只有 agent 单方面写 gate/证据，而人类团队仍用 Jira，那么协议会变成局部工具，难以扩散。

### 5.4 同类工具被弃用的直接统计

没有找到“Trellis 类 agent 任务/流程工具有多少被弃用”的直接、可比较的统计（**未证实**）。现有的证据链是：采用摩擦（审阅/流程）、维护负担（规格腐烂、工具链维护）、重复（既有 tracker 已存在）三类。不应把“有批评文章”等同于“弃用率高”。

---

## 6. 对 Trellis 的现实约束：四个设计点逐一落地

| 设计点 | 它带来的好处 | 千级/多 agent 下的现实约束 | 判断 |
|---|---|---|---|
| **Markdown 真相源** | 人类可读、可 diff、可 review、可在 git 中审计；无数据库运维 | `status`/`next` 分别整板读 5/9 次；每次状态变更整文件重写；没有索引；第二张表不被解析；TASKS structure digest 让新增行触发计划门重批；约一半字节来自未识别的 `出处` 列（49.2%），协议既不验证也不治理它 | 保留方向，但要让“板子”成为人类索引 + agent 按需查询的数据源；冷数据不能只在第二张表 |
| **本地文件** | 零依赖、离线和单机速度好；适合单机 agent 循环 | 锁/租约只在同一根、同一主机可见；`git worktree` 会复制 `.trellis`；git 跟踪状态/审计/lease/records 账本使分叉成为默认可能；网络文件系统不适合 SQLite 式单写者（Trellis 未声明支持，**未证实**其 NFS 行为） | 本地单写者是合法范围，但“根”必须被显式化为唯一写者边界 |
| **单写者** | 避免同根写丢失；多 agent 通过在 claim/evidence 上排队共享一个板；证据按任务分片降低争用 | 1,395 次 claim/108 次 takeover/5 个活跃 lease 说明它已被多 agent 使用；但每个副本都有自己的“单写者”；`T-NNN` 是本地 max+1；lease 无 TTL、恢复靠人；不跨主机 | “单写者”应被解释为“单个板状态 + 单一 canonical root”，不是“单一 agent”；多根是多个写者 |
| **8 个 gate** | 强制人类对范围/计划/发布负责，证据链可审计；G4 检查写域、G3 检查计划完整；不自我批准 | gate 不随任务数线性增加，但 G3 重批随新增任务增加；真实使用 247 次 G3 人工重批、G4 因不可满足而 waiver、G5 只在一次批量里被用于 68 个任务；4 个 profile 都含全部 8 gate | 保留少数关键 gate，但要让**频率**匹配不可逆决策；计划期 scope 互斥交给运行时 lease |

补充：

- **agent 接口不是薄弱环节**：`next` 的候选集、skills 的渐进披露、guard/lease、审计都符合“把状态放在文件系统、按需读取”的方向。不要为了 context 把板子塞进 skill 或 prompt。
- **“8 个 gate”不是每个任务都要过 8 次**：G5 是 per-task 审查，不是项目门（也不是 done 的前置条件），项目门只有 7 个（G0–G4、G6、G7）；但 G3/G4 的 digest 包含任务结构，所以“任务增长”会转换成“计划门重批”。这是实际成本来源，而非 gate 字面数量。
- **真正的多 agent 需求**不是“更多并行”，而是“在共享账本上可判定谁现在拥有哪个写域、哪个 gate 状态是有效的、任务身份不冲突”。Trellis 的 lease 和 gate 是对的方向；缺口在跨根/跨副本的边界与 ID 分配，以及把人类审阅从行级增长中解耦。

---

## 7. 给 Trellis 的三条建议

### 建议 1（最高优先级，并发正确性）：把 `canonical board root` 做成协议不变量；把任务 ID 的分配放到这个根上

**做什么**

1. 每个 mutating 命令（claim/finish/add/edit/gate/lease）先解析 canonical root：如果当前 `.trellis` 位于 linked worktree、或与主 checkout 的 `.trellis` 不是同一份（文件身份/board id），默认拒绝并给出 `BOARD_NOT_CANONICAL`；只允许显式 `--dir <main>` / `TRELLIS_BOARD_ROOT`。检测可用 `git rev-parse --git-common-dir` + 根路径/文件身份；写入一个 board id/UUID 也可以让“这是不是一个副本”变成可比较的事实。
2. 更新 `docs/lane-model.md` 与 skill：worktree 仅隔离代码，Trellis 板必须指向主根；删除“`.trellis` 通常 untracked”这种与真实使用相反的假设，给出 tracked `.trellis` 下的正确做法（不要 `ln -s` 到已存在目录；要求 `--dir main`）。
3. 改变 ID 分配：要么只在 canonical root 上分配 `T-NNN`（worktree 里的 agent 通过 `--dir`），要么使用不依赖整板最大值的全局唯一 ID（Beads 的 hash ID 是现成先例）；至少要在 `task add` 前检测本地板与 canonical root 的 ID 冲突并拒绝。
4. 不建议现在加 server/数据库；如果未来要跨机，应作为独立的 storage mode，而不是在文件锁上叠补丁。Beads 的 embedded/server 双模式就是这种边界。

**为什么**：mote 的 worktree 已经证明分叉不是假想：board 内容和 gate/lease 状态都不同；`t1454-r71` 的 `nextTaskId()` 会生成主干已占用的 `T-1472`。Trellis 的 SECURITY/README 明确说单写者是本地单写者的范围，这个建议只是把这个范围变成可检测/可执行的规则，而不是扩大范围。

**可观察的验证**：两个 worktree 并发做 `task add`/`claim`，必须得到“拒绝非 canonical 根”或“一个根下的 `LEASE_CONFLICT`”，不得生成重复 ID；在不指定 `--dir` 时 worktree 命令必须失败；修复后 mote 这类目录中不应再出现“看起来可用的第二块板”。

**来源**：Beads 的 hash ID、embedded/server 模式（[README](https://github.com/gastownhall/beads)）；git worktree 的共享 refs/“worktree lock 不是写锁”（[git-worktree](https://git-scm.com/docs/git-worktree)）；Claude Code 对同文件覆盖的文件所有权要求（[agent teams](https://code.claude.com/docs/en/agent-teams)）；MAS 并发控制（[ICML position](https://proceedings.mlr.press/v306/yang26dy.html)）；“单写者/本地根”范围（`README.md:444-451`、`docs/security-model.md:7,53`）。

### 建议 2（采用成本，兼并发语义）：让 gate 的频率跟随不可逆决策，而不是板子行数；把 G4 的计划期 scope 互斥交给运行时 lease

**做什么**

1. **G3（Plan）**：把 human 重批的触发限定在计划形状——里程碑、exit criteria、验收/验证政策、scope 总体边界；对“在已批准里程碑内新增任务”采用一个明确路径（例如由 coordinator 批准入板、G3 不因此 stale，或要求 G3 只在里程碑边界重批）。新增任务仍必须通过 acceptance/verification、依赖、scope 验证。**这不需要删掉 G3**；它把“人类对未来计划的判断”与“执行期任务清单的增补”分开。
2. **G4（Ready）**：把并发任务共享写域从硬阻断降为警告，或在 claim 时做 lease 检查。保留 DAG/非法值/未知依赖/循环检查。G4 可以变成“可执行性”门，真正的写域排斥由运行时 lease + guard 负责；否则就会遇到 mote 的 38 个 open 任务、粗 scope 重叠的不可满足情形（运行时 `--paths` 已经能收窄）。
3. **G5 与 profile**：明确 G5 是否强制、按风险还是抽查；如果 8 个 gate 全部被所有 profile 加载（`src/core/profiles.mjs` 四项全是 G0–G7），那么“采用 8 gate”是实际成本。提供真正的 gate profile（或一个更轻量的默认配置），让 G5 只在需要 reviewer 的任务上出现；G0–G4/G6/G7 的人类职责可以保留。
4. 增加一个采用指标：`gate approvals / 100 task adds`、stale gate 的存活时长、G4 waiver 比例、G5 覆盖率；把“审批债”显性化，而不是让它在 247 条 G3 事件里自然增长。

**为什么**：mote 已经用真实数据演示了两种失败模式：要么人类做 247 次 G3 重批（其中 138 次在 task.added 后 1 分钟内），要么从 11-25 后不再重批、让 G3 stale 同时继续新增 528 个任务。8 gate 的设计目标（防错、授权、证据）不需要“每次新增任务都审一次”来实现。 Thoughtworks 的 Radar、Böckeler/Eberhardt 的体验、CMU 的实践研究、ESEM 2026 的 null result 都指向：流程/规格的固定成本必须与风险相称。

**可观察的验证**：G3 重批/100 次 task add 显著下降；G4 waiver 数为 0 或在理由中明确“运行时 lease 替代”；G5 有清晰且可测量的覆盖率；不再需要在没有审批的情况下长期积累 stale G3；发布门 G6/G7 仍在且能 fail。

**来源**：Thoughtworks Radar（[elaborate/opinionated](https://www.thoughtworks.com/en-ca/radar/techniques/spec-driven-development)）；Böckeler（[review overload / false control](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)）；Eberhardt（[2,577 行 Markdown / 3.5 小时审阅](https://blog.scottlogic.com/2025/11/26/putting-spec-kit-through-its-paces-radical-idea-or-reinvented-waterfall.html)）；SDD 实践研究（[选择性使用、规划/审阅成本](https://arxiv.org/html/2608.25202v5)）；ESEM 2026（[88,052 PR 的 null result](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.84)）；本地 waiver 与审计数据（§1）。

### 建议 3（数据规模，低风险）：把 `TASKS.md` 做成“所有任务仍可查的索引”；已完成行的散文压缩成指针；不要将其归档到第二张表

**做什么**

1. 先把 mote 的 49.2% 字节问题处理掉：`出处` 不是 `HEADER_ALIASES` 里的列（`src/core/tasks.mjs:35-52`），也不进 TASKS 的 digest 字段投影；它占了 2.25 MB。把这类未识别列搬进报告；若确实是 provenance，再按 Source 格式改成受支持的 `source` 并在 digest/check 中校验；`trellis board strip --column <name>` 已经提供了移除路径，但应有明确迁移和内容保留策略。
2. 实现板级 compaction（当前 `trellis compact` 只处理 evidence/audit，`README.md:234-241`）：**保留所有行与图字段（id/milestone/role/scope/dependsOn/parent/source）**；已完成行的 Title 截断、Acceptance/Verification 指向 `.trellis/reports/`；未完成行保留完整验收文本；不要搬到第二张表（解析器只看第一段表，`src/core/util.mjs:272-285`），否则依赖/coverage/next 会静默丢失（Linear 的项目归档规则也是为了防止图计算缺数据）。
3. 让已存在的预算提示有行动路径：v0.9.95 已经在 status attention 中报 `BOARD_LARGE`（1 MB warn、8 MB fail）与 `ROW_TOO_LARGE`（1 KB/8 KB），但仅是健康警告；给 `compact --board` 一个命令/流程入口，并考虑把 `task list` 的默认页从 200 卡降到几十卡（`next` 10 条是正确默认；`task list` 是诊断而非选择输入）。 
4. 先明确 digest 契约：`SPEC.md:113-114` 与当前 `src/core/gates.mjs:52-94` 对 title/acceptance/verification 的归属不一致；如果按 SPEC 文字把散文算作 structure，那么任何 compaction 都会 stale；如果按实现，则只会 content drift。建议在实现与 SPEC 中统一为“图字段决定 stale，散文变化只报告 drift”（与 00/上一轮板子研究的方向一致），否则建议 3 的收益会被一次性重批吃掉。

**为什么**：mote 有 1,419 个 done 行，却还有 1,482 行、4.58 MB；`status`/`next` 分别读整板 5/9 次，最大行 20.9 KB；`task list` 默认页就 210 KB。Jira/GitHub Projects/Linear 都通过归档/查询把历史留在可恢复但不进热路径的地方；Beads 用 compaction 把旧 closed 任务摘要掉。Trellis 需要历史保留以维持依赖图和 coverage（所以不能归档/删行），但不需要把历史散文每次读入、每次放进 context。**这也对齐上下文研究：4.58 MB 不可安全地整体放进窗口，而 `next` 的 10 条已经证明“查询而非全文”是可行方向。**

**可观察的验证**：compaction 后，`parseTasks` 返回的图字段/依赖/coverage/ready 集合不变；板子字节下降到 1 MB 以下（上一轮对 v0.9.47 的同构实验是 4.41 MB → 0.442 MB，见[上一轮板子研究](../../agent-collab-efficiency/research/03-board-scaling.md)，需在 v0.9.95 复测）；`BOARD_LARGE` 消失/下降；`status`/`next` 的整表读取字节和读取次数下降；gate 只产生预期的 drift，不产生新的 stale（除非明确重批）；`task list` 默认载荷显著降低。

**来源**：Jira 归档仍保留直链/归档页但退出搜索索引（[archiving](https://confluence.atlassian.com/adminjiraserver/archiving-an-issue-968669980.html)、[too many issues](https://confluence.atlassian.com/enterprise/too-many-issues-1402420938.html)）；GitHub Projects 50k、archive page（[docs](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project)）；Linear 自动归档、按需加载、项目归档保护图计算（[docs](https://linear.app/docs/delete-archive-issues)）；Beads compaction 与 10K benchmark（[README](https://github.com/gastownhall/beads)、[benchmarks](https://github.com/gastownhall/beads/blob/main/BENCHMARKS.md)）；上下文规模（[context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows)、[context rot](https://research.trychroma.com/context-rot)、[Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)）。

---

## 8. 未证实 / 证据缺口

1. **弃用率**：没有找到 Trellis 类 agent 流程/任务工具的弃用率直接统计；文中的采用摩擦来自产品文档、访谈/研究和体验报告，不是弃用率。
2. **Linear 硬上限**：没有找到公开的 issue 数量硬上限（只有归档/分页文档）；“Linear 对千级任务的处理”只能从归档与 API 分页推断。
3. **Jira/GitHub/Linear 内部索引实现**：不可见；只能引用产品文档描述的搜索/归档/分页行为。
4. **mote 的 stale G3 是刻意延后还是流程失配**：未证实；528 个新增任务、G3 自 11-25 未再批、快照为 stale 是事实，意图需要项目所有者确认。
5. **worktree 中是否实际使用过本地的 `.trellis`**：板子分叉/ID 冲突/lease 差异是事实；是否有人在这些目录以本地根运行过 Trellis 命令，未证实。
6. **Trellis gate 是否真的降低缺陷率**：没有直接实证；ESEM 2026 研究的是 SDD 规格工件，不是 Trellis gate，不能直接外推。
7. **4.58 MB 板子的 token 数、`task list` 200 卡的精确 token 数**：未用 tokenizer 测量；只报告了字节和文档给出的上下文窗口/context rot。
8. **本机绝对耗时**：测量主机 load average 很高；未把毫秒值作为结论；读取次数与载荷字节可复现，但速度需在静载环境复测。
9. **多写者/多根并发的端到端吞吐**：没有跑多进程压测；mote 的 claim/takeover/lease 记录是使用事实，不等于并发正确性已测试。
10. **Beads 在 >20K 任务、或 server 多写者下的真实行为**：README/BENCHMARKS 提供 10K/20K 基准与模式说明；未独立复现。
11. **GitLab 调查**是厂商调查，非同行评议；其 64% 结论只用作“工具链整合压力”的背景。
12. **Eberhardt 的 ~10x、Böckeler 的尝试**是个人体验（n=1/少量功能），不是普遍化性能数字。

---

## 9. 来源

### 一手产品/标准文档

- Jira： [Too many issues](https://confluence.atlassian.com/enterprise/too-many-issues-1402420938.html)；[Archiving an issue](https://confluence.atlassian.com/adminjiraserver/archiving-an-issue-968669980.html)；[Issue search API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/)
- GitHub： [Archiving items from your project（50,000 上限）](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project)；[Using pagination in the REST API](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api)
- Linear： [Delete and archive issues](https://linear.app/docs/delete-archive-issues)；[Pagination](https://linear.app/developers/pagination)
- Beads： [README](https://github.com/gastownhall/beads)；[BENCHMARKS.md](https://github.com/gastownhall/beads/blob/main/BENCHMARKS.md)
- 并发： [SQLite WAL](https://www.sqlite.org/wal.html)；[git-worktree](https://git-scm.com/docs/git-worktree)；[flock(2)](https://man7.org/linux/man-pages/man2/flock.2.html)；[Kubernetes Leases](https://kubernetes.io/docs/concepts/architecture/leases/)；[RFC 9110 If-Match](https://www.rfc-editor.org/rfc/rfc9110#name-if-match)
- Agent 并行： [Claude Code worktrees](https://code.claude.com/docs/en/worktrees)；[Claude Code agent teams](https://code.claude.com/docs/en/agent-teams)；[Cognition, Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)
- 上下文： [Anthropic Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows)；[Anthropic Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)；[Chroma Context Rot](https://research.trychroma.com/context-rot)；[Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/)

### 同行评议研究与预印本

- ICML 2026 position paper（并发控制）：[PMLR](https://proceedings.mlr.press/v306/yang26dy.html)；[arXiv 全文](https://arxiv.org/html/2608.18092)
- Specification Artifacts in Open-Source Pull Request Workflows Do Not Reduce Defects（ESEM 2026）：[Dagstuhl](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.84)
- Spec-Driven Development as Prescribed and as Practiced（预印本）：[arXiv](https://arxiv.org/html/2608.25202v5)
- Process Debt: Definition, Risks, and Management：[Wiley](https://onlinelibrary.wiley.com/doi/full/10.1002/smr.70017)

### 行业分析/体验报告（非同行评议）

- Thoughtworks Radar：[Spec-driven development](https://www.thoughtworks.com/en-ca/radar/techniques/spec-driven-development)
- Birgitta Böckeler：[Understanding Spec-Driven-Development](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- Colin Eberhardt：[Putting Spec Kit Through Its Paces](https://blog.scottlogic.com/2025/11/26/putting-spec-kit-through-its-paces-radical-idea-or-reinvented-waterfall.html)
- GitLab：[DevOps teams want to shake off DIY toolchains](https://about.gitlab.com/the-source/platform/devops-teams-want-to-shake-off-diy-toolchains-a-platform-is-the-answer/)（厂商调查）

### 本地证据

- `README.md:26-30`（Markdown 真相源/ledger）、`:206-209`（锁 20 秒）、`:234-241`（compact 只处理 evidence/audit）、`:444-451`（不是多用户 server）
- `SPEC.md:43-57`（源/ledger/task 行）、`:99-116`（gate digest 与 TASKS 结构）、`:394-400`（锁 10 秒）、`:432-435`（next 最多 10）、`:449-470`（lease/advisory）、`:503-512`（不变量）、`:547-555`（多用户/SQLite 未实现）
- `docs/security-model.md:7,44,53`（本地单用户/信任边界/一个目录一个写者）
- `docs/lane-model.md:35-37,43-56,83-85`（worktree 菜谱、无全局编号、无自动 TTL）
- `src/core/lock.mjs:13-59`（锁、20 秒 stale、心跳）；`src/core/tasks.mjs:455-461`（nextTaskId）；`src/core/tasks.mjs:602-628`（整文件重写）；`src/core/util.mjs:272-285`（只解析第一张表）；`src/core/gates.mjs:52-94,138-161`（digest 字段/stale vs drift）；`src/core/page.mjs:8,16`（200 页大小）；`src/core/profiles.mjs`（四个 profile 均含 G0–G7）
- mote 现场（只读）：`TASKS.md` 4,578,318 B/1,482 行；`state.json`（G0–G3 passed、G4 waived、G5–G7 pending）；`audit.jsonl`（事件计数与时间分布）；`leases.json`（5 活跃）；`/private/tmp/t1454-r71`、`t1466-wt`、`t1483-wt`、`t1488-before` 的 `.trellis` 副本
- 同轮底稿：[00-local-inventory.md](00-local-inventory.md)、[02-governance-evidence.md](02-governance-evidence.md)
- 上一轮板子规模本地研究（v0.9.47）：[上一轮研究](../../agent-collab-efficiency/research/03-board-scaling.md)

---

## 附录 A：复现要点

```bash
# 只读副本
rm -rf /tmp/mote-ticket03 && mkdir -p /tmp/mote-ticket03
cp -R /Users/micoshowtime/Documents/mote/.trellis /tmp/mote-ticket03/.trellis

# 整表读取次数：status=5, next=9（v0.9.95）
cd /Users/micoshowtime/Documents/trellis
node --input-type=module -e '
import fs from "node:fs/promises";
const { projectStatus, nextAction } = await import("./src/core/project.mjs");
const root = "/tmp/mote-ticket03";
const orig = fs.readFile;
for (const [name, fn] of [["status", () => projectStatus(root)], ["next", () => nextAction(root)]]) {
  let n = 0;
  fs.readFile = async (f, ...r) => { if (String(f).endsWith("docs/TASKS.md")) n++; return orig(f, ...r); };
  await fn();
  console.log(name, n);
}
'

# 板子统计（含 49.2% 出处列、ROW_TOO_LARGE）
node bin/trellis.mjs board stats --dir /tmp/mote-ticket03 --json

# 审计中的 gate 事件/状态（只读）
cd /Users/micoshowtime/Documents/mote/.trellis
node -e 'const fs=require("fs");const c={};for(const l of fs.readFileSync("audit.jsonl","utf8").trim().split("\n")){const j=JSON.parse(l);if(j.action&&/^gate\./.test(j.action))c[j.action]=(c[j.action]||0)+1;}console.log(c)'

# 工作树是否自带独立板
cd /Users/micoshowtime/Documents/mote && git worktree list
# 每个 worktree 的 .trellis 与主干是否同一 inode、lease/gate 是否一致
```

**注**：上列 `cp`/临时写入只发生在 `/tmp`；mote 主目录保持只读。worktree 检查也没有向 mote 写入。
