# 03 — 任务板的规模控制：归档、分片还是摘要

调研日期：2026-12-12。方法：只读检视 Trellis 0.9.47 源码，并在 **mote 的 `.trellis/` 副本** 上实测（不修改 mote）；另用合成板做对照实验。未运行测试，未修改仓库其他文件。
外部结论只给一手来源（官方文档 / 上游仓库 / 规范），每条带 URL；本地结论给 `文件:行`。置信度只对"该不该这么做"下判断，并逐条给出推翻条件。

规模前提（父 agent 复核值，本文件采用）：`TASKS.md` **4,410,536 B**，单表 **1,411 个任务行**（`T-026b`/`T-034b` 是子号，不是重复 id），平均 ~3.1 KB/行，最长单行 12,301 B，其中 384 行用「竖线后两个空格」的写法。实测期间 mote 的板子仍在被写入（副本大小在 4,412,925–4,414,486 B 之间变动），因此下文凡"实测"都注明是副本快照，且每个数都是同一份快照上的连续测量。

---

## 0. 结论先行

1. **选摘要（summary），不选归档，暂不分片。** 具体做法：已完成行**留在表里**，但把长散文压成指针（`see .trellis/reports/T-xxx.md`），标题截断。mote 实测 4.41 MB → **0.442 MB**，`parseTasks` 32 ms → **5.3 ms**，`status` 523 ms → **154 ms**，`next` 370 ms → **90 ms**，且**结构摘要哈希不变**、依赖图/覆盖率/`next` 全都不变。→ §2.3
2. **归档会打断引用完整性，代价是 gate stale + 依赖断裂，不是省时间。** 把已完成行移出解析表后，`TASK_DEPENDENCY_UNKNOWN` 立即变成 fail（`src/core/tasks.mjs:335`），`gateChanges` 判 **stale**（不是 drift），`next` 在重批 gate 后返回 `waiting` 且 0 个候选（静默停摆）；只在某条 ROADMAP 判据的唯一覆盖任务是已完成任务时，覆盖率从 2/5 掉到 1/5。→ §2.1
3. **分片不降低任何实测成本。** 解析量按字节相加不变；digest 要覆盖全部片；`next` 需要全局依赖与优先级，不能只读一片。唯一真实收益是**跨片并发写不冲突**（实测跨片 merge 干净、同片相邻行冲突），而 diff 字节数由行宽而非文件数决定（3.4 KB 行分片后单行改动仍是 27.1 KB diff）。→ §2.2
4. **触发条件用字节，不用行数；完成行占比不是警报，是"压缩能回收多少"的估算器。** 成本模型是 `字节 × 每条命令 9–23 次整表解析`，与行数几乎无关（20k 行时吞吐才从 160 MB/s 降到 100 MB/s）；行宽单独决定 diff 可读性；未完成行数单独决定 `validateTasks` 的 O(n²) scope 重叠检查。→ §4 D2
5. **mote 的板子里 48% 的字节是一个协议根本不读的列**（`出处`，2.14 MB）。它不在 `HEADER_ALIASES` 里（`src/core/tasks.mjs:35-52`），不被校验、不进入任何 digest，却每次都被读入和切分。这是零语义损失、可以今天做的一步：4.41 MB → 2.27 MB。→ §附录 B

---

## 1. 先量再选：成本到底从哪里来

### 1.1 测量装置

- 把 `mote/.trellis` 整目录复制到 `/tmp`，在副本上跑 `parseTasks` / `projectStatus` / `nextAction` / `runChecks` / `gateChanges`；通过替换 `node:fs/promises` 的 `readFile` 计数"整表被读了几次"。
- 另建合成工程（`trellis init` + 生成板子）做行宽、行数、字节数三组对照，避免真实数据的混杂因素。
- 所有数字取 3–5 次的中位数；冷启动首次数值单列（mote 首次 `parseTasks` 74 ms，热态 32 ms）。

### 1.2 一条命令要读几遍整张表：13–23 次

| 命令 | 整表读取次数（副本实测） | 其中来自 `gateDigest` |
|---|---|---|
| `status`（只有 G3 已批，mote 真实状态） | 13 | 10 |
| `status`（G3+G4 已批，合成板） | 23 | 20 |
| `next`（只有 G3 已批） | 9 | — |
| `next`（G3+G4 已批） | 15 | 12 |

