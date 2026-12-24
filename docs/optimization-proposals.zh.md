# Trellis 流程优化提案与落地边界

## 1. 文档目的

本文整理 Trellis 当前已经具备的能力、前一轮优化已经覆盖的内容，以及仍需要落地的流程改进。它用于指导后续 Agent 评估和实现，不代表文中所有提案已经完成。

本文重点处理开发者提出新需求之后，Agent 如何澄清、关联、拆分、确认和登记任务的问题，也记录 gate 审批、MCP 工具面和日常使用体验方面的优化边界。

## 2. 当前结论

G4 后的计划外需求可以从 `context --requirement` 进入评估，用 `--proposal` 起草方案，按开发者意见修订，再凭匹配的人工决议批量登记。第 13 节给出完整操作步骤。

Agent 和开发者共同判断语义重复、milestone 归属、验收目标与 ROADMAP 变动。已批准任务范围内的执行细化可直接使用 Parent 或 follow-up。普通单项登记仍依赖 Agent 主动遵循确认流程。

## 3. 已经具备的能力

以下能力已经存在于 Trellis 的契约、CLI、MCP 或已安装 skill 中。实现状态仍应以代码和测试为准。

- G0–G7 gate 和阶段流转
- PROJECT、RESEARCH、ARCHITECTURE、ROADMAP、TASKS、VERIFICATION 等项目文档
- Milestone、exit criteria 和 plan coverage
- Task 的 Source、Milestone、Scope、Acceptance、Verification
- Depends on、Parent 和 follow-up 关系
- `change add` 与 `task add --change`
- 审阅稿差异预览、局部修订、重新确认与批量登记
- `record`、`task ask` 和 decision 记录
- task claim、lease、evidence、report、finish
- `status`、`next`、`context`、`brief` 和 `plan trace`
- `TRELLIS_MAX_OPEN` backlog 上限
- scope overlap、依赖、环、Parent 层级和 lease 校验
- MCP 只读工具和受 `TRELLIS_MCP_WRITE=1` 控制的写工具
- MCP 默认工具集和 full 工具集都不暴露 gate approval
- gate approver 角色、gate 顺序、stale、blocked 和 waiver 校验
- task start 和 session 指针
- 一部分拒绝信息和高频命令提示优化

## 4. 仍未完整落地的能力

### 4.1 新需求评估入口

`context --requirement` 提供只读检索和影响预览，加 `--proposal` 生成审阅稿。对于 G4 后的计划外需求，Agent 在创建 task 或 change 前，需核对以下内容并补全方案，交给开发者确认。

- 需求摘要
- 当前理解的范围
- 验收条件
- 相关 backlog、task、record 和已有结论
- 是否已有任务可以承接
- 建议归属的 milestone
- 是否需要调整 ROADMAP 或 exit criteria
- 建议创建的任务
- 建议的 Source
- 建议的 Depends on、Parent 或 follow-up
- 需要开发者裁决的问题

### 4.2 计划外需求的开发者确认

G3 和 G4 可以审批一批计划和任务。`task add --from-decision` 和 `task add --from-proposal` 要求当前版本有对应的人工决议，普通单项登记只执行各自的结构和流程检查。

### 4.3 语义重复和承接判断

Trellis 可以检查结构化的 scope overlap 和依赖关系，但不能通用判断两个需求在产品语义上是否重复，也不能保证 Agent 认真阅读旧任务、records 和项目结论。

这部分应由 Agent 分析，必要时交给开发者裁决。不能把语义判断伪装成一个仅靠字段校验就能完全保证的硬门禁。

### 4.4 Milestone 和路线图建议

任务可以显式填写 milestone 和 Source，任务也可以追踪到 ROADMAP exit。Trellis 不会自动判断一个新需求应该属于 M0–M6 中的哪一个，也不会自动判断是否需要新 milestone 或路线图调整。

### 4.5 Gate 审批的宿主体验

MCP 不暴露 gate approval 是有意设计。它减少了 Agent MCP 工具面上的直接审批入口，但不能单独构成身份认证，因为 `--by role:name` 当前是自报字段。

`trellis context --approval --json` 和只读 MCP `trellis_context` 的 `approval: true` 已提供结构化审批请求。宿主还需实现确认界面、身份认证和授权执行。签名私钥由独立审批人保管。

## 5. 理想的新需求流程

```text
开发者提出需求
→ Agent 澄清范围与验收条件
→ 检查 backlog、相关 records、已有结论、Source 和现有任务
→ 判断是否已有任务可以承接
→ 建议归属哪个 milestone
→ 判断是否需要调整 ROADMAP 或 milestone exit criteria
→ 拆分一个或多个任务
→ 填写 Source、Milestone、Scope、Acceptance、Verification
→ 明确 Depends on、Parent 或 follow-up
→ 将处理方案交给开发者确认
→ 确认后登记 change 和/或 task
→ 按现有 Trellis 流程 claim、执行、验证和收尾
```

