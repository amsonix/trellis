# Trellis 规范（中文参考）

> **本文件是参考译本，英文版 [`SPEC.md`](SPEC.md) 是唯一权威。**
> 如果两者冲突，以英文版为准，并按 bug 处理。本译本省略了示例与部分论证，
> 保留每条规则的约束。

**状态：** 草案，0.2.x。
**范围：** 面向 agent（或 agent 与人的混合团队）的项目构建协议：阶段、产物、
门禁、角色、任务与证据。

参考实现在 `src/`，机器可读子集在 `schema/`。

---

## 1. 目的

agent 会写代码；难的是知道**建什么、按什么顺序、拿什么证明、什么时候停下来问人**。
协议把这五个问题显式化、可检查：

| 问题 | 答案 |
|---|---|
| 我在哪 | `Project.stage` |
| 现在必须存在什么 | `Profile.requiredArtifacts[stage]` |
| 完成是什么意思 | `Acceptance` + `Verification` + `Evidence` + `Gate` |
| 我可以写哪里 | `Role` + `Task.scope` + `Mandate` |
| 下一步做什么、谁批准 | `next` + `Gate.approvers` |

## 2. 非目标

- 替代代码评审、CI 或人的产品决策；
- 跨机器调度任意 DAG；
- 生成架构内容或文字；
- 充当安全边界（guard 是提交时检查，人可以手改文件）。

### 本地客户端

- `trellis ui [dir] [--port <n>]` 在 `127.0.0.1` 展示单个已初始化项目。端口 0 由系统分配。
  静态资源与快照只接受 GET 与 HEAD。`/api/v1/snapshot` 要求 `X-Trellis-Console: 1`，校验 Host 和存在时的 Origin，拒绝跨站请求。
  读取不得修改证据、租约、审计或锁。服务在两秒预算内比对读取前后的输入清单，最多重试一次。
  持续不稳定返回 503。期间修改又还原的内容可能无法识别，不保证事务隔离。
- 本机 `/api/v1/control/` 使用相同的 Host 和 Console 请求头检查。GET session 获取轮换的一次性随机值，GET status 查询运行。
  POST preview、start、pause、cancel 还要求严格同源的 Origin 和一次性 `X-Trellis-Console-CSRF` 请求头。控制结果写入审计。
  预览可保存待确认记录，不启动宿主。启动与 CLI 共用计划复核并消耗五分钟有效的一次性授权。暂停阻止新分发，取消针对当前运行。
  无法确认退出时，运行状态为未知，需操作者核实。仅限可信本机，不得转发端口。
- 前台页面每两秒尝试一次刷新，最多一项请求在途。请求失败标记异常，八秒后快照过期，旧内容保留为历史参考。
- `trellis run` 默认只预览。使用 `--authorize` 确认分配后，前台协调者按每批两个重新读取 `next`，仅分发新就绪的执行任务。
  子执行者独立领取，提交证据和报告。协调者复核后传递上游引用。遇人工决策暂停新分发，中断后不得擅自释放租约或重试。
- 工程状态、进程观测和模型身份分别判定。`.trellis/tmp/runtime/` 下的 v1 摘要八秒后过期，缺失或过期均显示未知。
  `requested` 表示请求路由，`resolved` 表示宿主选择，`verified` 需要可核实的执行回执。
  DSH 只接受 `configured`。现有适配器无法证明实际执行的两个模型不同。进程成功和模型自述均不能取代证据或审批。

## 3. 事实来源

1. 固定的 `<project>/.trellis/` 保存产物；其中的 Markdown 是事实来源。
2. 同一目录保存账本：`state.json`、`evidence/T-*.jsonl`、`leases.json`、
   `leases.archive.jsonl`、`audit.jsonl`。`reindex` 可从产物重建 state。
3. 任务是 `.trellis/docs/TASKS.md` 中的一行；租约是独立记录。
4. gate 是审批事件，记在 state 里，不是文件。
5. `init` 可跑在已有项目上：创建 `.trellis/`（以及一次性的
   `.agents/skills/trellis/SKILL.md`），从不覆盖已有文件，并拒绝非空的
   `.trellis/`。