调用栈抓取显示，`status` 的 23 次里有 20 次来自 `gateDigest`（`src/core/gates.mjs:53`）：`gateChanges`（`gates.mjs:144`）对每个已批准的 gate 各算 **current + legacy 两份 digest**，而 `status` 一次要触发 `gateChanges` 五遍（`src/core/project.mjs:228`、`:239`、`:486`、`:604`、`:605`，外加 `gates.mjs:379`、`src/core/docs.mjs:26` 的路径）。G3/G4 都依赖 TASKS，于是整表被完整解析 10 次。

**这条结论与板子大小正交，但会放大板子大小的代价。** 修它（一次命令内 memo 化 `parseTasks`/`gateDigest`）是 10–20 倍的收益；不修的话，即使板子压到 0.44 MB，`status` 也还有 ~150 ms 的地板。→ D5

### 1.3 字节是主成本，行数是次要成本

| 板子 | 字节 | `parseTasks` | 吞吐 |
|---|---|---|---|
| 合成 100 行（4.6 KB/行） | 0.44 MB | 4.4 ms | 99 MB/s |
| 合成 300 行 | 1.31 MB | 8.8 ms | 149 MB/s |
| 合成 600 行 | 2.62 MB | 15.5 ms | 169 MB/s |
| 合成 950 行 | 4.15 MB | 25.6 ms | 162 MB/s |
| 合成 1500 行 | 6.56 MB | 42.2 ms | 155 MB/s |
| 合成 950 行（3.9 KB/行） | 3.96 MB | 23.2 ms | 171 MB/s |
| 合成 5000 行（0.97 KB/行） | 4.63 MB | 33.8 ms | 137 MB/s |
| 合成 20000 行（0.37 KB/行） | 7.11 MB | 70.8 ms | 100 MB/s |
| **mote 副本 1,411 行** | **4.41 MB** | **32.1–32.8 ms** | **~137 MB/s** |

结论：~150 MB/s（≈6.5 ms/MB）是主项；行数只在每行固定开销上叠加（2 万行时多付 ~60%）。**所以"板子多大"应按字节回答，行数只作为次要护栏。**

### 1.4 行宽决定 diff，行数不决定

git 的默认上下文是 3 行（`-U<n>`："The number of context lines defaults to diff.context or 3"，<https://git-scm.com/docs/git-diff>）。所以一次单行改动的 diff = 2 × 改动行 + 6 × 邻行：

| 布局 | 单行字节 | 一次状态翻转的 diff |
|---|---|---|
| 合成单表，宽行 | 4.4 KB | **36,841 B（36.0 KB）** |
| 合成单表，指针行 | 162 B | **1,545 B（1.5 KB）** |
| 合成 5 分片（按里程碑），宽行 | 3.4 KB | 27,725 B（27.1 KB） |
| mote 副本，真实关闭一行 | 972 B | 3.9 KB |
| mote 副本，真实 todo→done | ~700 B | 5.0 KB |

**diff 可读性的杠杆是行宽，不是板子长度。** 一个 4.4 KB 的行无论放在 950 行还是 190 行的表里，改一格都要 27–37 KB 的 diff。这条事实直接否掉了"分片能救 git diff"的假设。

### 1.5 mote 的板子：98.6% 的字节在已完成行，48% 在一个没人读的列

副本快照（1,411 行）：

| 指标 | 值 |
|---|---|
| 已完成 + 已取消 | 1,401 行（99.3%），**4.39 MB** |
| 未完成 | 10 行（7 todo、3 in_progress），**22 KB** |
| 行宽 p50 / p90 / p99 | 2,894 B / 5,079 B / 9,134 B |
| 列字节 Top 3 | `Acceptance` 1.71 MB、`出处`（未识别列）2.14 MB、`Title` 0.22 MB |

也就是说：**已完成行占掉 4.39 MB，而未完成行的全部内容只有 22 KB。** 这决定了压缩的收益上限——把已完成行压成指针，板子立即回到 0.4 MB 量级。

---

## 2. 三种策略的实测

统一口径：mote 副本，G3 以**原始板子**的 digest 批准；然后只改 `TASKS.md`，看 gate 分类（stale / drift）、`next` 结果、阻断项、以及耗时。