流程需要区分两类工作。

- 已批准任务范围内的执行细化，使用 Parent 或 follow-up，不重复走完整的新需求审批。
- 改变产品验收目标、milestone exit criteria、ROADMAP 或当前计划边界的新需求，先评估并确认，再登记为可执行工作。

## 6. 优化提案

### P0 统一新需求评估和确认入口

优先复用现有的 change、record、task、Source 和 gate 模型。不要为了形式完整创建第二套任务账本或平行审批文档。

入口至少应能表达需求理解、承接判断、milestone 建议、路线图影响、任务拆分、任务关系和待开发者裁决事项。未确认的计划外需求不应直接进入可执行任务队列。

如果现有 change 或 record 无法表达“待确认的处理方案”，再评估是否需要新增轻量对象或状态。新对象必须说明数据格式、兼容性、CLI/MCP 入口、迁移方式和清理规则。

### P0 明确计划内与计划外分流

- Parent 表示包含关系。
- Depends on 表示执行顺序。
- follow-up 表示执行期间发现的后续工作。
- 新需求不能因为“有一个 milestone”就自动派生 task。
- 计划外需求需要保留评估结果和开发者确认关系。
- 计划内 follow-up 不应被错误要求走完整 change 确认流程。

### P1 改善 milestone 和来源可发现性

在 `context`、`brief`、`task show` 或相关输出中，尽量显示任务关联的 milestone、ROADMAP exit 和 Source。

当需求无法映射到现有 milestone 时，应明确提示需要调整 ROADMAP。系统可以校验引用是否存在和是否覆盖，但不能替 Agent 自动选择正确 milestone。

### P1 改善 gate 命令和阻塞信息

- `next`、`status`、`context`、`brief` 显示真实允许的 approver 角色。
- 显示阻塞检查和对应的修复命令。
- 显示 approve 和 waive 的完整命令模板。
- 明确哪些 gate 允许 human、coordinator、reviewer 或 verifier。
- 明确 waiver 的 human-only 规则。
- 不把 `--by role:name` 描述成身份认证。

### P1 改善拒绝信息

拒绝信息应尽量同时给出失败原因、受影响对象、当前状态、下一步命令和需要 human 决定的问题。重点覆盖缺少 milestone、Source、Acceptance、Verification、G4、依赖、Parent、lease、backlog、plan coverage、stale、blocked 和 approver 角色错误。

### P2 宿主层审批确认

宿主可直接展示只读请求中的 Gate、任务、材料变化、证据、阻塞项和允许的角色。确认前用相同目录和角色刷新请求，若目标或内容已变化，交回审批人复核。宿主认证审批人身份并取得明确授权后，才能代其执行 CLI。

### P2 补齐文档一致性

同步 SPEC、README、中文 README、skill、MCP 文档和体验评估文档。必须避免以下误导。

- 不要写成 task 会自动从 milestone 派生。
- 不要写成 CLI-only 就是身份认证。
- 不要写成所有 gate 都只能由 human 批准。
- 明确角色字符串当前是自报身份。
- 明确 MCP 不暴露 gate approval 是工具面和职责分离设计。
- 明确宿主审批只有在能认证 human 时才形成真实授权边界。
- session 描述应说明任务本身不新增 active-task 字段，但 session 指针会写入 `.trellis/sessions.json`。

## 7. 不应削弱的约束

任何优化都必须保留以下规则。

- approver role 校验
- 产出者不得批准自己的 gate
- gate 顺序、stale 和 blocking check
- G5、G6 的独立检查
- decision 只能由 human answer
- waiver 需要理由并遵守 human-only 规则
- task 没有 passing evidence 不能 done
- report 不能替代 evidence
- claim、lease 和 scope 约束
- Parent、Depends on 和 follow-up 的现有语义
- 主 checkout 的 board canonical 规则

## 8. 实施要求

- 先读 AGENTS.md 和 SPEC.md，再检查 change、task、record、gate、skill、CLI、MCP 和测试实现。
- 先确认现状，再改契约或代码。
- 优先复用现有模型和函数。
- 保持 CLI、MCP、文件格式和已有调用方兼容。
- 不引入没有书面理由的运行时依赖。
- 不把 Agent 的语义判断伪装成程序可以完全保证的检查。
- 任何新增 blocking check 都必须添加一个证明它会失败的负向测试。
- 仅改善提示和可发现性时，不要增加不必要的硬门禁。
- 运行 `node --test` 和项目要求的健康检查。

## 9. 验收标准

- G4 之后的计划外需求有清晰、一致的评估与开发者确认路径。
- 已批准任务内的合理 follow-up 不被强制走完整新需求审批。
- 新需求能追溯到来源和 milestone。
- 任务关系字段得到正确使用。
- 语义重复和 milestone 建议的责任边界写清楚。
- gate 审批工具面边界保持不变。
- gate、MCP、CLI 和文档对身份边界的描述一致。
- 拒绝信息能指向可执行修复动作。
- 新增硬门禁有负向测试。
- `node --test` 通过。