## 4. 阶段

```text
intake → discovery → architecture → plan → ready → executing → integrating → releasing → maintained
```

G4 后，非空看板上全部任务已完成或取消时进入 integrating。G6 通过后若新增任务使集成审批失效，`next` 会先引导执行和 G5 评审，再提示重批 G6。未取消任务的 G5 豁免到期时，`check` 报 `GATE_WAIVER_EXPIRED`，G6 和 G7 都会拒绝批准。重新评审或续期后可沿用仍有效的 G6。

## 5. 门禁

| Gate | 阶段 | 批准者 | 必需产物 |
|---|---|---|---|
| G0 Scope | intake | human | PROJECT |
| G1 Research | discovery | architect, human | RESEARCH |
| G2 Architecture | architecture | architect, human | ARCHITECTURE + ADR |
| G3 Plan | plan | human | ROADMAP, TASKS, VERIFICATION |
| G4 Ready | ready | coordinator, human | 任务图 |
| G5 Task review | executing | reviewer | 该任务的证据 |
| G6 Integration | integrating | verifier, human | 未取消任务全部完成、证据通过且满足启用的 G5 |
| G7 Release | releasing | human, operator | OPERATIONS |

规则：

1. 项目 gate 必须按 `G0, G1, G2, G3, G4, G6, G7` 顺序批准；G5 按任务，
   但要求 G4 已通过。
2. 批准者角色必须在 gate 的批准者列表中。
3. 有阻断检查时拒绝批准，检查结果在错误详情里。
4. 只有 human 能豁免（waive），必须写理由并记入审计。
5. 已通过的 gate 不能重复批准——除非它已 stale。
6. 批准时记录依赖产物的摘要（G2 含 `docs/adr/*.md`）。
7. 产物变化后 gate 变 **stale**：`check` 报 `GATE_STALE`，后续 gate 被拒，
   默认按 gate 顺序重新批准。人类可写明理由并显式豁免该 gate。豁免可到期。
   摘要对行尾空白和换行格式不敏感。
8. G3 只检查任务表是否存在。G4 的任务图包含 id、里程碑、角色、写域、依赖、父任务和来源，排除 Change 任务。标题、验收、验证文字变化触发内容漂移警告。coordinator、human 新增计划内任务或合法 follow-up 时，仅刷新仍有效且未签名的 G4 摘要。已签名的任务图发生结构变化时须重批 G4。
9. G5 预检失败时，`next`、`status`、`context` 和 `brief` 提示 `trellis verify <任务 ID>`。具名 `context --role executor:alice` 优先显示当前会话任务，再看本人持有的其他任务和可领取任务。

## 6. 产物

每份产物以 YAML front-matter 开头（id、project、stage、status、owners、
version、created），正文用二级标题组织。必需章节见英文版表格。

特殊检查：PROJECT.Acceptance 至少一条；ARCHITECTURE.Context 至少一个 Mermaid
（warning）；Containers 表需含 Container/Responsibility/Interface 列；
`docs/adr/` 至少一个 ADR（warning）。

## 7. 任务

表头：`| ID | Milestone | Title | Role | Scope | Depends on | Acceptance | Verification | Status | Priority |`

1. ID 唯一，形如 `T-001`。
2. Milestone 必须匹配 ROADMAP 中的 `## M...`。
3. Role 属于 human/coordinator/architect/executor/reviewer/verifier/operator。
4. Status 属于 todo/ready/in_progress/review/blocked/done。
5. Scope 是逗号分隔的路径前缀；`-` 不允许；前缀必须是相对路径，`..`、`*`、
   以 `/` 开头和反斜杠都会被拒绝。
6. Depends on 是任务 id 列表或 `-`。
7. Acceptance 说明什么必须为真；Verification 说明怎么检查。
8. 依赖图必须无环。
9. 可并发任务的写域重叠会触发警告，领取时由租约排除冲突。
10. Priority 为 `high`/`medium`/`low`；缺少整列或单元格时按 `medium` 处理。
11. `next` 先按 priority（高→中→低）排序，再按 id 排序。
12. done 需要至少一条 pass 证据且没有 fail；inconclusive 不算通过。
13. 新工作用 `task add` 加入：校验第 1–9 条后追加，记录 `task.added`。
14. 跟进（`--follow-up-of`）：继承父里程碑、写域在父范围内、依赖父任务、
    每父最多 3 个、最多 2 层，记录 `task.followUp`，按第 5 节的规则更新 G4。