| 策略 | 板子字节 | `parseTasks` | `status` | `next` | 结构摘要 | gate 判定 | 新阻断 | 依赖/覆盖率 |
|---|---|---|---|---|---|---|---|---|
| 原始 | 4.41 MB | 32 ms | 523 ms | 370 ms | — | — | 无（除既有 SECTION_MISSING 等） | 完整 |
| **摘要**（保留行，散文→指针） | **0.442 MB** | **5.3 ms** | **154 ms** | **90 ms** | **SAME** | **drift G3** | 无 | 完整（4 个候选不变） |
| 归档（已完成行移出解析表） | 0.025 MB | 0.2 ms | 35 ms | 20 ms | CHANGED | **stale G3** | `TASK_DEPENDENCY_UNKNOWN` ×1 | 有断裂 |
| 只压 Acceptance/Verification、保留 `出处` 列 | 2.63 MB | 18–21 ms | 289–332 ms | 207–224 ms | SAME | drift G3 | 无 | 完整 |

### 2.1 归档：省时间，但把引用完整性一起删了

机制：`parseMarkdownTable` 只解析**文件里第一段连续的 `|` 行**（`src/core/util.mjs:185-211`，遇到第一个非 `|` 行就 `break`）。所以"把 done 行挪到文件下方的第二个表"在协议眼里等于**删除**：`next`、`check`、`coverage`、`export`、`report` 全都看不见它们。

代价（全部实测/源码可证）：

- **gate digest**：结构摘要包含 `id/milestone/role/scope/dependsOn/parent/source`（`gates.mjs:85-99`），删行 = 改结构 → `gateChanges` 判 **stale**，不是 drift；G3/G4 要重新批准。实测：`stale=G3`。
- **`next` 准确性**：依赖已完成任务的任务，其依赖 id 从表里消失 → `TASK_DEPENDENCY_UNKNOWN`（fail，`tasks.mjs:335`）；就算靠重批 gate "绕过去"，`readyTasks` 要求每个依赖都在 done 集合里（`tasks.mjs:406-411`），该任务永远不会变为 ready，`next` 返回 `{kind:"waiting", tasks:[]}`——**静默停摆**。合成链式板子实测：`kind=waiting`、0 候选；mote 副本实测 1 条 `TASK_DEPENDENCY_UNKNOWN`（mote 的 10 个未完成任务多数没有依赖，所以只炸 1 条——这类"只炸一点"的失败最难发现）。
- **覆盖率**：`coverageFor` 完全从解析出的任务推导（`src/core/coverage.mjs:23-70`）。定向实验：一条 ROADMAP 判据只被一个已完成任务覆盖时，归档后覆盖数 2/5 → 1/5，且不产生任何阻断——**指标悄悄变差**。
- **git diff**：文件变小，diff 也变小，但代价是把历史从"可追溯的板子"变成"只有报告目录"。Jira 的归档之所以不破坏引用，是因为归档项仍可被直接链接与提及命中（§3.1）；Trellis 的第二个表没有任何查询路径，二者不等价。

### 2.2 分片：不省 digest、不省 next、不省 diff，只省合并冲突

机制要求：解析器要读全部片、digest 要覆盖全部片、`task add` 要决定写哪片、id 唯一性要跨片保证、`next` 的全局排序（优先级/年龄/解阻数，`project.mjs:674-733`）不能只读一片。

实测（合成 5 片 × 190 行，按里程碑）：

- **digest**：覆盖全部片 = 覆盖同样的总字节，`status` 的 13–23 次整表解析变成"13–23 次多文件读"，总字节不变，耗时不变。
- **`next`**：跨里程碑依赖要求读全量；若只读一片，`readyTasks` 会把跨片依赖当成 unknown，准确性与归档同病。
- **git diff**：3.4 KB 行分片后单行改动仍是 **27.1 KB** diff；只有把行压窄才降到 KB 级。
- **合并**：跨片并发写 merge 干净；**同片相邻行仍然冲突**（实测）。所以分片买到的是"按里程碑隔离写入面"，不是"更小的 diff"。

分片的正当理由是**所有权与并发**，不是规模。生产界的 monorepo 就是按所有权/目录分片（Bazel 每个 package 一个 BUILD 文件，<https://bazel.build/concepts/build-files>；Cargo workspace 的成员各自有 manifest，<https://doc.rust-lang.org/cargo/reference/workspaces.html>），而治理文件本身仍倾向于单文件 + 通配压缩（CODEOWNERS，§3.5）。

### 2.3 摘要：唯一同时满足"digest 不变、next 不变、diff 变小"的选项