## 10. 需要明确保留的能力边界

Trellis 可以证明引用、状态转换、依赖、证据和 gate 条件符合规则，但不能仅凭通用协议证明以下事项。

- 两个需求在产品语义上是否重复。
- 某条需求最适合哪个 milestone。
- 需求是否真的改变了产品验收目标。
- verification command 是否充分覆盖真实业务目标。
- 外部日志或外部系统提供的证据是否真实。
- `--by role:name` 对应的调用者是否真实拥有该身份。

这些判断需要 Agent 分析、human 决策或接入具备身份认证的宿主系统。

## 11. 参考位置

- `SPEC.md`
- `README.md`
- `README.zh.md`
- `skills/trellis/SKILL.md`
- `src/mcp/server.mjs`
- `src/core/gates.mjs`
- `src/core/project.mjs`
- `src/core/hints.mjs`
- `docs/usage-experience-evaluation.zh.md`
- `docs/code-evaluation.zh.md`

## 12. 现状核对与本轮落地记录

本节记录早期提示与可发现性改动。审阅稿的最新校验与操作见第 13 节。

### 12.1 文档判断核对结果

- 第 3 节已具备能力、第 4 节未完整落地能力、第 7 节不应削弱的约束与代码一致。
- `src/mcp/server.mjs` 的 core（26 工具含写）与 full（43 工具）均不含 gate approval；`test/mcp.test.mjs` 有对应断言。
- SPEC、README、中文 README、SKILL 均未声称 task 会自动从 milestone 派生（SPEC §7.16 明确 `task derive` 已退役，`SKILL.md` 要求显式登记任务），也未把 `--by role:name` 写成身份认证（SPEC §9 明确 self-declared、not a credential）。
- 第 4.5 节的只读审批请求已提供。宿主仍需负责独立确认和身份认证。

### 12.2 早期实现（提示与可发现性）

- `next`、`status`、`brief`、`context` 共享审批目标和允许的角色。G5 指定 `--task`，stale gate 默认提示重新批准。两者均省略豁免模板，人类可显式给出理由豁免。
- `brief.task`、`context.tasks.active`、`next --context` 任务卡片补充 `milestone`、`source` / `effectiveSource`；文本输出同步显示。
- `context` 新增只读 `intake` 指引，列出检查 backlog、records、已定结论、`plan coverage`，以 global decision 记录方案、由 human `record resolve` 确认、再用 `change add` + `task add --change` 登记计划外工作；不新建账本、不阻塞命令。
- `task show --context` 文本输出补充 `milestone`、`effectiveSource` 与 gate approvers / waive 命令。`docs/usage-experience-evaluation.zh.md` 顶部增加 v0.31.0 历史基线提示，避免把已实现建议误当缺口。
- `skills/trellis/SKILL.md` 新增「G4 后新需求」流程：先检查 backlog、现有任务、records 与结论，判断重复/承接/milestone/ROADMAP 影响，记录为 global decision 并交 human 确认；已批准任务内的细化继续直接用 `--parent` / `--follow-up-of`。
- `test/requirement-intake.test.mjs` 覆盖从确认到 G6 的命令链、stale 重新审批、approver/waive 模板、milestone/Source 可发现性、`task show --context` 文本输出，并验证 follow-up 与 change 路径未被新增门禁阻断。

### 12.3 仍未实现（保留为设计/宿主边界）

- **P0 覆盖所有单项登记入口的确认校验**。`context --requirement` 提供评估材料，skill 要求先确认。`task add` 仍允许直接登记符合结构要求的任务，计划外工作是否经过确认依赖 Agent 和开发者遵循流程。
- **P2 宿主层审批确认**。宿主需认证审批人身份、展示待审范围并取得授权，再执行 CLI 或提交可验证凭证。
- `change` 对象仍只有 `title/scope/acceptance/spec`；本轮未扩字段，避免改变 `changes.jsonl` 格式。

### 12.4 责任边界与硬门禁

- 只能由 Agent 或 human 完成：语义重复判断、已有任务能否承接、milestone 归属建议、ROADMAP/exit criteria 是否需要调整、开发者确认。
- Trellis 硬门禁：approver role、产出者不得自批、gate 顺序/stale/blocking、G5/G6 独立检查、decision 仅 human answer、waiver 仅 human 且有理由、passing evidence、claim/lease/scope、Parent/Depends on/follow-up 规则、canonical board。
- skill 与项目级规则：`context.intake` 指引、SKILL 中的新需求澄清步骤、AGENTS.md 的协议纪律；它们可被读取和遵循，不是程序强制。

### 12.5 早期评审修正的验证基线与兼容性