15. `task ask` 登记 decision，任务保持原状态，只有 human 能回答。任务卡片和 `record list --related` 会关联有效 Source 中的 `RECORD#R-NNN`。未知记录产生 `TASK_RECORD_UNKNOWN` 警告。要求跟进的决定缺少关联任务时阻断 G6，只有已取消的关联任务时提示 `DECISION_FOLLOW_UP_CANCELED`。
16. `scope suggest` 读取消息中出现该任务 id（完整 token，不是子串）的提交，
    在其当前写域内给出文件级建议；
    只有 `--apply --by <role>:<name>` 才会写回，且只允许收窄。

状态转移：

```text
todo → in_progress | ready
ready → in_progress
in_progress → done | todo
done → in_progress | todo（重开时记录审计）
canceled → 终态（由 task cancel 进入）
```

`task cancel <T-NNN> --by human|coordinator --reason ...` 关闭不再需要的任务：
释放租约、记录 `task.canceled`，进入终态 `canceled`；它不满足依赖、不可再 claim，
G6 将其列为 warning 而不是要求证据。

`in_progress` 但没有租约的任务可以被接管：`task claim` 会接管，记录
`task.taken_over`，不改状态；`task recover --by human|coordinator --reason ...`
把它退回 `ready` 或 `todo`（记录 `task.recovered`）；`TRELLIS_NO_TAKEOVER=1`
关闭接管。

## 8. 证据

```json
{ "id": "EV-...", "taskId": "T-001", "kind": "test", "uri": "path|url|commit",
  "sha256": "...", "verdict": "pass|fail|inconclusive",
  "producedBy": "verifier:ci", "producedAt": "...", "note": "...", "agent": "..." }
```

- 存在 `.trellis/evidence/T-*.jsonl`，每个任务一个 append-only shard（add / retract）；
  旧的单文件 `evidence.jsonl` 在首次读取时迁移；
  可选 `proves` 字段写明这条证据要证明验收条件里的哪一句。日志中间行损坏
  视为错误；只有末尾没有换行符的半行可以按崩溃写入忽略。
- 本地文件在写入时计算 sha256；文件变化需要新证据。
- done 需要 pass 且没有 fail；inconclusive 不是 pass。
- 证据可以由 human/reviewer/verifier 带理由撤回；记录保留、不再计数；
  产出者不能撤回自己的失败。

## 9. 角色

| 角色 | 拥有 | 批准 | 不得 |
|---|---|---|---|
| Coordinator | 项目状态、任务图 | G4 | 写产品代码 |
| Architect | 架构、ADR、路线图 | G1, G2 | 写产品代码 |
| Executor | 任务写域内的代码/测试 | — | 批自己的 gate、改架构 |
| Reviewer | 评审意见 | G5 | 改进评审对象 |
| Verifier | 证据 | G5, G6 | 改被测代码 |
| Operator | 运维、部署 | G7 | 写产品代码 |

`--by role:name` 是自称；`TRELLIS_AGENT` 只做进程归因，不是凭据。

新审批和豁免（包括 G5 和豁免内嵌的身份）保留声明的 `identity.principal` 以及显式指定的 Agent 和会话标识，在签名前将 `identity.osUser` 设为 `null`。不改写历史记录；旧签名按原字段验证，改动其中的系统用户名会导致验签失败。

`state.json` 和 `audit.jsonl` 中的新 `project.init` 事件都将 `detail.dir` 记为 `.`、`detail.managementDir` 记为 `.trellis`。`init` 仍向调用方返回绝对路径 `dir` 和 `managementDir`。

