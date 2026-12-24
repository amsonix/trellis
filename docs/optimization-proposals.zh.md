# Trellis 流程优化提案与落地边界

## 1. 文档目的

本文整理 Trellis 当前已经具备的能力、前一轮优化已经覆盖的内容，以及仍需要落地的流程改进。它用于指导后续 Agent 评估和实现，不代表文中所有提案已经完成。

本文重点处理开发者提出新需求之后，Agent 如何澄清、关联、拆分、确认和登记任务的问题，也记录 gate 审批、MCP 工具面和日常使用体验方面的优化边界。

## 2. 当前结论

Trellis 已经具备较完整的项目状态和执行治理能力，但新需求入口仍偏向“直接创建 task 或 change”。系统能校验结构、阶段、来源、依赖、scope、证据和 gate 状态，不能自动保证 Agent 已经完成语义重复检查、milestone 判断或开发者确认。

当前最值得补齐的不是更多任务字段，而是计划外新需求的评估和确认流程。已批准任务范围内的执行细化应继续使用 Parent 或 follow-up，避免重复审批。会改变产品验收目标、milestone exit criteria、ROADMAP 或当前计划边界的新需求，应先形成处理方案并获得开发者确认，再进入可执行任务队列。

## 3. 已经具备的能力

以下能力已经存在于 Trellis 的契约、CLI、MCP 或已安装 skill 中。实现状态仍应以代码和测试为准。

- G0–G7 gate 和阶段流转
- PROJECT、RESEARCH、ARCHITECTURE、ROADMAP、TASKS、VERIFICATION 等项目文档
- Milestone、exit criteria 和 plan coverage
- Task 的 Source、Milestone、Scope、Acceptance、Verification
- Depends on、Parent 和 follow-up 关系
- `change add` 与 `task add --change`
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

目前没有一个统一入口要求 Agent 在创建 task 或 change 前记录以下内容。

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

G3 和 G4 可以审批一批计划和任务，但目前没有通用机制要求每个 G4 之后的计划外需求，在正式登记可执行任务之前先由开发者确认处理方案。

### 4.3 语义重复和承接判断

Trellis 可以检查结构化的 scope overlap 和依赖关系，但不能通用判断两个需求在产品语义上是否重复，也不能保证 Agent 认真阅读旧任务、records 和项目结论。

这部分应由 Agent 分析，必要时交给开发者裁决。不能把语义判断伪装成一个仅靠字段校验就能完全保证的硬门禁。

### 4.4 Milestone 和路线图建议

任务可以显式填写 milestone 和 Source，任务也可以追踪到 ROADMAP exit。Trellis 不会自动判断一个新需求应该属于 M0–M6 中的哪一个，也不会自动判断是否需要新 milestone 或路线图调整。

### 4.5 Gate 审批的宿主体验

MCP 不暴露 gate approval 是有意设计。它减少了 Agent MCP 工具面上的直接审批入口，但不能单独构成身份认证，因为 `--by role:name` 当前是自报字段。

当前仍缺少宿主层的 human approval request。若未来实现，宿主必须能确认 human 身份，并由宿主代表该身份执行 CLI 或提交可验证的审批凭证。不能把 human 私钥放进 Agent 或 MCP server。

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

保留 MCP 不暴露 gate approval 的边界。可以让 Agent 通过只读 MCP 取得 gate 摘要、阻塞检查、允许的角色和命令，由宿主展示 human approval card。只有在宿主能认证 human 的情况下，宿主代 human 执行 CLI 才能形成实际的授权隔离。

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

本节基于当前代码（HEAD `20fa113` 之后的工作树）核对，不把提案当作已实现能力。

### 12.1 文档判断核对结果

- 第 3 节已具备能力、第 4 节未完整落地能力、第 7 节不应削弱的约束与代码一致。
- `src/mcp/server.mjs` 的 core（26 工具含写）与 full（43 工具）均不含 gate approval；`tests/mcp.test.mjs` 有对应断言。
- SPEC、README、中文 README、SKILL 均未声称 task 会自动从 milestone 派生（SPEC §7.16 明确 `task derive` 已退役，`SKILL.md` 明确「nothing is derived automatically」），也未把 `--by role:name` 写成身份认证（SPEC §9 明确 self-declared、not a credential）。
- 第 4.5 节「缺少宿主层 human approval request」仍成立；MCP 不暴露审批是职责分离，不是身份边界。

### 12.2 本轮已实现（提示与可发现性，无新增硬门禁）

