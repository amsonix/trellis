# Trellis 功能冗余评估（v0.15.0）

评估日期：2026-12-17　基线：v0.15.0　范围：功能/接口/概念冗余，不重复评代码质量。
方式：统计当前 CLI、MCP、skill/guide、测试表面，逐项比对操作系统与文档。

## 结论

**冗余存在，且主要不在核心状态机，而在最近 0.13–0.15 新增的“方法/文档/命令”层。**

- 核心引擎（gate、task、evidence、lease、change、record）没有大面积重复逻辑。
- 但 **同一套方法现在有三处载体**：`references/g*.md`、companion SKILL.md、以及主 SKILL/README/SPEC 里的摘要；同一条规则常在 3–5 个文件重复。
- 为 companion 方法付出的核心代码很少，但文档体积、技能清单、doctor 码和概念数持续增长。继续加功能的边际收益在下降。
- 建议现在开始做 **减法/收口**，而不是再加新的对象或命令。

## 当前表面

| 指标 | 数量 |
|---|---:|
| 顶层 CLI 命令名（`--help`，含 help） | 34 |
| MCP 工具 | 41（22 read + 19 write）；core 25 |
| 安装到项目的 skill | **6**（主 `trellis` + 5 companion） |
| 方法指南 references | 8 |
| 主 SKILL 体积 | 18,628 B |
| references 总体积 | 26,499 B |
| 5 个 companion SKILL 总体积 | 13,793 B |
| Agent-facing skill 包总量（不含模板/README/SPEC） | **58,920 B** |
| `node:test` 测试数 | 488 |
| 状态/账本对象 | state、audit、evidence、leases(+archive)、changes、integrations、records、trust、reports、task reports、board archives、skill refs/companions |

## 冗余分层

| 层 | 冗余度 | 证据/判断 |
|---|---|---|
| 核心状态机与不变量 | **低** | gate/task/evidence/lease/change 各有独立状态和验证；没有两套 gate 或两套 evidence 引擎 |
| 记录与任务流接口 | **中** | `task ask/answer` 与 `record add/resolve` 操作同一记录；`task report --state done` 与 `task finish` 都能走向 done；`task derive` 与 `task add --parent/--follow-up-of` 重叠；`board strip` 与 `compact --board` 都是板列收缩路径 |
| 读出视图 | **中** | `status`、`check`、`report`、`brief`、`next`、`doctor` 六者都投影检查/下一动作，字段和触发场景重叠；各有消费者，暂不建议合并，但应减少重复字段和入口 |
| 方法与指令 | **高** | 5 companion skills 与 G0–G7 guides 大量复述；G2 domain modeling、G5 review/debug、G1 research 的执行规则在 guide 与 skill 各写一遍；主 SKILL 又保留硬规则摘要 |
| 安装/漂移维护 | **中高** | `state.skill` 同时维护 `references`（8）和 `companions`（5），doctor 有 `GUIDE_*` 与 `COMPANION_*` 两套码；本质上是同一问题“skill 包内文件是否匹配” |
| 文档/入口 | **高** | 主 SKILL、8 guides、5 companions、templates、README、README.zh、SPEC、AGENTS 都重复“先读 guide”“方法落现有产物”“无自审批”等规则；改动一条规则需多处同步 |

## 最明显的重复路径

1. **`task report --state done` vs `task finish`**
   - SPEC 已说 `task finish` is the normal route；`task report --state done` 仍可调用且大量旧测试/文档保留。两条路径的校验和审计略有不同。
   - 建议：明确一条 canonical 路径；另一条在文档标 legacy，下一 major 再删除或降级为内部 API。

2. **`task ask/answer` vs `record add/resolve`**
   - 两者背后都是 records ledger；`task ask` 只是带 task 关联和问题语义的封装。
   - 不是坏设计，但文档同时教两套；建议规定 “任务内问人用 task ask；跨任务/项目级用 record”，不要在两处重复教程。

3. **`task derive` vs `task add --parent/--follow-up-of`**
   - 两个入口做相近的“从现有任务派生”，派生还有一套数量和深度规则。建议保留一个高层入口，另一个作为内部/兼容。