机制：已完成行留在表里，保留 `id/milestone/role/scope/dependsOn/parent/source` 全部图字段；`Title` 截断到 60 字符；`Acceptance`/`Verification` 换成指针；`出处` 列同样换成指针。散文落到 `.trellis/reports/<id>.md`（协议已有归档报告目录，`src/core/reports.mjs:8-10`，SPEC.md:262）。

为什么 digest 只 drift 不 stale：**结构摘要不含 `title`/`acceptance`/`verification`**（`gates.mjs:85-99`），只含图字段。所以"把已完成任务的散文搬走"在结构上是一次空操作；内容摘要会变一次，`gateChanges` 判 **drift**（信息性），不产生 `GATE_STALE`。实测：`structure SAME`、`drift=G3`、无新阻断、`next` 仍是 4 个候选。`gateChanges` 里的 `legacy` 分支（`gates.mjs:60-66`）本来就是为这类一次性迁移准备的口子。

为什么 `next` 不变：图字段、状态、依赖全都还在；`readyTasks`、`TASK_DONE_WITH_OPEN_DEPENDENCIES`、覆盖率、`export --a2a` 仍然看到 1,411 个任务。`next` 输出的 `acceptance` 变成指针——对**未完成任务**这是退化，所以规则应是"只压已完成行"；未完成行的 acceptance 必须留在板上。

代价：① 每关闭一个任务要多写一个报告文件（mote 已有 1,279 个 evidence 分片文件，文件数不是新问题）；② 想看已完成任务的验收原文要多一跳；③ 内容摘要一次性变化，需要一次 `gate.digest.refreshed` 审计。

---

## 3. 生产工具对照（一手来源）

### 3.1 Jira：归档保留引用，但归档项退出所有查询

Data Center 文档：归档后 issue 变只读，**"accessible only with a direct link, mentions in other issues or applications, or on the Archived issues page"**，同时 "no longer appear in the list of issues in projects, search results, JQL auto-complete, dashboards, or reports"，并被 "removed from the index" 以减小体积；恢复时会重建索引。批量归档默认一次最多 1000 条。
<https://confluence.atlassian.com/adminjiraserver/archiving-an-issue-968669980.html>

Cloud 侧的归档 GA 说明：归档项"only appear in Archived issues and can no longer be edited"，可按需 restore。
<https://jira.atlassian.com/browse/JRACLOUD-5843>

**可迁移的结论**：Jira 敢归档，是因为"直接链接、提及、Archived issues 页"三条引用路径仍然有效；而且它自己承认归档项**不会**进入 JQL/报表——这正是我们要避免的副作用（Trellis 的覆盖率就是从板子算的）。Trellis 的"第二个表"不提供任何引用路径，所以它不是 Jira 意义上的归档，是删除。

### 3.2 Linear：归档是时间驱动的后台动作，且必须保全图计算

文档明确："Archiving happens automatically with no option to manually archive items."；"Closed issues are auto-archived after they have remained completed, canceled, or auto-closed and inactive for the full auto-archive period."；归档项按需加载——"To keep the app speedy, archived issues are loaded on demand rather than stored in the client"。
<https://linear.app/docs/delete-archive-issues>

最硬的一条：项目归档的前提是"All issues are not yet available to archive. A project's issues have to be available to archive in order for the project to archive. **This helps to prevent missing data when looking at a project's graph or other calculations.**"

**可迁移的结论**：(a) 归档应由"关闭 + 静默期"触发，不由 gate 时手动触发；(b) 归档不得破坏图计算——这直接对应 Trellis 的依赖闭包与覆盖率；(c) 冷数据按需加载，不进热路径。

### 3.3 GitHub Projects：连托管数据库也区分"活跃视图"与"归档页"

当前文档："A project can contain a maximum of 50,000 items across both active views and the archive page."；归档项"remove it from the project views"，可通过 Archived items 页恢复。
<https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project>

旧版 GHES 文档给过更紧的双上限："a maximum of 1,200 items and 10,000 archived items"。
<https://docs.github.com/en/enterprise-server@3.14/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project>

**可迁移的结论**：连有索引的托管产品都要把"热视图"和"归档"分成两个桶并各自设上限；Trellis 单表无索引，更不该指望一张表扛全部历史。

### 3.4 规格驱动工具：tasks 文件按"特性/spec"分片，且每行只放一行任务