- `node --test` 通过 583 项，失败 0 项。
- `npm run health`：47 模块，0 cycle，0 layering violation，0 新增 dead export。
- `npm run check:negatives`：69 个 blocking code，69 个均有命名负控，未命名 0。
- `git diff --check`：通过。
- `trellis_task_add` 增加可选 `change` 参数，沿用 CLI 的校验。MCP 工具数量、任务表和账本格式兼容原有项目。
- 同进程并发 CLI 调用各自保留 `--session` 和 `meta.defaults`。设置 session 时，`task start` 将任务指针写入 `.trellis/sessions.json`，租约决定执行权。

## 13. P0 新需求评估与确认的操作指引

每次提审用一条全局决议记录完整方案，批量登记校验对应版本。流程复用 `.trellis/records.jsonl` 中的 global decision record、`changes.jsonl`、TASKS 表的 `Source`/`Milestone`/关系字段，以及现有 human-only `record resolve`。

### 13.1 为什么不需要新对象

- `record add --kind decision --global` 已经能表达项目级“待确认的处理方案”：有稳定 `R-NNN`、文本、创建者、时间和后续 human 决议。
- `record resolve --by human:<name> --follow-up required|none` 已经是 human-only 的确认事件，并进入 `status`、`report`、`G6` 与 `context` 的 open records / conclusions。
- `change add` + `task add --change C-NNN` 已经能登记 G4 之后的计划外工作，且 `CHANGE#C-NNN` 被排除在 G3/G4 计划摘要之外。
- `Source` 已支持 `RECORD#R-NNN`、`ROADMAP#Mx/exit-N`、`PROJECT#AC-N`、`RESEARCH#F-N`、`ADR#NNNN`、`CHANGE#C-NNN`，足以串起提案、确认、路线图与任务。

只读评估直接读取这些来源。开发者需要裁决时，用现有 global decision 留下方案与结论。

### 13.2 决议、方案快照与任务关联

1. **待确认方案**用 `record add --from-proposal <file|-> --by <role>:<name>` 提审。同一条 `add` 事件保存 `text` 和可选的 `proposal` 快照。
   - 纯文本决议仍可用 `record add --kind decision --global --text "<proposal>" --by <role>:<name>`。
   - 写入 `.trellis/records.jsonl` 一条 append-only 事件：`{ type: 'add', id: 'R-NNN', kind: 'decision', text, proposal?, fromTask: null, severity, owner, createdAt, by }`。
   - 建议 `--text` 采用固定小节，便于 `record list` / `search` 阅读：
     `需求摘要；理解的范围；验收条件；已检查的 backlog/records/结论；是否有可承接任务；建议 milestone；ROADMAP 或 exit criteria 影响；建议任务拆分与 Source；Depends on/Parent/follow-up 关系；待开发者裁决的问题。`
   - `severity` 默认 `medium`，可用 `--severity high` 标记阻塞级决策；`--owner` 可指定负责确认的人。
2. **开发者确认**：`record resolve R-NNN --resolution "<decision>" --follow-up required|none --by human:<name>`
   - 追加 `{ type: 'resolve', id, resolution, at, by, followUp }`；只有 `human` 角色可解析 decision，且不提供 CLI/MCP 绕过。
   - `--follow-up required` 表示确认结果要求后续任务；`G6` 会检查是否存在 `Source` 含 `RECORD#R-NNN` 的任务。
3. **登记计划外工作**。核对裁决接受原稿后，用 `task add --from-decision R-NNN` 一次登记整批任务。`--change new` 根据原稿创建变更，`--change C-NNN` 关联已有开放变更。手工登记时可用 `change add` 后接 `task add --change C-NNN --milestone <M> --source "RECORD#R-NNN,ROADMAP#Mx/exit-N" ...`。
   - `changes.jsonl` 保持现有字段不变；若确认要求调整 ROADMAP 或 exit criteria，先由 coordinator/human 编辑文档并让相关 gate 按既有 stale 规则重新批准，再登记任务。
4. **计划内执行细化**：不写 global decision，直接 `task add --parent <T-NNN>` 或 `--follow-up-of <T-NNN>`（现有 containment/ordering 规则继续生效）。

### 13.3 操作顺序