新 Git 证据的 `worktree` 记录从项目目录到工作树根的相对位置（根目录为 `.`，下一级为 `..`）。库调用 `compact(root, { redactWorktrees: [evidenceId], dryRun: true })` 可预览选中且未签名的绝对路径记录，`evidence.redactedWorktrees` 只返回编号；省略 `dryRun` 时压缩并将这些字段置空。默认不脱敏，不更改签名字段、未选中的路径或已有归档，也不清理自由文本、迁移备份和版本历史。

## 10. 命令与退出码

CLI 是参考集成面。JSON 信封：`{ok,command,data}` 或 `{ok:false,command,error}`。
退出码：`0` 成功；`2` 用法错误；`3` 拒绝/检查失败/gate 阻塞；`4` 不可用。

写命令持有 `.trellis/.lock`，JSON 账本经临时文件重命名写入；超过 10 秒的锁
视为陈旧。

`next` 是循环契约：`kind=tasks` 且 `needsUser=false` 时可无人执行；
gate/评审/失效批准/阻塞/检查失败时 `needsUser=true` 并给 `reason`。

### 只读待办

`context --inbox`（MCP `trellis_context` 传 `inbox: true`）返回 `project`、`stage`、`role` 和 `inbox`。
待办模式与需求评估、审阅稿参数互斥。角色影响下一步选择和租约冲突，决议与 gap 覆盖整个项目。

- 仅当 `next` 选中 Gate 时，`gate` 才有值，包含任务、状态、失效标记、审批角色和阻塞检查。
  阻塞时 `command` 指向排查命令，预检通过时给出合适角色的审批模板。宿主执行前仍需独立裁决。
- `decisions` 包含全局和任务级待裁决记录。`followUps` 包含要求跟进但缺少 Source 引用或关联任务全部取消的决议。
  `gaps` 包含所有未关闭的 gap。各记录按 G6 规则标注 `blocksG6`，提供 `commands.show` 查看原文。
  待裁决记录另有 `required` 和 `none` 两种人工裁决模板。
  修订卡片展示需求摘要，`revision.bases`、`supersededBy` 和 `conflictsWith` 列出相关决议编号，
  冲突时提供 `commands.reconcile`。跟进项优先展示 G6 阻塞项，同一优先级内先展示当前版本。
  旧版尚未关联任务的跟进义务仍计入总数。
- `checks` 列出其他失败或不可用的项目检查。`leaseConflicts` 列出因租约冲突暂时无法领取的任务。
  每组列表含 `items`、`total`、`truncated`，包括 `gate.blockers`。`limit` 取非负整数，默认每组 5 条，
  0 展开全部。执行候选仍取自 `next.tasks`。

### 只读 Gate 审批请求

`context --approval`（MCP `trellis_context` 传 `approval: true`）返回 `project`、`stage`、`role` 和 `approval`。
与待办、需求评估和审阅稿参数互斥。沿用待办视图的角色和路由，当前步骤没有 Gate 时 `approval` 为 null。
查看请求时，旧版租约和证据文件保留在原处。

- 在待办 Gate 字段基础上，提供目标摘要 `summary`、指南命令 `guide`、摘要计算依赖 `artifacts`、
  阅读路径 `read`、上次裁决 `previous` 和触发重审的材料 `changed`。G3、G4、G6、G7 包含任务统计，
  G5 包含 `taskDetail`。
- `checks` 汇总当前 Gate 的预检。每项阻塞都有排查命令。存在阻塞时 `actions` 为空，`command` 指向首项排查。
  通过时 `actions` 按允许角色列出 CLI 模板，`command` 优先选用请求中符合条件的角色。
- G5 统计目标任务的有效及过期证据，G6 汇总所有未取消任务。已撤回证据排除在外。
  `evidence.total` 含其他提交上的 `stale` 条目。`passing`、`failing`、`inconclusive` 只计本次参与判定的证据，
  当前失败项优先展示。G7 的 `integration` 展示 G6 当时的裁决和留存的统计。
- `blockers`、`warnings`、`evidence` 沿用待办分页规则。预检和计数始终使用完整结果。
  宿主应在审批前刷新，交由独立审批人核对范围并执行 CLI。角色为自报信息。MCP 只提供请求，正式审批时 CLI 重新检查。

### 只读需求评估