GitHub Spec Kit 的 `tasks.md` 模板：输入是 `/specs/[###-feature-name]/` 下的设计文档，任务是 **按 user story 分组**的 `- [ ] T001 ...` 列表，格式 `[ID] [P?] [Story] Description`，并要求"include exact file paths"。
<https://github.com/github/spec-kit/blob/main/templates/tasks-template.md>
生成命令同样要求"Generate tasks organized by user story"。
<https://github.com/github/spec-kit/blob/main/templates/commands/tasks.md>

Kiro 的 spec 也是三件套：`requirements.md`、`design.md`、`tasks.md`；`tasks.md` 是 "a detailed implementation plan with discrete, trackable tasks"，并且 "Kiro builds a dependency graph of the tasks in your tasks.md and groups independent tasks into waves"。
<https://kiro.dev/docs/specs/>

**可迁移的结论**：这两个工具的"任务文件"作用域是**一个特性**，天生只有几十行；它们没有"全仓库一张 950 行表"的形态，因此也不会有本文的规模问题。它们的任务行是**窄行**（一行一个任务 + 路径），散文在 spec/design 里——这正是"摘要"策略的形态：**行只放索引与图字段，散文放别的文件**。

### 3.5 monorepo：分片服务于所有权，治理文件反而靠压缩

- Bazel："By definition, every package contains a BUILD file"——按 package 分片，每片自洽。
  <https://bazel.build/concepts/build-files>
- Cargo workspace：成员包各有 manifest，根 manifest 维护 `members` 列表。
  <https://doc.rust-lang.org/cargo/reference/workspaces.html>
- GitHub CODEOWNERS：**单一文件**，在 `.github/`、根目录、`docs/` 三处按序取第一个；并有硬上限——"CODEOWNERS files must be under 3 MB in size. A CODEOWNERS file over this limit will not be loaded"；超限的官方建议不是拆分，而是 "**consider using wildcard patterns to consolidate multiple entries into a single entry**"。
  <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners>

**可迁移的结论**：monorepo 的分片键是**构建/所有权单元**（package、crate、目录），不是"为了缩短某个文件"。当一个治理文件本身变大时，GitHub 的选择是**压缩条目（通配/合并）**并给出硬上限，而不是分片——这与摘要策略同向，与按里程碑分片反向。

### 3.6 对照小结

| 工具 | 冷数据去哪 | 引用是否仍可用 | 热路径是否变小 |
|---|---|---|---|
| Jira | 归档页 + 直链/提及 | 是（直链、提及） | 是（移出索引） |
| Linear | 团队归档页，按需加载 | 是 | 是 |
| GitHub Projects | 归档页（独立上限） | 是（可恢复） | 是 |
| Spec Kit / Kiro | 不适用（任务文件本就按特性分片） | 是 | 是 |
| CODEOWNERS | 不归档，压缩条目 + 3 MB 上限 | 是 | 是 |

**共同形状**：热路径只留"当前要用的"，历史留在**仍可查询**的冷桶里。Trellis 的第二个表是"不可查询的冷桶"——这是归档方案在这套协议里失败的根因。

---

## 4. 决策

### D1（高）采用摘要：已完成行留在表里，散文变指针

**做什么**：`compact --board` 把 `Status ∈ {done, canceled}` 的行改成——保留 `id/milestone/role/scope/dependsOn/parent/source/status/priority/created`；`Title` 截到 60 字符；`Acceptance` = `see .trellis/reports/<id>.md`；`Verification` = `report`；`出处` 等未识别列缩成同一指针。

**依据**：mote 实测 4.41 MB → 0.442 MB；`status` 523 → 154 ms；`next` 370 → 90 ms；结构摘要 SAME、只 drift 不 stale；`next` 候选数不变；无新阻断。SPEC.md 里已有同构先例：evidence 按任务分片（SPEC.md:329）、租约释放后进 `leases.archive.jsonl`（SPEC.md:450）、`state.json` 只留最近 200 条、`compact` 折叠 evidence 并把 audit 在 5 MB 处轮转（SPEC.md:406-408）、任务报告归档（SPEC.md:262）。**板子是这套账本里最后一个没有被 compact 过的产物。**

**代价**：多一次跳转读报告；内容摘要一次性变化（一次 drift）；每关闭一个任务多一个报告文件。

**推翻条件**：如果 `next`/评审流程必须在板上直接读到已完成任务的验收原文（例如 G5 评审只看板子），摘要就要改成"指针 + `--with-prose` 展开"；如果报告目录变成新的热路径（每条命令都扫 1,400 个文件），成本只是搬了家。