4. **`board strip` vs `compact --board`**
   - 都是处理板列：strip 删列，compact 把 done 行内容搬到归档并留指针。`strip` 更具有破坏性且不在主要流程里；建议标 expert/legacy 或从普通帮助里隐藏。

5. **5 companion skills 与 8 gate guides**
   - `trellis-research` 的执行段落与 `g1-research.md` 的 “Executing the loop” 重复；
   - `trellis-domain` 与 G2 的 “Domain language and decisions” 重复；
   - `trellis-review` 与 G5 的 “Two review axes” 重复；
   - `trellis-debug` 与 G5 的 “Bug fixes: loop first” 重复；
   - `trellis-inquiry` 与 G0/G2/G3 的 human decision 段重复。
   - 这是最值得处理的重复；它还会造成规则漂移（同一条规则改一处漏一处）。

6. **技能包追踪**
   - `references` 与 `companions` 两套文件列表、两套 doctor codes、两套安装/同步路径，实际上是同一个“skill package files”问题。
   - 可统一成 `state.skill.files: [{path, kind, sha256}]` 与一个 `SKILL_FILE_*` 检查族（或保留兼容字段但只暴露一个聚合结果）。

7. **入口层重复**
   - `guide`、`brief.guide`、`next --context` 指向同一 guide；是合理的渐进披露，不是功能重复，但不应继续增加第四种入口。
   - MCP 41 个工具基本镜像 CLI；core 模式已经是对策，可考虑默认核心工具集 + 显式 full，但这是采用/预算问题，不是冗余根因。

## 建议的减法顺序

### P0：先减小方法层，不加新功能

1. **把 companion skills 压缩为薄入口**：只保留“何时用/读哪个 guide/写哪个现有产物/不得自批”，删掉与 guide 重复的方法正文；详细内容只在 `g1–g5/g7` references。目标：companion 总字节约减半，规则只有一处。
2. **建立内容归属**：`guide` = 唯一方法源；`template` = 初始脚手架；`companion skill` = 调用入口/路由；`README/SPEC` = 面向人与契约，不再复述完整方法。新增或修改规则先改 guide，再让其他层引用。
3. **不再新增 companion skill / 新协议对象**，直到现有 5 个技能有真实调用记录；若要加，必须先删掉或合并一个。

### P1：收敛旧接口与追踪

1. 标记 legacy：`task report --state done`、`task derive`、`board strip` 的文档路径标为 expert/legacy，给出 canonical 路径。
2. 合并 skill 文件追踪为单一 manifest（兼容旧字段）。
3. 为 `brief/status/report/next/check` 定一个清晰分工；只裁掉重复字段/教程，不合并命令。
4. 不让 README/SPEC/AGENTS/主 SKILL 重复罗列 5 个 companion 的完整表；改为指向一个注册表/的单一位置。

### P2：验证收益

- 统计：agent 上下文读取量、guide/companion 重复行数、doctor 码数量、新增规则要改多少文件、用户/agent 误用命令的比例。
- 只有数据证明需要，才保留/删除某个 companion；不要为了“看起来完整”继续横向铺开。

## 不建议动的部分

- `change` 与 task：不是重复；change 是唯一能让 G3/G4 不因追加工作重批的对象。
- `gate`/`evidence`/`lease`/`guard`：各自处理不同状态的约束，不能合并成一个大对象。
- `record` vs `task ask` 的底层记录：可保留一个记录 ledger；删掉的是重复教程/入口，不是 ledger。
- `doctor` 的职责应保留在环境/账本诊断；不要让它继续吸收方法指南或 gate 内容。

## 一句话结论

**Trellis 的核心功能没有严重重复；冗余主要是最近方法层的三/四重表达和若干旧入口并存。** 当前最划算的动作是“收口”而不是继续加功能：让 guide 成为唯一方法源，companion 变薄，legacy 路径下线或明确降级，skill 追踪合并为一个 manifest。


## 实施记录（0.16.0，2026-12-18）

按本报告 P0/P1 做了第一版减法：

- 5 个 companion skill 改为薄路由（13,793 → 5,813 B），方法正文只留在 8 份
  G0–G7 guide；主 SKILL.md 18,628 → 16,724 B，命令清单压缩到主循环并指向
  `trellis help <command>`。