`trellis context --requirement <文本>` 或 MCP `trellis_context` 的 `requirement` 参数
在结果中增加 `intake.assessment`。需求文本须非空，最多 2,000 字符。传入需求后可选填
`scope`（逗号分隔的相对路径）、`milestone`（如 `M1`）、`limit`（非负整数）。CLI 参数加 `--` 前缀。

`tasks`、`records`、`changes`、`milestones` 各自返回 `items`、`total`、`truncated`，
默认每组 10 条，0 表示全部。每项的 `reasons` 标明文本、路径重叠、已有关系或指定里程碑等匹配依据。
评估覆盖所有任务状态，展示有效来源、直接关系、里程碑验收项覆盖情况及指定范围的 `leaseConflicts`。
`gates` 列出已失效的审批 `alreadyStale`，并分别预览修改 PROJECT、调整 ROADMAP 结构、
追加变更任务对当前有效审批摘要的影响。

评估只读，结果供 Agent 与开发者判断复用、里程碑归属和验收变更。执行候选仍取自 `next.tasks`，
审批沿用现有角色与门禁规则。

### 需求审阅稿

传入需求后，`--proposal`（MCP `proposal: true`）增加 `intake.proposal`。CLI 默认输出其中的 `text`。
JSON 保留评估结果，方案包含 `requirement`、`phase`、`reuse`、`record`、`milestone`、`tasks`、
`questions`、`gates`、`leaseConflicts`、`diff` 和 `text`。复用候选从分页前的结果中选择，任务状态须为
`todo`、`ready` 或 `in_progress`，且任务本身或有效 Source 引用的记录有文本命中。里程碑建议依次
取显式指定的里程碑、候选任务的归属、ROADMAP 文本命中项。

单任务可选填 `acceptance`、`verification` 和 `exit`。拆分时用 `--draft-tasks` 传入非空 JSON 数组
（MCP 用数组 `draftTasks`）。每项必填 `title`，选填 `scope`（默认继承需求范围）、`dependsOn`
及上述三个单任务字段。使用数组时这三个字段只在各项内填写。所有草稿共用一个里程碑。
`exit` 要求显式指定开放的里程碑，并传入有效的正整数验收项序号。草稿返回对应的 `source` 和
`exitText`。缺失信息列入待确认问题。依赖可以引用未取消的已有任务或排在前面的临时编号
（`P1`、`P2` 等）。草稿不预留 ID。

`diff` 按起草时的完整任务板计算，独立于 `--limit`。`scope` 取各草稿应用默认值后的路径并集，
方案据此筛选租约。`outsideReuse` 列出复用候选范围外的路径。`dependencies` 列出直接依赖，
标明前置任务状态或 `draft`。`overlaps` 统计本批新增的 `TASK_SCOPE_OVERLAP` 任务与路径组合，
展示前 10 条，按直接或传递依赖排除已有先后顺序的写入。

缺少开放的目标里程碑时，`coverage` 为 null。否则 `before`、`after` 表示 `total` 条验收项中
登记前后有 Source 关联的项数，按验收项去重。`exits` 列出选中的来源、已有任务、草稿编号和勾选状态。
只有未勾选项可增加覆盖，已勾选项须在登记前改选。审阅人判断验收条件是否满足、是否需调整 ROADMAP。
导入时按保存的摘要核对原文，兼容历史上缺少 `diff` 的审阅稿。

### 修订完整审阅稿

`context --from-proposal <file|-> --edits <json>` 只读预览修订稿。MCP 的 `trellis_context`
接受 `fromProposal` 和 `edits`。原稿按下节导入规则校验。用原编号指定局部字段，`null` 删除整项。
依赖也用原编号。若仍有任务引用已删除项，需显式替换或清空依赖。至少保留一项，按原顺序连续重编号。
默认沿用原里程碑，`--milestone` 可整批改选。系统重读当前验收项，正文变动后可用 `{}` 刷新。
未知编号会被拒绝。普通修订要求任务或验收项发生变化。