### D2（高）触发条件：字节为主，行宽与未完成行数各自独立，完成占比只用于估算收益

直接回答父 agent 的问题：**按字节触发；行数只作为次要护栏；完成行占比不是警报，是"压缩能回收多少"的估算器。**

| 指标 | warn | fail | 为什么是这个数 |
|---|---|---|---|
| **整表字节** | **1 MB** | **8 MB** | 每命令 9–23 次整表解析。1 MB ≈ 6.5 ms/次 → `status` ≈ 100 ms、`next` ≈ 70 ms；8 MB ≈ 52 ms/次 → `status` ≈ 1.2 s，交互循环开始不可用。mote 4.41 MB 实测 523/370 ms，落在 warn 与 fail 之间。 |
| **单行字节** | **1 KB** | **8 KB** | diff = 2×改动行 + 6×邻行（git 默认 3 行上下文）。162 B 行 → 1.5 KB diff；4.4 KB 行 → 36.8 KB diff。mote p50 2.9 KB、p99 9.1 KB，会先以 warn 暴露"最宽的 14 行"，不立刻阻断。 |
| **未完成行数** | **200** | **1,000** | 只有未完成行进入 `validateTasks` 的 scope 重叠双循环（`tasks.mjs:358-400`，O(open²)）。200→2 万对、1,000→50 万对；与总行数无关。 |
| **完成行占比** | 不设 | 不设 | 它不是成本，是收益系数：可回收字节 ≈ 完成行字节 × (1 − ~200 B / 行宽)。占比 ≥50% 且板子 >1 MB 时执行 `compact --board` 一定划算（mote：99.3% 完成、可回收 4.39 MB 中的 ~4.0 MB）。 |
| 总行数（护栏） | 2,000 | 5,000 | 每行固定开销：2 万行时吞吐从 160 MB/s 降到 100 MB/s。只在极端形态下先于字节触发。 |

**取值理由**：1 MB 的 warn 对应"`next` 一次 ~70 ms"，这是 agent 每轮循环都要付的钱；8 MB 的 fail 对应"一次 `status` 超过 1 秒"，这是人开始抱怨的阈值；mote 现在 4.41 MB，升级后立即 warn（应当如此），但不会被 fail 直接卡死，留出迁移窗口。行宽 1 KB/8 KB 分别对应"diff 约 8 KB"和"diff 约 64 KB"。

**推翻条件**：如果 D5（解析缓存）先落地，单次命令只解析 1–2 次，阈值应整体上调约 5 倍（1 MB → 5 MB，8 MB → 40 MB）；反之如果新增了按任务扫描的检查，阈值要下调。

### D3（中高）用 `compact --board` 实现，不要新开命令族

**做什么**：扩展现有 `compact`（现在折叠 evidence、归档 retracted、轮转 audit）：`--board` 分支在同一把 `.trellis/.lock` 内（a）先把散文写入 `.trellis/reports/<id>/board-row.md`，（b）再重写行，（c）追加 `audit.jsonl` 事件 `board.compacted {compacted, bytesBefore, bytesAfter}`，（d）默认 `--dry-run` 打印将压缩的行数与前后字节。**顺序必须是先写报告、后改板子**，否则中断会丢散文。

**依据**：`compact` 的语义已经是"把可折叠的历史折起来、保留 id 可查"，与摘要完全同构；`reports.mjs` 已有 `index.jsonl` + 按任务目录的存储；锁与原子写已有现成实现（`src/core/lock.mjs`、`util.mjs:writeText`）。

**代价**：一次实现 + 一个负面控制（`compact --board` 后 `parseTasks` 行数不变、图字段不变、报告文件存在）。

**推翻条件**：如果协议决定不保留已完成任务的行（即接受 §2.1 的代价），那就不需要 compact，而需要一份"归档索引文件"作为新的解析输入——那等于重做 D1。

### D4（中高）明确不做：不归档到第二张表、暂不按里程碑分片

**不做归档**：`parseMarkdownTable` 只读第一张表（`util.mjs:185-211`），第二张表在协议里不存在；依赖、覆盖率、`export --a2a`、G5 评审全部依赖行还在。归档的收益（0.025 MB、35 ms）远小于它带来的 stale + 依赖断裂 + 指标静默变差。若将来要做，前提是**归档文件仍可被查询**（像 Jira 的直链/提及），即需要给 `parseTasks` 增加"归档索引"输入——那已经是另一种摘要（索引行）。