- `next`、`status`、`brief`、`context` 显示真实允许的 approver 角色与 human-only `--waive` 命令模板；G5、stale gate 同样带 `approvers`。
- `brief.task`、`context.tasks.active`、`next --context` 任务卡片补充 `milestone`、`source` / `effectiveSource`；文本输出同步显示。
- `context` 新增只读 `intake` 指引，列出检查 backlog、records、已定结论、`plan coverage`，以 global decision 记录方案、由 human `record resolve` 确认、再用 `change add` + `task add --change` 登记计划外工作；不新建账本、不阻塞命令。
- `task show --context` 文本输出补充 `milestone`、`effectiveSource` 与 gate approvers / waive 命令。`docs/usage-experience-evaluation.zh.md` 顶部增加 v0.31.0 历史基线提示，避免把已实现建议误当缺口。
- `skills/trellis/SKILL.md` 新增「G4 后新需求」流程：先检查 backlog、现有任务、records 与结论，判断重复/承接/milestone/ROADMAP 影响，记录为 global decision 并交 human 确认；已批准任务内的细化继续直接用 `--parent` / `--follow-up-of`。
- 新增 `test/requirement-intake.test.mjs`（4 项），覆盖 approver/waive 模板、milestone/Source 可发现性、`task show --context` 文本输出，并验证 follow-up 与 change 路径未被新增门禁阻断。

### 12.3 仍未实现（保留为设计/宿主边界）

- **P0 统一新需求评估与确认的硬入口**：当前只有 skill/context 指引，没有专门命令或状态机强制 Agent 填写评估字段或阻止未确认的计划外 `task add`。按「不把 Agent 语义判断伪装成字段门禁」的要求，本轮不新增此硬门禁。
- **P2 宿主层 human approval request**：需要宿主认证 human 身份并代其执行 CLI 或提供可验证凭证；Trellis core/MCP 不实现身份认证。
- `change` 对象仍只有 `title/scope/acceptance/spec`；本轮未扩字段，避免改变 `changes.jsonl` 格式。

### 12.4 责任边界与硬门禁

- 只能由 Agent 或 human 完成：语义重复判断、已有任务能否承接、milestone 归属建议、ROADMAP/exit criteria 是否需要调整、开发者确认。
- Trellis 硬门禁：approver role、产出者不得自批、gate 顺序/stale/blocking、G5/G6 独立检查、decision 仅 human answer、waiver 仅 human 且有理由、passing evidence、claim/lease/scope、Parent/Depends on/follow-up 规则、canonical board。
- skill 与项目级规则：`context.intake` 指引、SKILL 中的新需求澄清步骤、AGENTS.md 的协议纪律；它们可被读取和遵循，不是程序强制。

### 12.5 验证与兼容性

- `node --test`：580 passed, 0 failed。
- `npm run health`：47 模块，0 cycle，0 layering violation，0 新增 dead export。
- `npm run check:negatives`：69 个 blocking code，69 个均有命名负控，未命名 0。
- `git diff --check`：通过。
- 兼容性：全部新增输出字段为增量字段，JSON envelope、CLI 参数、MCP 工具集、文件格式未变；未新增运行时依赖，也未新增 blocking check（因此无需新增负控）。

## 13. P0 新需求评估与确认的可复用设计（仅设计，未改代码）

本节给出不新增账本、不新增审批记录、不新增硬门禁的落地方案。它复用 `.trellis/records.jsonl` 中的 global decision record、`changes.jsonl`、TASKS 表的 `Source`/`Milestone`/关系字段，以及现有 human-only `record resolve`。

### 13.1 为什么不需要新对象

- `record add --kind decision --global` 已经能表达项目级“待确认的处理方案”：有稳定 `R-NNN`、文本、创建者、时间和后续 human 决议。
- `record resolve --by human:<name> --follow-up required|none` 已经是 human-only 的确认事件，并进入 `status`、`report`、`G6` 与 `context` 的 open records / conclusions。
- `change add` + `task add --change C-NNN` 已经能登记 G4 之后的计划外工作，且 `CHANGE#C-NNN` 被排除在 G3/G4 计划摘要之外。
- `Source` 已支持 `RECORD#R-NNN`、`ROADMAP#Mx/exit-N`、`PROJECT#AC-N`、`RESEARCH#F-N`、`ADR#NNNN`、`CHANGE#C-NNN`，足以串起提案、确认、路线图与任务。

因此不创建第二套任务账本、平行审批文档或新的状态机文件；新增内容仅是记录文本模板与操作顺序。

### 13.2 数据格式（全部为现有格式）