```text
开发者提出新需求
→ Agent 澄清范围和验收条件，读 status/next 与 context --requirement "<需求>" --json
→ 复核任务、来源、已有定论和里程碑验收项，必要时用 task list、record list、search、plan coverage 补查
→ 判断：已有任务能否承接 / 是否计划内执行细化 / 是否改变验收目标或里程碑
→ 计划内细化：直接 --parent 或 --follow-up-of，不走 change 确认
→ 全新的计划外需求用 context --requirement 加 --proposal 起草，核对来源、拆分、依赖和验收项
→ 已登记需求新增范围时先看 proposal impact，再用 proposal extend 起草增量，核对保留、修改和新增事项
→ 把完整稿的 --json 输出传给 trellis record add --from-proposal - --by <role>:<name> 提审，记下决议编号
→ human 确认工作：record resolve R-NNN --resolution "<decision>" --follow-up required --by human:<name>
→ 若无需工作，改用 --follow-up none 并结束流程
→ 按需调整 ROADMAP/exit criteria 并重新审批，若选中的验收项发生变化，修订方案后重新提审
→ 登记前若需缩小范围或删除草稿任务，用 proposal revise R-NNN --edits '<json>' --json 修订，增量稿则从原决议重新生成并提审
→ 用最终确认的决议编号执行 task add --from-decision R-NNN --change new --by <role>:<name>
→ 已有开放变更覆盖全部任务路径时改用 --change C-NNN。核对编号映射，运行 next --role executor --json
→ task start 领取，task finish 运行验证并登记证据，再按顺序提交 G5/G6 审批
```

`context.intake.commands` 提供操作模板，`skills/trellis/SKILL.md` 描述何时登记、确认和执行。

### 13.4 CLI / MCP 入口与兼容性

交接或恢复会话时先看 `trellis context --inbox`，MCP 使用 `trellis_context` 的 `inbox: true`。
按 `commands.proposal` 或 `commands.show` 读取完整提案与裁决，核对 `followUps` 中缺少 `RECORD#` 的任务登记事项。
关联任务全部取消时，G6 提醒复核。待办显示当前 Gate 的审批角色和排查或审批命令模板，
审批仍由独立角色通过 CLI 执行。

审阅当前 Gate 时，沿用待办查询的角色，运行 `trellis context --approval --json` 或向 `trellis_context` 传 `approval: true`。
`approval: null` 表示当前步骤没有待审 Gate。`changed` 标明触发重审的材料，`previous` 提供上次裁决。
G5 查看目标任务及证据，G6 查看未取消任务的证据与决议阻塞，G7 查看 G6 当时的结论。
有阻塞时 `actions` 为空，按 `blockers.items[].command` 排查。列表截断时可加 `--limit 0` 展开全部。

```bash
trellis context --requirement "批量导出报表" --scope src/export --milestone M1 --limit 3 --json
trellis context --requirement "批量导出报表" --proposal
trellis context --requirement "批量导出报表" --milestone M1 --proposal \
  --draft-tasks '[{"title":"导出接口","scope":"src/export","exit":1,"acceptance":"每份报表生成一个 CSV","verification":"node --test"},{"title":"下载界面","scope":"src/ui","exit":2,"dependsOn":["P1"],"acceptance":"支持多选下载","verification":"选择两份报表并核对文件"}]'
```

- 单项可直接传 `--scope`、`--milestone`、`--exit`、`--acceptance` 和 `--verification`。示例中的 M1 和验收项序号需按实际 ROADMAP 选取。多项共用里程碑，各自指定验收项。MCP 在 `trellis_context` 上用 `proposal: true` 和数组 `draftTasks`。
- `--proposal` 默认打印审阅稿，`--json` 返回 `data.intake.proposal`。先核对 `reuse`、`record` 和 `milestone` 的依据，再检查 `tasks` 的范围、来源、验收项正文和依赖。按 `questions` 补齐字段后重新生成审阅稿。`record add --from-proposal` 用原文登记全局 decision，human 裁决后核对是否照原稿执行。若裁决调整了拆分或验收项，按下方步骤修订并重新确认。
- 审阅稿开头展示 `proposal.diff`。先看拟新增任务数量与超出复用候选的路径，再看前置任务状态和可并行写入的重叠路径。重叠项显示总数和前 10 条，必要时缩小范围或补充真实依赖。租约单列，执行前用 `context` 再查。
- 例如 M0 三项中已有一项关联任务，P1 和 P2 同时引用另一项，预览显示 `1/3 → 2/3`。逐项核对已有任务与新增任务的验收目标，改选已勾选的验收项。关联数量只衡量 Source 覆盖，验收结论仍需证据。
- `task add --from-decision` 和文件导入方式在项目锁内校验整批任务，返回 `change`、`changeCreated`、`ids` 映射和 `nextCommand`。新变更合并任务路径与验收条件，`spec` 指向原决策。任务 Source 同时关联决策、里程碑验收项和变更。
- 写入报错时尝试回滚。若进程中断或回滚报错，先用 `change list --json` 和 `task list --full --limit 0 --json` 查找 `RECORD#R-NNN`。仅变更已写入时，核对后用 `--change C-NNN` 关联它。提示 `PROPOSAL_ALREADY_LINKED` 时核对已登记任务及其依赖。
- MCP 可向 `trellis_context` 传入 `requirement` 及可选的 `scope`、`milestone`、`limit`。`intake.assessment` 按任务、记录、变更、里程碑分组，默认每组 10 条。出现 `truncated` 时可用 `--limit 0` 查看全部命中。
- 先读 `reasons` 和任务的 `effectiveSource`，核对命中的关键词、路径或来源关系。再看父子任务、直接依赖与被依赖、里程碑验收项及其关联任务。传入 `scope` 时，`leaseConflicts` 单列重叠租约。没有命中时仍要核对 ROADMAP 和已有结论。
- `gates.alreadyStale` 列出已失效审批。`ifProjectChanges`、`ifRoadmapStructureChanges`、`ifChangeTaskAdded` 分别预览三种操作对已有审批摘要的影响。例如追加变更任务可能让已通过的 G6 失效，G3/G4 计划摘要会排除变更任务。实际修改后用 `status` 和 `next` 复核。
- MCP 向 `trellis_record_add` 传入 `proposal` 对象与 `by` 提审，由 human 确认并通过 `trellis_record_resolve` 记录决定。批量登记向 `trellis_task_add` 传入 `fromDecision`、`change` 和 `by`。`change` 填 `"new"` 或已有开放变更编号。单项登记可手填变更编号、`milestone` 和 `source`。Gate 审批仍由相应角色通过 CLI 完成。