**暂不分片**：实测无 digest/next/diff 收益，只买到跨片并发写。分片的复核触发点：板子 >5 MB 且**多个团队每天各写不同里程碑**（此时合并冲突成为主成本）；或出现"按里程碑审批"的 gate 语义。

**推翻条件**：如果 Trellis 要支持多仓库/多团队联合计划，分片的所有权收益会超过规模成本，D4 应翻转为"按里程碑分片 + 全局 id 索引"。

### D5（高，跨票据）先修 10–20 次重复解析，再谈板子大小

**做什么**：一次命令内对 `parseTasks(root)` 与 `gateDigest(root, gate, {legacy})` 做请求级记忆化（按 `root + mtime/size` 失效），或让 `gateChanges` 只算一遍、`staleGates`/`driftedGates` 共享结果。

**依据**：`status` 23 次读里有 20 次来自 `gateDigest`，`next` 15 次里有 12 次；`gateChanges` 被 `status` 触发 5 遍，且每遍对每个已批 gate 算 current + legacy 两份。mote 只有 G3 已批就有 13 次读。

**收益**：mote 4.41 MB 的 `status` 从 523 ms 降到"2 次解析 + 固定开销"≈ 80–90 ms 量级（估算，未实现）；板子压到 0.44 MB 后 ≈ 25–30 ms。**D5 与 D1 不互斥：D5 修放大器，D1 修被放大的量。**

**推翻条件**：如果 `parseTasks` 的调用点各自需要不同的 `root`（多项目），memo 键要包含 root；如果 digest 必须反映"读取瞬间"的字节（当前实现就是每次重读），memo 会削弱这一点——但 digest 的语义是"内容"，一次命令内的一致性反而更强。

---

## 5. 给 mote 的执行顺序（每步都可回滚）

1. **`出处` 列搬走**（0 语义损失）：它是未识别列，不在任何 digest 里。4.41 MB → 2.27 MB。若该列有治理价值，改名为 `source` 并按 `ARTIFACT#anchor` 规范校验；否则进报告。
2. **`compact --board`**：压已完成行。目标 0.44 MB；预期 `status` ~154 ms、`next` ~90 ms、单行 diff ~1.5 KB。
3. **加 `BOARD_BUDGET` 检查**：字节 1 MB/8 MB（warn/fail）、行宽 1 KB/8 KB、未完成行 200/1000；每个都要有负面控制（AGENTS.md 的"a rule that cannot fail is not a rule"）。
4. **（另开票据）D5 解析缓存**：把 13–23 次读到 1–2 次。
5. **（暂缓）分片**：等 §4 D4 的复核条件出现。

---

## 6. 证据缺口（会改变结论的地方）

1. **`next` 的 acceptance 指针是否可接受**：我只验证了机制（结构摘要不含散文），没有验证 agent 实际使用 `next.tasks[].acceptance` 的方式。如果运行时把 acceptance 当作唯一工作指令，摘要对已完成行安全、对未完成行不安全——这也是 D1 只压已完成行的原因。缺一份 agent 侧的实际读取日志。
2. **报告目录的规模成本**：1,401 个报告文件没有被实测（只测了板子）。`reports.mjs` 读的是 `index.jsonl`，理论上 O(1)，但 `listReports` 的行为未测。
3. **Jira/Linear 的内部存储**：只能引用产品文档描述的行为，无法验证其索引/归档实现细节。
4. **mote 是活的**：本文数字来自 2026-12-12 的一次副本快照；文件在测量期间仍在增长（4,412,925 → 4,414,486 B）。结论方向不受影响，绝对数字会漂。
5. **没有跑 `node --test`**（票据要求不跑测试），因此所有"无新阻断"都是对 mote 副本跑 `runChecks` 的结果，不是测试套件结论。

---

## 7. 来源

外部（全部一手）：