`proposal.revision.keys` 给出新旧编号映射，删除项映射为 null。`changes` 逐字段对比，依赖两侧都用原编号。
`proposal.diff` 根据当前任务板重新计算修订方案的影响。`revision.bases` 从所选稿和它的历史版本开始列出原文的 SHA-256
摘要。只有正文完全匹配的全局决议才会关联，命中多条时用 `--decision`（MCP `decision`）指定原决议。
尚未提审的版本只保留摘要。修订稿保留首行 `Revision of `，其后以逗号和空格分隔
`RECORD#R-NNN@sha256:<摘要>` 或 `draft@sha256:<摘要>`，下一行以 `Draft for review: ` 引出需求。

修订稿需要新决议。预览或待审阶段仍可按原决议登记。human 将修订稿裁决为 `followUp: required` 后，
批量登记其列明的旧版本会触发 `PROPOSAL_SUPERSEDED`。登记时逐一核对原决议摘要与 human 裁决，
任务 Source 同时引用新决议和所有需要跟进的原决议，跳过裁决为 `none` 的版本。
任一需引用决议已关联任务时拒绝重复登记。历史决议保留原文和裁决。

若多个现行修订稿争用同一条尚未关联任务的 `required` 原决议，分别批量登记都会触发 `PROPOSAL_CONFLICT`。
现行稿指 human 已裁决为 `required` 且尚未被后续确认稿替代的版本。系统按全局决议编号和正文摘要核对修订关系。
待审稿、裁决为 `none` 的备选稿、仅共享 `none` 原决议的两个版本均不会触发该冲突。

用 `context --from-proposal chosen.json --decision R-002 --reconcile --json`（MCP `reconcile: true`）选定冲突中的一稿。
只读预览沿用所选稿的任务，允许省略 `--edits`。`revision.reconciles` 列出其他冲突决议，`revision.bases`
追加这些决议和各自的历史版本，按决议编号和摘要组合去重。开发者需确认所列任务足以承接全部跟进义务，
并对新稿重新裁决。登记时在项目锁内复查冲突，覆盖预览之后新确认的其他版本。

### 批量登记审阅稿

`record add --from-proposal <file|-> --by <actor>` 把审阅稿正文写入一条待裁决的全局 decision。
同一条 `.trellis/records.jsonl` 的 `add` 事件用可选字段 `proposal` 保存方案快照，记录视图用
`hasProposal: true` 标记。文件导入接受完整的 context JSON、`proposal show --json` 输出或
proposal 对象，`-` 表示标准输入。每批新增和修改合计 1–200 项，新增项须补齐标题、范围、验收、验证方式及
明确的里程碑验收项。按字段生成的正文须与保存的 `text` 一致，包括验收项全文。

- `proposal show R-NNN` 恢复方案与裁决，按修订或增量稿首行和正文摘要列出相关决议 `history`。
  读取时重新渲染快照，与正文不一致时返回 `PROPOSAL_STALE`。纯文本决议返回
  `PROPOSAL_NOT_STORED`，可用原始 JSON 登记或另提新稿请开发者确认。
- `proposal status <R-NNN|T-NNN|C-NNN|M0>` 和 MCP `trellis_status` 的 `proposal` 参数
  返回 `target`、`proposals` 和项目级 G6/G7 状态 `projectGates`。按通过摘要校验的修订或增量稿首行
  归并全局审阅稿。任务按有效 Source 中的 `RECORD#` 精确关联，Source 为空时沿 Parent 继承。
  变更按这些任务的 `CHANGE#` 或变更 Spec 的完整 `RECORD#` 关联。里程碑匹配已保存版本或关联任务。
  已知编号无匹配返回空列表，未知编号报错。历史纯文本审阅稿保留需求标题和任务关联。
  已取消任务单列。`progress.done` 统计看板已完成任务，`verified` 统计证据验证通过的任务，
  `covered` 和 `criteria` 分别统计有通过证据的编号验收项和全部编号验收项。撤回和提交版本
  过滤沿用 `verify` 规则。`pendingReviews` 列出证据通过且待 G5 评审的可评审任务，
  `issues` 收录关联的 G6 记录检查。`tasks_complete` 仅指关联任务完成。`next` 提供只读提示，
  领取资格仍以 `trellis next` 为准。