#### 换会话后按决议编号接手

先核对方案再提审。下例假设 M1 的第 1 个验收项适用，编号请换成实际返回值。

```bash
trellis context --requirement "导出报表" --proposal --milestone M1 --exit 1 \
  --scope src/export --acceptance "按选择生成 CSV" --verification "node --test" --json | \
  trellis record add --from-proposal - --by coordinator:kim
trellis proposal show R-001
```

- `hasProposal: true` 表示有快照。`proposal show R-001 --json` 返回 `proposal`、裁决及 `history`。可把输出交给原有文件导入命令。MCP 向 `trellis_record_show` 传 `record` 与 `proposal: true`。
- 读取时重渲染快照并核对正文，内容不符时返回 `PROPOSAL_STALE`。历史纯文本决议返回 `PROPOSAL_NOT_STORED`，用 `record show` 读正文，用 `task add --from-proposal draft.json --decision R-001` 配合变更和操作者参数登记。原始文件也丢失时，重新起草、提审并确认。
- `proposal diff R-001 R-002` 对直接父子稿按修订映射追踪改号，其他版本按展示编号比较。依赖采用各自版本的编号。MCP 向 `trellis_record_show` 传 `record` 和 `compareTo`。比较只读，登记时仍复核当前计划和决议。

#### 追踪一份需求，或从手头的编号反查

```bash
trellis proposal status R-001
trellis proposal status T-002
trellis proposal status C-001
trellis proposal status M1 --json
```

MCP 用 `trellis_status` 并传 `{"proposal":"T-002"}`。从任何修订版都能看到同组裁决。
一个变更或里程碑下可以有多份需求，逐份核对 `history`、`changes` 和 `tasks`。若结果为空，
检查任务的 `effectiveSource` 是否包含决议，以及变更 Spec 是否直接引用决议。仅在正文提及编号、
共享变更、使用相同标题或存在 Depends on 都不会自动建立需求归属。

`done` 来自看板，`verified` 来自当前证据。若已完成任务缺少有效证据，按 `next.command`
执行 `trellis verify T-002`，用 `tasks[].coverage.items` 找到缺证的编号验收项。自由文本验收
参与整任务验证。已取消任务单列。`pendingReviews` 指向待 G5 的任务，`issues` 列出关联的
待决问题和跟进检查。`tasks_complete` 之后仍需核对项目级 G6、G7 及失效状态。

#### 已登记需求发生变化时先评估影响

```bash
trellis proposal impact R-001 --requirement "保留 CSV 并新增 Excel 导出" --scope src/export
```

MCP 用 `trellis_status` 传入 `{"proposal":"R-001","impact":"保留 CSV 并新增 Excel 导出","scope":"src/export"}`。
任务、变更和里程碑编号也可用来反查需求。多个需求分组展示，同一下游任务可能出现在多组。

1. 从 `history` 核对原始范围、修订和裁决。有待审或冲突时先查看 `trellis context --inbox`。
2. `scope` 只筛选起点。若导出的 API 任务被下载页依赖，即使下载页位于另一目录，也会按
   `dependsOn:T-002` 列出。`childOf` 和 `parentOf` 标识直接包含关系。`linked: false` 表示
   任务来自关联路径，保留原有归属。范围未命中时检查 `otherTasks`，或去掉范围重查。
3. 对照 `exits` 和 `coverage.items` 确认哪些旧承诺要保留，例如 CSV 格式、编码和下载行为。
   `passesToReview` 统计当前通过的证据，一条同时证明 A1、A2 的证据只计一次。旧证据能否
   覆盖 Excel 由评审者判断。`textMatch` 仅是检索线索。
4. 逐项核对重开对 G5 的影响、修改验收文字引起的内容漂移、新增变更任务对 G6 的影响，
   以及改动 ROADMAP 结构对 G3/G4 的影响。已失效项见 `gateImpact.alreadyStale`。