- `state.skill.references` + `state.skill.companions` 合并为单一
  `state.skill.files`（13 个文件）；doctor 的 GUIDE_* 与 COMPANION_* 两族码
  合并为 `SKILL_FILE_OK/DRIFT/MISSING/UNTRACKED`。
- README 增设 “Canonical entry points” 表，明确 `task finish`、`task add
  --parent/--follow-up-of`、`compact --board-only`、`task ask` 的优先关系；
  旧入口仍在并在测试中覆盖。
- 新增 thinness 守卫测试；489/489 测试通过。

未做（留待以后）：删除旧入口（仍兼容）；快速 `brief/status/report` 的字段
去重；adoption metrics 改造。核心状态机未动。


## 0.17.0（2026-12-18）

继续减法：`task report --state done` 与 `task derive` 改为运行时 deprecation
（JSON `meta.deprecated`、human stderr warning），指向 `task finish` 与
`task add --parent/--follow-up-of`；`board strip` 标为 expert（`meta.expert`），
常规板清理指向 `compact --board-only`。帮助文本与 README/SPEC 同步标注。
旧入口未删除，仍由测试覆盖（新增 `test/legacy-paths.test.mjs`；493 测试）。


## 0.18.0（2026-12-18）

把 MCP 默认面从完整 41 工具收到 `core`：默认 14 个读，`TRELLIS_MCP_WRITE=1`
时 25 个（14 读 + 11 写）；完整 41 工具需显式 `TRELLIS_MCP_TOOLSET=full`
（`all` 为别名）。README/README.zh/SPEC 与测试同步。仍待做：`status` / `report`
/ `brief` / `next` 字段去重；删除已 deprecated 的旧入口。


## 0.19.0（2026-12-18）

`status.next` 不再重复返回 `next` 的 task cards，只含 kind/needsUser/reason、gate/command
摘要与 ready task 总数；调用 `next` 才得到候选集。status 人类输出也改为提示候选数量并
指向 `trellis next`。大型 realistic fixture 上 `status --json`：31,976 → 21,075 B（约 -34%）。
JSON 消费者若读取 `status.next.tasks` 需迁移到 `next.tasks`；这是有意收窄 public shape。
核心候选集契约不变。测试 494/494。


## 0.20.0（2026-12-18）

补上首条可验证的纵向追溯边：PROJECT 使用稳定 `AC-N`，任务 `Source` 引用
`PROJECT#AC-N`，同时保留 `ROADMAP#M.../exit-N`；`plan coverage --strict` 与 G3
校验每个编号的 PROJECT acceptance 至少有一个 task Source，错 ID/重复 ID 会红。
旧项目未编号的 Acceptance 仍可读，G3 给迁移 warning。Task-local `A1/A2` 仍专用于
Evidence `--proves`。没有新建 TaskSpec 文档/账本；此轮只连接 G0→G3/Task→Evidence，
G1/G2 decision refs 和 G6/G7 release/outcome links 尚未实现。测试 499/499。


## 0.21.0（2026-12-18）

继续补 G1→Task 这条可选追溯边：RESEARCH 的问题保留 `Q-N`，Findings 使用稳定 `F-N`
并关联问题；Task `Source` 可引用 `RESEARCH#F-N` 或 `RESEARCH#Q-N`。Source 在 add/edit、
G3/G4、`plan coverage --strict` 校验；`task show --context` 在引用 Research 时把该文档
加入 read set。并非所有 finding 都要求生成任务。测试 504/504。


## 0.22.0（2026-12-18）

补 G2→Task 追溯边：任务 `Source` 可引用已有 ADR 编号 `ADR#NNNN`（如 `ADR#0001`），
在 add/edit、G3/G4 和 `plan coverage --strict` 校验；`task show --context` 把被引用
ADR 文件加入读集合。引用可选，不强制每个任务都挂 ADR。仍未做 G6/G7 release/outcome
links。测试 507/507。


## 0.23.0（2026-12-18）

补 G6/G7 → 任务/证据 的回指：G6/G7 批准时在既有 gate 记录里写 `provenance`
（被批准 commit、任务计数、证据按 verdict 计数、最近 50 条 integration intent 及总数；
G7 还指明所放行的 G6）。`status` 显示短 commit，JSON 暴露该指针；该 commit 上的
任务板与证据分片仍是细节来源，没有新建账本或交付文档。未覆盖：只读 project 命令仍
主要从当前板/证据投影，历史 gate 的细节需按 commit 查看。测试 512/512。