- `proposal impact <R-NNN|T-NNN|C-NNN|M0> --requirement "<变更>" [--scope <路径>]`
  沿用上面的需求查询。MCP `trellis_status` 接受 `proposal`、变更描述 `impact` 和可选 `scope`。
  每组从关联任务出发，指定范围时按路径重叠筛选起点。沿 Depends on 跨看板任务逐层查找下游，
  再补充直接父子任务，全程排除已取消任务。`tasks[].reasons` 给出关联依据，`linked` 标明归属，
  `otherTasks` 列出其余未取消的关联任务编号。`textMatch` 仅提示词面匹配。`exits` 限于有效
  Source 明确指向的本里程碑退出项，含继承引用。`passesToReview` 按候选任务统计当前通过的
  证据条数。`gateImpact` 及各任务的 `ifStructureChanges`、`ifTextChanges` 预测对当前有摘要的
  有效批准的影响。`ifReopenedClearsG5` 列出重开时会清除已通过或有效豁免 G5 的已完成任务。
  当候选中有已完成任务且启用了 G6 时，`gateImpact.ifTaskReopened` 说明集成检查或当前豁免
  的影响。重开保留已有证据。单独变更状态时 G6 摘要保持有效性原状。
  已完成任务的 `review.action` 优先建议复验阻塞的证据（`reverify`）。证据通过时，依次按
  起点保留原验收（`keep`）、下游回归（`regression`）、仅父子关联核对范围（`check_context`）
  给出建议。`review.uncovered` 列出缺证的编号验收项，`review.verifyCommand` 检查已登记证据，
  实际复测方法见 `verification`。仅起点提供 `review.reopenPreview`，供确认原验收未达标后
  预演重开。`reviewPlan` 按 `keep`、`reverify`、`regression`、`checkContext` 和
  `reopenCandidates` 汇总任务编号，并重复增量起草命令和确认问题。新增范围单独提请
  开发者确认。所有建议均为只读。
- `proposal extend R-NNN --requirement "<变更>" [--edits <json>] [--draft-tasks <json>]`
  只读起草增量。原决议须有方案快照、经 human 裁决为 `required` 且直接关联至少一项未取消任务。
  MCP `trellis_context` 使用 `extend`、`requirement`、`edits` 和 `draftTasks`。新增任务默认沿用原稿里程碑。
  `extension.keep` 列出其余直接关联且未取消的任务编号，`extension.updates` 列出待修改任务的原字段、
  新值和关联退出项。首行 `Extension of RECORD#R-NNN@sha256:<digest>` 绑定原稿正文摘要。
  新决议与原决议归入同一历史，原决议继续生效。增量稿有变动时从已登记的决议重新起草并提审。
- 可编辑任务须在 Source 中直接关联原决议和变更，有同里程碑未关闭的退出项，状态为 `todo` 或
  `ready` 且无租约。`edits` 用任务编号作键，可修改 `acceptance`、`verification` 或替换 `dependsOn`
  列表，空数组清空依赖。依赖可引用未取消的任务和新增的 P 编号。纯修改省略新增任务字段，纯新增省略 `edits`。
- `proposal diff R-001 R-002` 比较任务字段。直接增量稿对比现有任务修改前后的字段并列出新增草稿
  （`comparedBy: extension`），直接修订稿按修订映射双向对齐
  （`comparedBy: revision`），其他版本按各稿展示编号比较（`comparedBy: key`）。依赖使用各自版本的编号。
- `proposal revise R-NNN` 沿用 `context --from-proposal` 的编辑或冲突处理选项，只读预览。
  将 `--json` 输出通过管道交给 `record add --from-proposal -` 可发起新决议。
- MCP 提审向 `trellis_record_add` 传 `proposal` 和 `by`。用 `trellis_record_show` 的
  `proposal: true` 恢复，或用 `compareTo` 比较。修订向 `trellis_context` 传 `fromDecision`
  及 `edits` 或 `reconcile: true`。