- Jira Data Center，归档 issue：<https://confluence.atlassian.com/adminjiraserver/archiving-an-issue-968669980.html>
- Jira Cloud 归档 GA：<https://jira.atlassian.com/browse/JRACLOUD-5843>
- Linear，删除与归档：<https://linear.app/docs/delete-archive-issues>
- GitHub Projects，归档条目（50,000 上限）：<https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project>
- GitHub Enterprise Server 3.14，归档条目（1,200 / 10,000 上限）：<https://docs.github.com/en/enterprise-server@3.14/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project>
- GitHub Spec Kit，tasks 模板：<https://github.com/github/spec-kit/blob/main/templates/tasks-template.md>
- GitHub Spec Kit，tasks 生成命令：<https://github.com/github/spec-kit/blob/main/templates/commands/tasks.md>
- Kiro，specs：<https://kiro.dev/docs/specs/>
- Bazel，BUILD files：<https://bazel.build/concepts/build-files>
- Cargo，workspaces：<https://doc.rust-lang.org/cargo/reference/workspaces.html>
- GitHub，CODEOWNERS（3 MB 上限、通配压缩）：<https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners>
- git-diff，`-U<n>` 默认 3 行上下文：<https://git-scm.com/docs/git-diff>

本地（Trellis 0.9.47）：

- `src/core/util.mjs:185-211` 只解析第一张表
- `src/core/tasks.mjs:35-52` 表头别名表（无 `出处`）
- `src/core/tasks.mjs:335` `TASK_DEPENDENCY_UNKNOWN`（fail）
- `src/core/tasks.mjs:318`、`:321` acceptance/verification 非空（fail）
- `src/core/tasks.mjs:358-400` scope 重叠 O(open²)
- `src/core/tasks.mjs:406-411` `readyTasks` 要求依赖全在 done 集合
- `src/core/gates.mjs:53`、`:144` digest 与 gateChanges（current + legacy）
- `src/core/gates.mjs:85-99` 结构摘要字段集合
- `src/core/project.mjs:228`、`:239`、`:486`、`:604-605` gateChanges 的五个触发点
- `src/core/coverage.mjs:23-70` 覆盖率从解析任务推导
- `src/core/reports.mjs:8-10` 报告目录与索引
- `SPEC.md:262` 任务报告归档；`SPEC.md:329` evidence 按任务分片；`SPEC.md:406-408` state 只留 200 条 + `compact` + audit 5 MB 轮转；`SPEC.md:450` 租约归档

---

## 附录 A：测量方法（可复跑）

```bash
# 1. 只读复制 mote，绝不改动原目录
cp -R /Users/micoshowtime/Documents/mote/.trellis /tmp/mote-copy/.trellis

# 2. 计数"整表被读几次" + 计时
node --input-type=module -e '
import fs from "node:fs/promises";
import { performance } from "node:perf_hooks";
const { projectStatus, nextAction } = await import("/Users/micoshowtime/Documents/trellis/src/core/project.mjs");
const orig = fs.readFile; let n = 0;
fs.readFile = async (f, ...r) => { if (String(f).endsWith("docs/TASKS.md")) n += 1; return orig(f, ...r); };
let t = performance.now(); const s = await projectStatus("/tmp/mote-copy");
console.log("status", (performance.now() - t).toFixed(0), "ms", n, "reads");
n = 0; t = performance.now(); const x = await nextAction("/tmp/mote-copy");
console.log("next", (performance.now() - t).toFixed(0), "ms", n, "reads", x.kind, x.tasks?.length);
'

# 3. 变体：把副本的 state.gates.G3.digest 设成"原始板子"的 digest，
#    再改 TASKS.md 为压缩/归档形态，调 gateChanges 看 stale 还是 drift。
```

关键点：`parseTasks` 返回的 `task.row` 是数据行的 **0 基行索引**（`lines[task.row]` 即该行；已用 `T-001`、`T-970`、`T-1084` 三点校验，与 `grep -n` 的 1 基行号相差 1，符合预期）。改板子时必须用它定位，不要自己数行。

## 附录 B：顺带发现（不在本票据范围，但影响判断）

1. **`出处` 列是协议盲区**（2.14 MB，48% 字节）。它不在 `HEADER_ALIASES`（`tasks.mjs:35-52`），因此既不校验、也不进 content digest、也不进结构摘要。**它改了什么都不会让 gate stale**——一半的板子内容没有任何治理约束，却要被每条命令解析 9–23 次。处理方式二选一：改名成 `source` 并纳入校验，或搬进报告。
2. **行内空白没有规范化**：同一张表里同时存在 `| T-1084 | …`、`|  T-1085  | …`、`|   T-1083   | …` 三种写法（复核为 384 行双空格，本副本 445 行）。解析正常，但说明板子由不同工具/不同时期写入；`compact --board` 天然会把行重写成一种规范形态，这是摘要策略的附带收益。