1. **待确认方案**：`record add --kind decision --global --text "<proposal>" --by <role>:<name>`
   - 写入 `.trellis/records.jsonl` 一条 append-only 事件：`{ type: 'add', id: 'R-NNN', kind: 'decision', text, fromTask: null, severity, owner, createdAt, by }`。
   - 建议 `--text` 采用固定小节，便于 `record list` / `search` 阅读：
     `需求摘要；理解的范围；验收条件；已检查的 backlog/records/结论；是否有可承接任务；建议 milestone；ROADMAP 或 exit criteria 影响；建议任务拆分与 Source；Depends on/Parent/follow-up 关系；待开发者裁决的问题。`
   - `severity` 默认 `medium`，可用 `--severity high` 标记阻塞级决策；`--owner` 可指定负责确认的人。
2. **开发者确认**：`record resolve R-NNN --resolution "<decision>" --follow-up required|none --by human:<name>`
   - 追加 `{ type: 'resolve', id, resolution, at, by, followUp }`；只有 `human` 角色可解析 decision，且不提供 CLI/MCP 绕过。
   - `--follow-up required` 表示确认结果要求后续任务；`G6` 会检查是否存在 `Source` 含 `RECORD#R-NNN` 的任务。
3. **登记计划外工作**：`change add --title ... --scope ... --acceptance ... [--spec "<确认结论与来源>"] --by <role>:<name>`，随后 `task add --change C-NNN --milestone <M> --source "RECORD#R-NNN,ROADMAP#Mx/exit-N" ...`。
   - `changes.jsonl` 保持现有字段不变；若确认要求调整 ROADMAP 或 exit criteria，先由 coordinator/human 编辑文档并让相关 gate 按既有 stale 规则重新批准，再登记任务。
4. **计划内执行细化**：不写 global decision，直接 `task add --parent <T-NNN>` 或 `--follow-up-of <T-NNN>`（现有 containment/ordering 规则继续生效）。

### 13.3 操作顺序

```text
开发者提出新需求
→ Agent 读 context/brief/status/next，检查 task list --ready、record list、search、
  plan coverage、已定结论与现有任务（语义判断）
→ 判断：已有任务能否承接 / 是否计划内执行细化 / 是否改变验收目标或里程碑
→ 计划内细化：直接 --parent 或 --follow-up-of，不走 change 确认
→ 计划外需求：record add --kind decision --global 记录评估与待裁决问题
→ human：record resolve R-NNN --follow-up required|none
→ 确认后：按需调整 ROADMAP/exit criteria，change add + task add --change
→ 按既有 claim、start、evidence、finish、G5/G6 流程执行
```

`context.intake` 已在只读输出中列出这套命令；`skills/trellis/SKILL.md` 已把它写为项目级工作规则。二者都不是硬门禁。

### 13.4 CLI / MCP 入口与兼容性

- 全部使用现有命令：`record add`、`record resolve`、`change add`、`task add --change`、`plan coverage`、`plan trace`。
- MCP 已有 `trellis_record_add`、`trellis_record_resolve`、`trellis_change_add`、`trellis_task_add`；仍**不暴露** gate approval。
- 无新文件格式、无迁移步骤、无版本号变更；既有调用方与 JSON envelope 兼容。

### 13.5 清理规则

- 待确认方案被 human `record resolve` 后自然转为已解析记录，留在 append-only 账本中供审计与 `plan trace` 追溯，不删除。
- 若方案被否决，解析文本写明否决原因并选 `--follow-up none`；不创建 change/task。
- 若方案转为工作，关联任务在 `Source` 中引用 `RECORD#R-NNN`；`change archive` 仍要求链接任务全部 `done` 或 `canceled`。
- 过期或废弃的开放决策由 human 解析关闭；`G6` 在开放 decision 或 `required` 后续任务缺失时继续失败。

### 13.6 责任边界（不伪装成程序保证）

- **程序可保证**：记录存在且可解析、`human` 才能 resolve、decision 决议与后续任务的 `RECORD#` 可追踪、`ROADMAP#` 引用存在且覆盖、Source 语法合法、TASKS/change/evidence/gate 结构规则。
- **Agent 必须完成但程序无法通用保证**：语义重复检查、是否认真读过 backlog/records/旧结论、已有任务能否承接、milestone 归属建议、是否真的改变产品验收目标、任务拆分是否合理。
- **human 必须完成**：确认处理方案、裁决范围与验收变更、批准受影响的 gate；宿主若要形成真实身份边界，需自行认证 human 后代执行 CLI 或提供可验证凭证。

### 13.7 若未来需要硬门禁

只有在记录表明“未确认的计划外需求确实进入了可执行队列”并造成实际问题时，才考虑新增阻塞规则。届时须明确新对象或字段的复杂度理由，并为每个新 blocking check 添加证明它能失败的负向测试；同时保留计划内 `--parent` / `--follow-up-of` 的直通路径与现有 CLI/MCP 兼容。本轮不实现该门禁。