## 0.24.0（2026-12-18）

落地只读整链检查 `trellis plan trace`：沿 PROJECT 验收 → RESEARCH Q/F → ADR →
ROADMAP 出口 → 任务 → 证据遍历，报告悬空 Source、无人引用的调研/ADR、无计划连接的
验收、无上游 PROJECT 连接的出口与孤儿任务。`--strict` 在断链时 exit 3；默认只读且
exit 0。节点列表上限 10 并给精确总数，breaks 最多显示 100 条，保持载荷为摘要。
它只证明引用可达，不证明语义实现；不写入状态。测试 519/519。


## 0.24.0 设计冗余复核（2026-12-18）

基线 v0.24.0。结论：核心状态机、gate、证据、租约、变更、记录对象没有结构性重复；
新增冗余集中在 0.20–0.24 补的追溯边上，主要是同一引用被多处独立校验。

### 当前表面

| 指标 | 数量 |
|---|---:|
| 顶层 CLI 命令（含 help） | 36 |
| MCP 工具（full） | 41（22 读 + 19 写）；默认 core 14/25 |
| 安装 skill | 6（主 + 5 companion） |
| 方法 guide | 8 |
| agent-facing skill 包 | 51,303 B |
| src/core 模块 | 41 |
| 测试文件 / 用例 | 117 / 519 |
| 不同 check code | 74 |

### 发现

1. **Source 引用被四处独立解析/校验**：
   `util.mjs normalizeSource`（语法）、`tasks.mjs validateTasks`（PROJECT/RESEARCH/ADR/ROADMAP 存在性）、
   `coverage.mjs coverageFor`（invalidRefs、重复 ID）、`trace.mjs planTrace`（dangling refs）。
   `project.mjs sourceReferenceIdsFor` 又为 add/edit/runChecks 聚合一份。四种实现回答同一个问题。
2. **ADR 目录有 6 个独立读取者**：`adr.mjs`、`artifacts.mjs`、`gates.mjs adrDigest`、
   `docs.mjs`、`coverage.mjs adrReferenceIdsFromProject`、`trace.mjs adrFiles`。
3. **`plan coverage` 与 `plan trace` 重叠**：两者都读 PROJECT/RESEARCH/ADR/TASKS/ROADMAP，
   都报无效引用；trace 额外做引用计数与出口反向连接。0.24.0 的实现没有复用 coverage 的解析结果。
4. **契约不一致（不是纯冗余）**：同一模板项目上 `trellis plan coverage --strict` 退出 3
   （M0 的 exit-2/3 与 M1 未覆盖），而 `trellis gate G3 --approve` 成功，因为 G3 只对
   active milestone 的未覆盖项判 fail，其余是 warn。两处对“计划是否完整”定义不同。
5. **视图重叠**：`status` = checks + next 摘要 + health；`report` 再调 status 并加 gaps/metrics/
   progress/milestones/records；`brief` 与 `next` 各自再跑一次 runChecks；`doctor` 与 `check`
   都报 TASKS/EVIDENCE/LEASES 类健康码。消费者不同，但字段和计算重复。
6. **G6/G7 provenance 复制 integration 字段**（id/target/state/outcome）；账本已持久，
   只存 id 即可，任务/证据计数作为批准时快照是合理的。
7. **旧入口仍在**：`task report --state done`、`task derive`、`board strip` 已标 deprecated/expert，
   但仍是可执行表面。
8. **文档承载重复**：`PROJECT#AC-` 出现在 7 个文件（SPEC、README、README.zh、G0/G3 guide、
   TASKS/ROADMAP 模板），`ADR#` 6 个，`RESEARCH#F` 5 个。契约/方法/脚手架/翻译各有职责，
   但精确语法多处复述，除少数行为外没有一致性测试。

### 建议

- **P0 统一引用解析**：一个 resolver（解析、分类、对 PROJECT/RESEARCH/ADR/ROADMAP 快照解析），
  validateTasks 接收解析结果，coverage 与 trace 共用；ADR 文件枚举只保留一处导出。