5. 先向开发者说明保留哪些验收项、哪些任务可复用、是否需要重开任务或调整路线图。
   例如保留 `T-002` 的 CSV 导出，修改待领取的下载页 `T-003`，另加一项 Excel 导出。确认第 1 项退出条件仍适用后提审。

**已完成的 CSV 导出需要改编码并支持 Excel 时**

假设 `T-002` 已通过 G5，A1 要求 CSV 可下载，A2 要求 UTF-8 带 BOM。先用 `proposal show R-001`
对照原审阅稿和当前任务。`proposal impact` 根据当前看板和证据给出建议，编码约定是否改变由开发者确认。
JSON 的 `reviewPlan` 将建议汇总为 `keep`、`reverify`、`regression`、`checkContext` 和
`reopenCandidates`。它还包含下一步起草命令和确认问题，适合直接作为开发者审阅稿的骨架。
这份汇总不会写入任务、证据或审批状态。

| `tasks[].review.action` | 复核与处理 |
| --- | --- |
| `keep` | 以 A1、A2 为基线。若新要求改为无 BOM，保留旧任务记录，在增量稿明确替换 A2 的新规则，同时写入 A1 的回归验证。为 XLSX 单独写验收和验证。 |
| `reverify` | 先看 `checks`、`stale` 和 `review.uncovered`。有失败证据时查明原因，缺证或仅有旧版本证据时按 `verification` 复测，登记带 `--proves` 的结果，再用 `review.verifyCommand` 查覆盖。 |
| `regression` | 若导出接口变化，回归已完成的下载页，核对 ZIP 中的文件名、格式和编码。跨需求任务按原归属协调复测。 |
| `check_context` | 仅通过 Parent 关联时先核对共享验收，按实际受影响的范围决定复测项。 |

若原约定仍要求 BOM，且复测确认旧实现漏写 BOM，向开发者说明缺陷后，用起点任务的
`review.reopenPreview` 预演。替换身份和原因，例如以下命令。

```bash
trellis task report T-002 --state todo --by coordinator:kim --note "原 A2 要求 BOM，当前 CSV 缺失 BOM" --dry-run
```

实际重开会清除该任务的 G5 记录，保留证据历史。领取后修复、重新验证并申请独立评审。
G6 检查会报告未完成任务，单独重开不会使摘要过期。若 G6 已豁免，核对豁免范围和有效期。
新增任务的影响另见 `gateImpact.ifChangeTaskAdded`。

可直接向开发者确认「CSV 下载继续保留。请确认新编码规则是否取代原 A2，哪些客户端仍需兼容？
建议把编码变更和 XLSX 拆成两项，回归下载页。两项是否都纳入本次里程碑？」

**保留 CSV、调整待领取的下载页并新增 Excel 时**

```bash
trellis proposal extend R-001 --requirement "保留 CSV 并新增 Excel 导出" \
  --edits '{"T-003":{"acceptance":"下载包包含 CSV 和 XLSX","dependsOn":["T-002","P1"]}}' \
  --draft-tasks '[{"title":"Excel","scope":"src/export/excel","exit":1,"acceptance":"导出有效 XLSX","verification":"npm test","dependsOn":["T-002"]}]' \
  --json | trellis record add --from-proposal - --by coordinator:kim
```

增量稿中的 `Keep` 列出直接关联且保留的任务，`Update` 展示字段前后值。可修改直接关联原决议、
未领取且处于 `todo` 或 `ready` 的变更任务，字段限于 `acceptance`、`verification` 和 `dependsOn`。
依赖列表整体替换，保留旧依赖时需显式写出。已经完成或执行中的任务另行评估。MCP 使用
`trellis_context({extend: "R-001", requirement, edits, draftTasks})`。

若新决议为 `R-002`，用 `trellis proposal diff R-001 R-002` 对照开发者意图。待开发者对
新决议裁决为 `required` 后再运行以下命令。

```bash
trellis task add --from-decision R-002 --change new --by coordinator:kim
trellis proposal status R-001
```

登记时把 `P1` 转成实际任务编号，保留旧任务 ID、旧决议和变更来源。若被改任务或其退出条件
在提审后变化，重新执行 `proposal impact` 并从已登记决议生成新稿，请开发者重新确认。

#### 修订后重新确认

例如三项任务中保留 P1，缩小 P2 范围并删除 P3。先预览完整审阅稿的修订，核对差异后提审。

```bash
trellis proposal revise R-001 --edits '{"P2":{"scope":"src/ui/download"},"P3":null}' --json | \
  trellis record add --from-proposal - --by coordinator:kim
```