`task add --from-decision R-NNN --change <new|C-NNN> --by <actor>` 在项目锁内恢复快照。
文件方式将 `--from-decision R-NNN` 换成 `--from-proposal <file|-> --decision R-NNN`。两者均要求对应全局
决策正文一致、由 human 裁决且 `followUp` 为 `required`。操作人须核对裁决是否接受原拆分。
程序复核启用的 G0–G4 门禁、开放变更的路径覆盖、开放里程碑及未勾选且原文一致的验收项、
依赖、积压上限和任务有效性。已有任务 Source 直接关联该决策时拒绝重复导入，含已取消任务。

增量稿须经 human 对新决议确认 `required`。登记在锁内复核原稿摘要、关联编号、被修改任务的原字段、
租约和退出项，再对合并后的看板校验依赖。被修改的任务保留原 Source，补上新决议和变更。新增任务引用
新旧两条决议。`task show` 的 `changes` 列出所有直接关联的变更，`change` 保留 Source 中第一条变更。
`updated` 返回使用实际编号的修改字段。`count`、`ids`、`tasks` 和积压上限仅计算新增任务。

`--change C-NNN` 关联已有的开放变更。仅审阅稿模式支持 `--change new`，为整批任务新建一条变更。
变更标题取需求原文，超过 200 字符、含换行或竖线时取首项任务标题。范围取任务路径并集。
单项验收沿用原文，多项按草稿编号汇总。超过 2,000 字符时改为引用决策，各任务保留完整验收条件。
变更的 `spec` 为 `RECORD#R-NNN`。

登记在项目锁内先校验整批数据，将临时编号映射到实际 ID，一次替换 TASKS，再逐项记录审计事件。
写入报错时在释放锁前尝试恢复任务表、变更和审计日志。进程突然终止可能中断这一过程。
新增任务默认为 `todo`、`executor`、`medium`，Source 关联决策、验收项和变更。任务表需要 Source 列。
返回 `ids`、`tasks`、`count`、`change`、`changeCreated` 和用于查询执行候选的 `nextCommand`。
MCP 的 `trellis_task_add` 在该模式接收 `fromDecision`（或 `proposal` 与 `decision`）、
`change`、`by` 和可选 `dir`。常规单任务、Parent 和 follow-up 沿用原有规则。

## 11. 检查与严重度

`pass` / `warn` / `fail` / `unavailable`。只有 fail 与 unavailable 阻断；
`check` 与 `status` 不写。

## 12. 租约

活跃租约在 `.trellis/leases.json`；释放后移入 `leases.archive.jsonl`。

- `task claim` 按任务写域取租约，冲突则拒绝；
- `task report --state done` 释放租约；
- `guard commit` 检查暂存路径（或显式 `--paths a,b`，避免并行 lane 共用 index）
  是否在写域内、是否被其他任务租用；
- `--observe` 只报告不阻断；
- 租约是建议性的，不是内核锁，也不是安全边界。

## 13. Profile

`generic`（默认）、`web-app`、`library`、`cli`。Profile 决定哪些产物必需。

## 14. 不变量

1. 没有 pass 证据就没有 done。
2. 没有角色能批准自己产出的工作。
3. 两个并发任务不能共享写域，除非有依赖。
4. gate 不能乱序批准。
5. `unavailable` 永远不算通过。
6. 每个写命令都追加审计。
7. `check` 与 `status` 不改状态。

## 15. 实现状态

已实现到 `0.2.x`：init、profile、产物检查、任务与 `task add`、受控跟进、
问题、gate 与失效摘要、证据与撤回、租约与归档、`guard commit`、`status`/
`check`/`next`/`brief`/`report`/`compact`/`reindex`、写锁、审计流、
`TRELLIS_AGENT`、MCP server。

尚未实现：measurement guard、文件级写保护、DSH 专用插件、SQLite/HTTP/多主机、
策略版本化与租约重验、图表渲染与链接检查、从路线图自动生成任务。

## 16. 版本

- `PROTOCOL_VERSION` 在 `src/core/constants.mjs`。
- state 里有 `SCHEMA_VERSION`，更新版本会被拒绝加载。
- `--json` 是契约：新增字段算 minor，删除/改名算 major。
- 模板随包版本走；项目保留自己的副本，升级包不会重写项目。