- **P0 统一 strict 与 G3 的口径**：要么 strict 只对 active milestone 与编号验收失败，
  要么文档明确 strict 是更严格的规划纪律、不镜像 gate。
- **P1 trace 复用 coverage 输出**，只补它独有的遍历，不重复校验。
- **P1 provenance 只存 integration ids + total**。
- **P2 下个 major 移除 deprecated 入口**；README 的精确语法改为指向 SPEC。

### 不应动

`gate`/`evidence`/`lease`/`change`/`record` 对象、G0–G7 阶段、`status`（摘要）与 `next`
（唯一候选集）的分工、`verify`/G5/`task show` 共享同一证据引擎。


## 0.25.0 收敛记录（2026-12-18）

按 0.24.0 复核的 P0 做了两项收敛：

- **引用规则单一实现**：新增 `src/core/refs.mjs`（纯函数：语法、快照、逐族解析）。
  `validateTasks`、`coverageFor`、`planTrace` 都改为调用 `validateSourceRef`，
  不再各自维护一套 PROJECT/RESEARCH/ADR/ROADMAP 判断。
- **ADR 目录单一枚举**：`adr.mjs` 导出 `listAdrFiles`，artifacts、gates、docs、
  coverage、trace、project 全部复用；重复目录扫描删除。顺带删除已无调用者的
  `util.listDir`。
- **strict 与 G3 口径统一**：`plan coverage --strict` 现在只在 G3 会阻塞的条件上
  退出 3（编号验收未连接、无效/重复引用、active milestone 未覆盖出口）；planned
  milestone 仍按 gate 语义作为建议项，非 strict 输出照旧列出。
- 测试 520/520；覆盖率门、health、负控全过。

仍未做：trace 复用 coverage 的读取结果（两者现在共享规则但各自读文档）；
provenance 仅存 integration id；下个 major 移除 deprecated 入口。


## 0.26.0（2026-12-18）

继续收敛：`plan coverage` 与 `plan trace` 共用 `readProjectGraph`（PROJECT/RESEARCH/
ADR/ROADMAP/TASKS 只读一次、缺文档语义一致）；G6/G7 provenance 的 integrations 改为只存
id 列表 + 总数，明细仍由 `integrations.jsonl` 解析。测试 520/520。
仍保留：deprecated 入口（下个 major 处理）。


## 0.27.0（2026-12-18）

移除 `task derive`（完全被 `task add --parent/--follow-up-of` 覆盖）。同一轮复核后保留
`task report --state done` 与 `board strip`：前者是用已有证据关闭任务、且不伪造验证运行的
唯一路径（也是已 done 行补审计的受支持方式），后者是删除板列的唯一命令、无替代；两者仍分
别标 deprecated / expert。测试 519/519。


## 0.28.0（2026-12-18）

为跨文档重复的引用语法加一致性测试：扫描 SPEC/README/README.zh/AGENTS/主 SKILL/
G0–G3 guides/templates，任何 `PROJECT#A1`、`ADR#1` 这类漂移 token 会让测试失败；
CHANGELOG 作为历史记录豁免。测试内自带可失败的反例。测试 521/521。


## 0.29.0（2026-12-18）

清掉四项低价值残留：GATE_READS 并入 GATE_DEFS.reads；report 的 progress 与 next 直接投影
status，不再二次计数/复制；G6 的 TASKS_EMPTY 更名为 NO_TASKS_TO_INTEGRATE（板级语义保留）；
README/README.zh 的精确 Source 语法改为指向 SPEC §7。测试 522/522。


## 0.30.0（2026-12-18）

按用户决定删除 `task report --state done`（CLI/MCP；库层 reportTask 保留）与 `board strip`
（board stats 保留）。`task finish` 成为这两个接口上唯一的完成路径；`compact --board-only`
是常规板清理路径。帮助页、子命令列表、`--column` 选项与 meta 提示一并删除。测试 519/519。


## 0.31.0（2026-12-18）

恢复 `board strip --column` 为 expert 命令（0.30.0 删除后发现它是删列的唯一方式：
compact 不删列，手改只能安全删可选列）。保留 --dry-run、stderr note 与 meta.expert；
task derive 与 task report --state done 维持删除。测试 521/521。