1. `--edits` 支持 `title`、`scope`、`acceptance`、`verification`、`exit` 和 `dependsOn`。删除前置项时，用原编号改指其他任务，或明确传入 `dependsOn: []`。整批改选里程碑用 `--milestone`。MCP 用 `trellis_context` 的 `fromDecision` 和 `edits`。
2. 核对 `revision.keys` 的编号映射和 `revision.changes` 的逐字段差异。依赖差异两侧都用原编号，最终 `tasks` 和 `diff` 使用新编号。复查新范围、租约冲突和验收项覆盖。
3. `revision.bases` 逐版保留原文摘要。系统自动匹配原文一致的全局决议，命中多条时在 `context` 里用 `--decision` 选择原决议。未提审的原稿只保留摘要。
4. 开发者裁决旧版待审决议，再用新决议编号确认修订稿。新稿裁决为 `required` 后，旧稿批量登记会返回 `PROPOSAL_SUPERSEDED` 并提示修订决议。单纯预览、提审或裁决为 `none` 时，原决议仍按原有规则生效。
5. 核对裁决确实接受最新版，运行 `task add --from-decision <新决议编号> --change new --by coordinator:kim`。任务 Source 同时引用新决议和历次需跟进的决议，供 G6 追溯。已登记过的决议会触发 `PROPOSAL_ALREADY_LINKED`。

#### 并行修订时选定一稿

假设 R-001 需要跟进，R-002 和 R-003 各自修订了它，开发者又分别要求跟进。三项都尚未登记任务。
此时旧稿返回 `PROPOSAL_SUPERSEDED`，两份修订稿分别返回 `PROPOSAL_CONFLICT`。
运行 `trellis context --inbox`，同一阻塞级别下优先展示现行版本。即使只显示一项，仍可通过
`revision.conflictsWith` 找到另一稿。逐份核对 `record show` 中的范围、验收项和裁决。

若开发者倾向 R-002，执行以下命令。

```bash
trellis proposal revise R-002 --reconcile --json | \
  trellis record add --from-proposal - --by coordinator:kim
```

新稿仅沿用 R-002 的任务。`revision.reconciles` 列出 R-003，`revision.bases` 保留各版本的决议和摘要。
若 R-003 还有必须实现的内容，先用 `--edits` 修订所选任务或重新拆分，核对后提审。
MCP 在 `trellis_context` 传 `fromDecision` 和 `reconcile: true`。

假设新决议是 R-004，开发者确认它能承接全部跟进要求并裁决为 `required` 后，运行
`trellis task add --from-decision R-004 --change new --by coordinator:kim`。
最终任务 Source 引用四条决议。预览和待审期间冲突仍在，登记前若又确认了其他分支，需重新核对。

### 13.5 清理规则

- 待确认方案被 human `record resolve` 后自然转为已解析记录，留在 append-only 账本中供审计与 `plan trace` 追溯，不删除。
- 若方案被否决，解析文本写明否决原因并选 `--follow-up none`；不创建 change/task。
- 若方案转为工作，关联任务在 `Source` 中引用 `RECORD#R-NNN`；`change archive` 仍要求链接任务全部 `done` 或 `canceled`。
- 过期或废弃的开放决策由 human 解析关闭；`G6` 在开放 decision 或 `required` 后续任务缺失时继续失败。

### 13.6 责任边界（不伪装成程序保证）

- **审阅稿**在分页前寻找文本或来源记录命中的开放任务，优先展示该任务 Source 引用的记录。仅路径重叠时提示检查范围和租约。草稿校验显式验收项和依赖引用，允许保留待确认问题。已有任务能否承接、是否需要改动 ROADMAP 仍由 Agent 和开发者核对。
- **程序检查**包括 Source 语法、引用和结构覆盖、任务关系、证据与 gate 规则。解析 decision 要求声明 `human` 角色。G6 检查 `required` 决议是否有关联 `RECORD#` 的任务。评估结果仅供审阅，执行候选仍以 `next.tasks` 为准。
- **Agent 必须完成但程序无法通用保证**：语义重复检查、是否认真读过 backlog/records/旧结论、已有任务能否承接、milestone 归属建议、是否真的改变产品验收目标、任务拆分是否合理。
- **human 必须完成**：确认处理方案、裁决范围与验收变更、批准受影响的 gate；宿主若要形成真实身份边界，需自行认证 human 后代执行 CLI 或提供可验证凭证。

`--from-decision` 和 `--from-proposal` 复核原稿正文、全局决议与 human 声明、`followUp=required`、启用的计划门禁、变更范围、未关闭且正文一致的验收项、依赖及积压上限。`required` 只表达需要跟进，裁决正文是否接受原稿仍由操作人核对。

### 13.7 若未来需要对所有建单入口强制确认

只有在记录表明“未确认的计划外需求确实进入了可执行队列”并造成实际问题时，才考虑新增阻塞规则。届时须明确新对象或字段的复杂度理由，并为每个新 blocking check 添加证明它能失败的负向测试；同时保留计划内 `--parent` / `--follow-up-of` 的直通路径与现有 CLI/MCP 兼容。本轮不实现该门禁。
