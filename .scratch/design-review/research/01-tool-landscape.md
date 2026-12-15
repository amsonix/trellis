# 01 — 同类 agent 工作流工具与规范调研

调研票：`.scratch/design-review/issues/01-tool-landscape.md`
调研日期：2026-12-15
Trellis 基线：v0.9.95；定位与概念按 `README.md`、`SPEC.md`（stage / gate / artifact / task / evidence / lease / record；固定 `.trellis/`；CLI + MCP + skill；零依赖）。
方法：以官方仓库、官方文档、规范、论文为一手证据；用 web_search 发现问题与批评，再尽量回到一手页面。没有运行或修改代码，只新增本文件。

标记约定：

- **未见** = 在查过的官方文档/仓库里没有找到对应机制，不等于绝对不存在（可能藏在扩展或社区工具里）。
- **未证实** = 公开资料不足，或只有二手说法，不能下结论。
- 好评/批评尽量给出来源；厂商自述和第三方评价分开看。

---

## 0. 结论先行

1. **三类工具里，没有任何一个把 Trellis 的核心组合放在同一个协议里**：项目 stage、角色审批、artifact 摘要/staleness、独立证据账本、write-scope lease。最接近的四条线是 BMAD（角色、验证、签核、自动化 loop）、Beads（依赖图、claim lease、gates、多机同步）、GitHub/Linear（issue 分配、人机协作、agent session）、OpenSpec（change 级 spec delta/archive）。证据账本和“门过期”在别处**未见等价物**。
2. **多 agent 的竞争点已经从“能不能认领”走到“死了怎么办、怎么落地”**：Beads 已有 atomically claim + lease TTL + heartbeat + reclaim + merge slot；BMAD 有 worktree isolation、integration lock、candidate verify；Backlog.md 明确拒绝 lease/heartbeat，只保留 assignment；GitHub 用隔离环境和 draft PR。Trellis 有 lease 和提交时 guard，但没有 liveness（Trellis 明确选择人工 reap）和 landing/integration 序列化（明确不做 land 命令）。这是有意识的取舍，不是单纯遗漏。
3. **“门”必须可降级**：Kiro 的 Quick Spec 直接跳过阶段审批；Spec Kit 的 clarify/checklist/analyze 是可选质量门，workflow gate 也是可选的；OpenSpec 从一开始就没有阶段门；BMAD 按项目规模/风险调整签核。Trellis 有 profile（改变必需 artifact）和 waiver（逐门豁免），但门集合本身对所有项目相同，没有按**单次变更风险**切换的显式路径。
4. **单位都是“change / story / spec”，Trellis 是“project + task”**：OpenSpec 有 change folder 与 archive，Spec Kit 有 feature 目录，Kiro 有 spec，BMAD 有 story/ticket。Trellis 的 stage 是项目级，`maintained` 之后没有一个 change 级循环；持续做事时，普通 `task add` 还可能让 G3/G4 计划门 stale（follow-up 是例外）。这是本轮看到的最明显的结构缺口。
5. **文件仍是主流真相源，但并发安全性靠 Git/Dolt/共享 ref，不靠 Markdown**：Spec Kit `.specify/`、OpenSpec `openspec/`、BMAD `_bmad-output/`、Backlog `backlog/` 都是文件；多 agent 冲突靠 worktree/branch、Dolt cell-level merge、仓库外 ref 或 server。Trellis 的固定 `.trellis/` 同样成立，但 worktree 使用同一 board 是一个**必须手动维护的 recipe**（symlink 或 `--dir`），协议本身不检查。
6. **协议层不是治理层**：MCP 管工具连接，A2A 管 agent 间委托，AGENTS.md 与 Agent Skills 管上下文/程序性知识。四者都不提供 stage、evidence、approval、claim 语义。Trellis 目前“MCP 默认只读、审批不暴露、A2A 只读/取消不开放 `message/send`”的设计，在这层意义上是自洽的。
7. **2026 年最主要的反对意见是上下文成本与提示注入**：MCP 的 tool schema 会被整批放进上下文（官方文档建议渐进发现）；Agent Skills 的研究证明可以用很长的 `SKILL.md` 和脚本做简单 prompt injection；AGENTS.md 的受控研究发现“不普遍提升成功率，平均推理成本 +20% 以上”。Trellis 把硬约束放在 CLI 检查而不是提示词里，方向与这些证据一致；但 skill 和 MCP 工具描述本身仍是不可信输入面。

---

## 1. 规范驱动开发（Spec-Driven Development）

### 1.1 管什么、状态在哪、怎么防冲突

| 工具 | 管的概念（阶段/任务/验收/证据/审批/认领） | 状态存哪 | 多 agent 怎么避冲突 |
|---|---|---|---|
| **GitHub Spec Kit** | feature 级 SDD：`constitution → specify → clarify → plan → checklist → tasks → analyze → implement → converge`；tasks 有依赖与 parallel 标记；checklist / analyze 是质量门，可选；可选 workflow 在 spec 和 plan 后插入 review gate。**未见**角色审批、claim/lease、独立证据账本 [S1][S2][S3][S4]。 | 仓库内 `.specify/`（`feature.json` 指向当前 feature，`memory/` 放 constitution 等），每个 feature 一个目录；workflow 用 run id 恢复 [S2][S4]。 | 未见 claim/lease；并行靠 `tasks.md` 的 parallel 标记和可选 git extension 的分支；workflow gate 只保证顺序，verdict 由 CLI `--input` 提供，没有审批人身份约束 [S4]。 |
| **OpenSpec** | **change** 是单位：`proposal.md`、spec delta、`design.md`、`tasks.md`；流程是 explore → propose → review → apply → archive；tasks 的 checkbox 就是进度；`validate` 做结构与完成度检查；archive 把 delta 合入主 `specs/`。没有强制阶段门（官方明确 fluid）；角色、claim、独立证据账本**未见** [S6][S7][S8]。 | 仓库内 `openspec/`：`specs/` 是当前规范，`changes/<id>/` 是进行中的变更，`changes/archive/` 是历史；可选 `Stores` 把规范放到独立仓库（beta）[S6][S7][S8][S9]。 | 没有 claim/lease；靠 Git 分支/PR。Stores 文档明确说默认共享 checkout 时两个 agent 可能同时改 main；可用 dedicated checkout per worktree，CLI 不自动同步/清理 [S9]。 |
| **AWS Kiro specs** | 每个 spec 三件套：`requirements.md`（EARS：WHEN…THE SYSTEM SHALL…）、`design.md`、`tasks.md`；三阶段之间人工确认；Quick Spec 一次生成三份、跳过审批；tasks 有依赖，Kiro 可以按依赖图并行执行 wave。**未见** claim/lease、角色审批、独立证据账本 [S10][S11][S12]。 | `.kiro/specs/<name>/`；另有 steering、hooks、workflows 等项目配置；产品形态包括 IDE、CLI、Web [S10]。 | spec 内部任务可按依赖并行；跨 agent 共享项目的 claim/冲突机制**未证实**，官方 spec 文档没有描述。 |
| **BMAD-METHOD** | 角色 agent（PM、Architect、Dev、QA 等）+ ticket tree（program/initiative/epic/story）；ticket 记录 requirements、constraints、Done when；story 有 EARS requirements、Verification I/O matrix、code review；build 最多写 `built`，`done` 由人或被明确授权的 orchestrator 写；组织模式有 5 个 formal sign-off；`bmad-loop` 提供 next-ticket dispatch、worktree isolation、integration lock、max_parallel、candidate verify。未见 TTL claim/lease 或独立证据账本 [S13][S14][S15][S16]。 | `_bmad-output/` 的 ticket tree；本地 build plan 记录状态；`.bmad-loop/runs/` 记录编排运行；可选 tracker store，但 loop 只接受 repo store [S14][S15]。 | ticket 依赖 + `tickets.py next` 派发 + worktree isolation + integration lock + 候选树重新验证；并行在 `max_parallel` 下按 dispatch 顺序 landing，冲突可重切/升级。它用的是工作区隔离与集成锁，不是可过期的 lease [S15]。 |

### 1.2 好评与批评

**好评**

- **Spec Kit**：官方、活跃、生态最厚；把 SDD 做成可组合的 extension / preset / workflow / bundle，适合组织化定制 [S1][S4]。
- **OpenSpec**：2026-11 被 Thoughtworks Technology Radar 从 Assess 移到 **Trial**；团队报告在 brownfield 代码上更容易 retrofit，spec-anchored 的 delta 比一次性大规格更实用 [S18]。
- **Kiro**：三文件（requirements/design/tasks）的 mental model 最直观；EARS 验收标准可读；Quick Spec 明确承认“逐阶段审批对部分任务太重” [S10][S12]。
- **BMAD**：流程最深（arXiv 框架评估给到 10/12），有角色、签核、code review、retrospective 和真实的多 agent 编排 [S19][S13][S15]。

**批评**

- **重、Markdown 审阅负担大**：Birgitta Böckeler 对 Kiro / Spec Kit / Tessl 的手工评估说，Kiro 把一个小 bug 扩成 4 个 user story、16 条验收；Spec Kit 产出大量重复 Markdown，“I’d rather review code than all these markdown files” [S17]。
- **规格没有机器可校验的语法**：OpenSpec 的 SHALL/WHEN/THEN、Kiro 的 EARS 都只是 Markdown 里的散文约定；CLI 能做结构检查，但不能判定需求本身是否有意义 [S20]。arXiv 的六框架评估也指出：没有框架在 specification/context/roles/execution/validation/portability 六个维度都拿满，Spec Kit/OpenSpec 可移植但 roles/validation 弱，BMAD 流程深但可移植性差 [S19]。
- **轻量工具的质量门依赖自律**：OpenSpec 刻意不设阶段门；Thoughtworks 的提醒是“spec 文件是 agent 会大量生成的 Markdown，持久 spec 仍需要纪律维护” [S7][S18]。
- **BMAD 的流程张力**：有用户用 BMAD 自己的 reviewer 视角列出“结构缝隙与自相矛盾”，集中在计划/监督、规模适应和 agent 角色边界 [S21]。
- **Kiro 的运行时是闭源/AWS 控制**：AWS 开源了 Kiro Crew 的编排层，但明确保留 agent harness 闭源；这限制了可移植性和审计 [S22]。
- **Spec Kit 的上下文膨胀**：项目讨论区有人担心大规模项目会产生大量故事/spec，可能 context explosion 并导致 hallucination [S5]。

### 1.3 Trellis 缺什么、多了什么

**Trellis 多了**（相对这四家）：

- 门有**角色审批**和**审批事件**，不是“领导说行”；G0–G7 的 approver 写在规范里，approval 记录 approver/time/note。
- 门有**artifact digest**，批准后文档变化会使门 **stale**，后续门被拒；这条在四家公开文档里**未见**等价物 [T-README]。
- 有**独立 evidence 账本**：append-only、带 kind/uri/sha256/verdict/producer/commit/worktree，`done` 必须有 pass、不能有 fail；证据可 retract 并留痕 [T-SPEC]。
- 有 **task write-scope lease + guard commit**；四家公开文档里都没有“这个任务拥有哪些路径”的显式执行约束（它们有任务状态/工作区隔离，但不是 write-scope lease）。
- 有**records**（gaps/decisions）和**audit**，task finish 必须给出 disposition；持续风险不会随着任务关闭消失 [T-SPEC]。
- 有 **profile**（按项目类型要求不同 artifact）和 **waiver**（人书面豁免，留审计）[T-README]。

**Trellis 缺了**（相对这四家）：

- **change 级生命周期**：OpenSpec 的 change folder/delta/archive、Kiro 的 per-feature spec、BMAD 的 story。Trellis 的 stage 是项目级的，任务可以很多，但没有“本次变动的规格增量 + 验收 + 归档”的对象。
- **按变更风险降级的门**：Trellis 能换 profile 要求哪些文档，也能 waiver 单个门；但没有 Kiro Quick Spec / Spec Kit presets 那种“小改动一次走完、但仍留记录”的显式路径。
- **规格与证据之间的可检查链路**：Trellis 有 `evidence.proves`，但 task 的 `Acceptance` 是自由文本，没有 requirement/acceptance 条目 ID。SDD 工具至少有 acceptance criteria / scenarios 的结构感（虽然也只是散文）。
- **扩展/集成生态**：Spec Kit 有 extension/preset/workflow/bundle/catalog，OpenSpec 支持 30+ 工具，Kiro 有 hooks/steering/workflows。Trellis 有意保持零依赖和小 surface，这是取舍。
- **可恢复的 review-gate run 与执行 UI**：Spec Kit workflow 能暂停/恢复；Kiro 有 task UI/并行 wave；BMAD 有 loop。Trellis 的 `next` 是 loop contract，但没有 workflow run 对象或执行界面。

一句话：**Trellis 是“项目治理协议”，四家是“变更交付系统”**。Trellis 的治理深度在它们之上；它们的变更粒度和工具生态在 Trellis 之上。

### 1.4 对 Trellis 的启示（最多 3 条）

1. **补一个 change 级循环，而不是再加项目门。** 引入轻量的 `change/proposal` 对象（scope、spec delta、acceptance、关联 task、archive），让新功能/缺陷在 `maintained` 之后也有明确的“提出 → 验证 → 归档”路径，并且归档/合并不应每次都让 G3/G4 stale。可观察量：新变更不再改动项目级 plan 门，而 task/evidence 仍能追溯到 change。依据：OpenSpec 的 change/archive、Kiro 的 per-feature spec、BMAD 的 story [S6][S8][S10][S14]。
2. **把门的轻重变成风险/变更级数据，而不是只靠固定的门集合和人工 waiver。** 用小改动快速通道（显式标注为 waived/quick，而不是假装走完全流程）承接 Kiro Quick Spec、Spec Kit 可选 gates 的经验。可观察量：`status` 能区分“快速通道批准”和“完整审批”，审计不丢信息。依据：Quick Spec 的无门模式、Spec Kit 的 optional quality gates、OpenSpec 的 fluid gates [S4][S7][S12]。
3. **把 Acceptance 拆成可引用条目，并让 evidence.proves 落到条目 ID。** 现在 `Acceptance` 是一段自由文本，Trellis 能检查“有没有 pass evidence”，但不能检查“这条验收是否有证据”。这一步能保留 Trellis 的检查器优势，又吸收 SDD 的验收/场景结构，避免落到“只是更好的 Markdown”批评里 [S20][T-SPEC]。

---

## 2. Agent 任务跟踪

### 2.1 管什么、状态在哪、怎么防冲突

| 工具 | 管的概念 | 状态存哪 | 多 agent 怎么避冲突 |
|---|---|---|---|
| **Beads**（Steve Yegge 发起，现 gastownhall/beads） | 依赖图 issue tracker：hash ID、blocks/related/parent-child/discovered-from、`bd ready` frontier、claim/assign、human/timer/GitHub gates、formula→molecule 工作流、持久 memory/compaction、acceptance_criteria。**未见**与 Trellis evidence 等价的独立证据账本 [S23][S24][S26][S43]。 | `.beads/` 下的 Dolt 数据库（默认 embedded，也可 `--server` 多写）；`issues.jsonl` 只是导出，不是真相源；`bd dolt push/pull` 通过 Git remote 同步 [S24]。 | 原子 `--claim`；claim 带 TTL lease，`bd heartbeat` 续期，死 worker 的 lease 过期后可 `bd reclaim`；另有 merge-slot 串行化合并；hash ID 防并发创建撞号；Dolt cell-level merge；server 模式支持多进程 [S24][S25]。 |
| **claude-task-master（Taskmaster）** | PRD 解析成任务；tasks 有 id/title/description/status/dependencies/priority/details/testStrategy/subtasks/metadata；支持 tags/workstreams；`clusters` 找并行层并可启动 Claude Code agent teams。**未见** stage/gate、角色审批、claim/lease、证据账本 [S28][S29][S30]。 | `.taskmaster/tasks/tasks.json`（+ 生成的 task 文件、`.taskmaster/docs/prd.txt`）[S42]。 | 官方文档**未见** claim/lease/冲突仲裁；`tm clusters start` 只是按依赖图启动并行 Claude Code 会话。共享 tasks.json 时缺少所有权机制，需自己用 Git/工具规避 [S30]。 |
| **Backlog.md** | Markdown 任务文件：description、acceptance criteria、reusable DoD、milestone、dependencies、plan、notes、comments；上有三个 review checkpoint（spec/plan/code）；docs 与 decisions；agent 可 `task ask`。**未见**独立证据账本、角色审批、lease [S31]。 | 项目内 `backlog/`（或配置的其他目录）的 Markdown + YAML frontmatter；Git 可选；Web UI 是本地服务 [S31]。 | assignment 是唯一所有权概念；分支/工作树上的状态可能互相不可见。官方 BACK-760 记录 1.53.0 的实测：一个 worktree 把任务设为 In Progress 并 assign，另一个仍看到 To Do/unassigned，第二个 agent 可以接同一任务；owner 明确拒绝 claim identity/lease/expiry/heartbeat，准备用仓库外的 shared ref 只仲裁 ID 与 assignment [S32]。 |
| **Vibe Kanban** | Kanban issue + workspace；每个 workspace 有 branch/worktree、终端、dev server；看 diff、行内评论、预览、开 PR；支持 10+ agent。**未见** stage/acceptance/evidence/approval/claim 的形式化对象 [S34][S36]。 | 本地 workspace 与 Git worktree/branch；kanban issue/评论/项目/组织依赖自托管 server（hosted cloud 服务在公司关闭后移除，本地 workspace 继续）；关闭后本地 issue 能力的具体形态**未证实** [S35][S36]。 | 用“一个 workspace 一个 worktree/branch”做物理隔离；并行 agent 不共享工作树；没有任务级 atomic claim/lease。 | 
| **Linear（agent 接口）** | issue 的 assignee/delegate；agent 是 workspace 的 app user；可以 @mention 或 delegate issue 触发 agent；AgentSession 有 6 个状态（pending/active/error/awaitingInput/complete/stale），AgentActivity 记录 thought/tool/response，workspace/team 级 guidance；MCP server 读写 issue/project/comment [S37][S38][S39][S56]。**未见** stage/artifact/evidence/approval/claim。 | Linear 托管；AgentSession 状态和 activity 在 Linear；MCP 是远程 Streamable HTTP，OAuth 2.1 或 API key，可只读 [S39]。 | “delegate 而非 assignee”保留人的所有权；assignment 一次一个 assignee；agent session 由 delegate/mention 自动创建 [S56]。没有 write-scope 或 lease；只做任务/会话层协调，代码冲突交给 Git/PR/human review。guidance 是否被遵守取决于具体 agent 集成 [S37]。 |
| **GitHub Issues + agent 接口（Copilot / Agent HQ）** | issue 可指派给 Copilot、Claude、Codex 或多个 agent 比较；agent 可以提交 draft PR、在 PR 上继续工作；每个 session 有日志和 artifact；Agent HQ 在 GitHub/Mobile/VS Code 里提供 agent sessions；AI 活动可审计。**未见**独立的 acceptance/evidence/lease 对象；evidence 以 PR 评论、CI/checks、review 形式存在 [S40][S41]。 | GitHub 托管；agent 在 cloud sandbox / GitHub Actions / remote 环境中跑；issue、PR、review、checks 是状态；本地没有 Trellis 式的 ledger [S40][S41]。 | 多个 agent 可以并行处理同一个 issue 以比较结果；每个任务在隔离环境中工作，GitHub Actions-based/cloud sandbox session 默认一次只能一个 branch、一个 PR；最终靠 PR review/merge。assignment 是协作信号，不是 atomic claim [S40][S41]。 |

### 2.2 好评与批评

**好评**

- **Beads**：真正为 coding agent 的“长任务记忆”设计，ready frontier、依赖图、claim/lease、Dolt 同步和 merge slot 都是别家没有的执行语义；FAQ 明确对比 GitHub Issues 的 ready-work/离线/冲突合并能力 [S24][S25]。
- **Taskmaster**：从 PRD 生成依赖任务到 `next`、`expand`、复杂度分析的路径顺滑；MCP 有 all/standard/core 三档，承认默认 36 个工具约 21k tokens 并提供裁剪 [S28]。
- **Backlog.md**：低仪式、Markdown 原生、可选的 Web/终端 board；acceptance + reusable DoD + 三个 review checkpoint 对“让人类在小 diff 上 review”很有针对性，已有 Team/agent 流程说明 [S31]。
- **Vibe Kanban**：早期就把多 agent 并行、diff 评论、live preview、worktree 隔离做进产品；对“人类转向 planning/review”的判断在事后看是对的 [S35]。
- **Linear**：把 agent 当一等用户，但用 delegate 保留人类 ownership [S56]；AgentSession/Activity 让 agent 工作可见；MCP 提供只读模式 [S37][S38][S39]。
- **GitHub**：agent 输出进入现有 issue/PR/review/CI 流程，不需要新流程；支持把同一个 issue 同时交给多个 agent 比较；活动和日志可审计 [S40]。

**批评**

- **Beads 的可靠性与复杂度**：issue #2938 记录安装、Dolt/SQLite 迁移、hooks、数据丢失等一段时间内的痛点，并说“feels buggy and I can't trust it'll just work”；Beads FAQ 则称 1.x 已用于生产。功能强，但一线报告的运行成本/概念负担高 [S27][S24]。
- **Taskmaster 的共享文件与所有权**：tasks.json 共享、数字 ID、没有 claim/lease；clusters 只解决并行排程，不解决谁拥有哪个任务/文件。此外许可证是 MIT with Commons Clause，不是标准 MIT（自述）[S28]。
- **Backlog.md 的“分支即状态”**：状态跟着分支走，worktree 之间看同一任务的所有权有窗口；官方任务明确承认第二个 agent 可以接同一任务。选择用 shared ref 只仲裁 assignment，不引入 lease [S32]。另外 2026-12 起 MCP 入口已退役，提示 agent 改用 CLI；这对 MCP-first 的集成方是破坏性变化 [S33]。
- **Vibe Kanban 的商业失败与退场**：2026-04-10 公司 Bloop 关闭，项目转为社区维护；远程 kanban issue/评论/项目/组织将在 30 天后移除，曾经承诺的云端协作功能消失。对选型者，这是“工具可能被公司关停”的直接风险 [S35]。
- **Linear**：没有 verification/evidence/approval 语义，agent 的“做什么、怎么证明”仍要靠外部工具；guidance 的解释权在 agent 集成方；agent 需要在 10 秒内发 activity 或更新 URL，否则 session 会被标记 unresponsive [S37][S38]。
- **GitHub**：agent “still make mistakes”，最终仍需人类 review；每个 Agent HQ session 消耗一个 premium request；GitHub Actions/cloud sandbox session 一次一个 branch/PR，复杂任务要拆分；没有独立的任务 lease/证据协议 [S40][S41]。

### 2.3 Trellis 缺什么、多了什么

**Trellis 多了**：

- 项目级的**阶段门 + 角色审批 + 审批摘要**；hosted tracker 的 assignment/PR review **未见**这个语义。
- **证据账本**（pass/fail/inconclusive、producer、sha256、commit/worktree、retract）与任务 `done` 的硬检查；Beads 有 acceptance_criteria 和 audit/gates，但**未见**同等的证据对象；Linear/GitHub/Backlog/Taskmaster 只有 testStrategy/DoD/CI/评论/评审。
- **write-scope lease + guard commit**：在 Beads 之外，其他工具公开文档里**未见**显式的“任务拥有哪些路径”；在 Trellis 内部，这是把“scope 是并发原语”落到执行层的机制。注意 Trellis 自己写明 lease 对不跑 guard 的写者只是 advisory（提交时 guard，不是内核锁/安全边界）[T-SPEC]。
- **records**（gap/decision）、**waiver**、**audit**，以及“完成时必须 disposition”的约定；这补的是“任务结束后仍不能忘”的信息。

**Trellis 缺了/不够的**：

- **lease liveness**：Trellis 只有 `lease reap --older-than <hours> --by human:<name>`，且文档明确说“no automatic TTL, because silently stealing a live lease is worse than making a human decide”（`docs/lane-model.md` [T-LANE]）。Beads 走 TTL/心跳/自动 reclaim。Trellis 的选择更安全，但把清理成本留给了人。
- **跨 worktree/clone 的可验证性**：Trellis 的 recipe 是 fresh worktree 里不要 `trellis init`，要 symlink `$MAIN/.trellis` 或每条命令 `--dir "$MAIN"`；新 worktree 默认会有自己的 board（若误 init）。协议不做“我在 worktree 里但 lease 文件不是主 board”的预检，多 agent 时静默分裂是可能的（`docs/lane-model.md` [T-LANE]）。
- **landing/integration 序列化**：Trellis 明确不做 land 命令，合并交给 CI/reviewer；BMAD 有 integration lock，Beads 有 merge slot。Trellis 只有元数据 `.trellis/.lock`，没有“谁可以先合入/谁在候选树上验证”的协议对象。
- **跨机同步与自动 ready frontier**：Beads 有 Dolt push/pull、hash ID、server 多写；Trellis 是本地单机协议（README 的定位），这是范围选择，不是 bug。
- **任务所有权与人类责任人**：Trellis task 有 Role 和 claim actor，但没有 Linear 那种“delegate 给 agent、accountable human 不变”的字段 [S56]。任务的责任归谁，在所有审批/汇总视图里并不总是明确。
- **agent session 可见性**：Linear/GitHub 把 agent 的 thought/tool 流做成 session/activity；Trellis 有 lease actor/agent 和 audit，但没有 run 级活动视图。对宿主（DSH 等）而言这可以由 host 提供，协议不强求。

### 2.4 对 Trellis 的启示（最多 3 条）

1. **给 lease 加“可观测的 liveness”，但默认仍是 observe-first。** 不做静默自动抢占；可提供 heartbeat/lease-age、`--observe` 式过期 reclaim、清晰的审计事件（expired/reclaimed/taken_over），让长时间运行的宿主能看见并解释“为什么这个任务又可认领”。依据：Beads 的 TTL/heartbeat/reclaim 解决了死 worker 阻塞；Trellis 现有的人工 reap 是安全但昂贵的选择 [S25]。
2. **把“是否共享同一个 board”变成可检查的前置条件。** 在 `status/next/claim` 时检测 worktree/clone 中 `.trellis` 是否指向共享 board（或 `--dir` 是否主 board），不一致就给出明确 warn/refuse；否则多 agent 的 lease 会在两个 board 上“同时成功”。依据：Backlog.md 的 worktree 竞态是真实案例 [S32]，Trellis 自己已经有 worktree recipe 但依赖人工遵守（`docs/lane-model.md` [T-LANE]）。
3. **在“不增加 land 命令”的约束下，给 landing 提供一个最小协议对象/事件。** 可以不实现 merge，但记录 integration intent/持有者（如基于现有 lease 的 integration lease）和验证结果，避免多个 agent 同时把候选树合到 target。依据：BMAD 的 integration lock 和 Beads 的 merge-slot 都在解决同一个问题 [S15][S25]；Trellis 当前的决定是交给 CI，这会丢失“谁正在 integration”的可见性。可观察量：同一目标分支上的 landing 冲突能提前被看到，而不是等到最后。

---

## 3. Agent 协议与接入

### 3.1 管什么、状态在哪、怎么防冲突

| 协议/规范 | 管的概念 | 状态存哪 | 多 agent 怎么避冲突 |
|---|---|---|---|
| **MCP（Model Context Protocol）** | client-server 协议：tools / resources / prompts、能力协商、授权；2026-07-28 版移除了协议级 session，改为 stateless，加 `server/discover`；长任务移到官方 **tasks extension**（`tasks/get`、`tasks/update`），结果带 `resultType`；MRTR 处理多轮输入。**未见** stage/artifact/acceptance/evidence/角色审批/claim [S44]。 | 在 server；当前规范不存 session，服务器需跨调用状态时用显式 handle；长任务由 tasks extension 的任务对象跟踪 [S44]。 | 协议不协调多个 agent；只规定客户端/服务器和工具调用；无共享写域/锁。服务器要自己处理并发和授权 [S44][S45]。 |
| **A2A（Agent2Agent）** | Agent Card 发现、Task（stateful unit of work）、Message/Part、Artifact；Task 有 8 个状态（SUBMITTED/WORKING/COMPLETED/FAILED/CANCELED/REJECTED/INPUT_REQUIRED/AUTH_REQUIRED），支持 SSE 流与 webhook push；v1.0.0；Agent Card 可签名 [S47]。规范未定义 stage/证据/审批/claim；Auth 在 Agent Card 中声明 [S47]。 | 由远端 agent 管理 task 状态，client 通过 GetTask/Subscribe/推送读取；任务属于某个 agent，不暴露内部状态 [S47]。 | 水平委托：一个 task 交给一个远端 agent；协议不做写工作区/lease，也不解决同一项目内的文件冲突。跨组织信任靠 Agent Card/认证配置；业务授权、证据、验收不在协议内 [S47][S55]。 |
| **AGENTS.md** | 仓库里的“给 agent 的 README”：Markdown 指令、构建/测试命令、约定；没有必填字段；最近的 AGENTS.md 优先，用户 prompt 覆盖一切 [S50]。规范不定义任务/证据/审批状态。 | 仓库内普通 Markdown，可嵌套（monorepo 子目录各自一份）；没有 ledger [S50]。 | 只是共享指令；多个 agent 读同一份，没有 claim/协调；靠 precedence 解决指令冲突 [S50]。 |
| **Anthropic Agent Skills（SKILL.md）** | 文件夹 + `SKILL.md` 的可复用程序性知识，可带 scripts/reference；有 progressive disclosure（body 只在用到时加载）；各类运行时可以按 description 自动发现或手动调用；Claude Code 还支持 invocation control/subagent/dynamic context 等扩展 [S54]。规范不定义任务状态/证据/审批/claim。 | 文件系统：企业、个人、项目、嵌套目录、plugin、额外目录；通过 skill 包分发；没有 ledger [S54]。 | 只是指令/能力包；多个 agent 共享同一 skill，协议不处理并发所有权；skill 内脚本按 agent 当前权限执行 [S52]。 |

### 3.2 好评与批评

**好评**

- **MCP**：已经成为 agent 工具连接的事实接口；2026-07-28 的 stateless 重构、server/discover、tasks extension 说明它在向可扩展/可版本协商的方向收敛；MCP 已捐赠给 Linux Foundation 下的 AAIF [S44][S53]。
- **A2A**：治理和采用成熟；v1.0.0 正式规范，Linux Foundation 在 2026-04 宣称 150+ 组织支持，Google/Microsoft/AWS 等平台集成，A2A 于 2026-08 加入 AAIF；Task 生命周期、流式、push、签名 Agent Card 都已定义 [S48][S49][S47]。
- **AGENTS.md**：极简、跨厂商、60k+ 开源项目使用；支持嵌套和就近覆盖；由 AAIF/Linux Foundation stewardship，适合作为“最小可移植的上下文入口” [S50]。
- **Agent Skills**：公开标准，70+ agent 平台集成，1M skills 发布、近 280M 安装；progressive disclosure 降低了常驻上下文成本；2026-10 捐给 AAIF [S53][S54]。

**批评**

- **MCP 的上下文成本**：官方 client best practices 自己说，naive 做法把每个 server 的每个 tool 定义都加载进上下文会“waste tokens, increase latency, degrade model performance”，建议 progressive discovery / programmatic tool calling；Taskmaster 的 36 工具约 21k tokens 是一个具体数字 [S45][S28]。
- **MCP 的安全面**：ACM TOSEM 的安全综述列出 tool poisoning 等威胁：工具 metadata/description 被模型视为权威，可被注入恶意指令；MCP 的授权/凭证管理也复杂 [S46]。
- **A2A 的边界**：它解决通信/委托，不解决流程治理。学术界对 A2A+MCP 集成的分析指出，两者叠加会带来语义互操作、复合安全风险等 emergent 问题 [S55]。对单团队、单仓库的任务协调，A2A 的任务生命周期有额外抽象成本；A2A 规范未定义 Evidence/Approval 语义 [S47]。
- **AGENTS.md 的证据不足**：Gloaguen et al. 在 SWE-bench 和带真实仓库 context files 的 benchmark 上发现：提供 context files 总体上**不提升任务成功率**，平均增加 **20%+ 推理成本**；指令会被遵循，但 repository overview 之类的说明几乎无帮助 [S51]。而且它没有 schema/强制点，只是提示词 [S50]。
- **Agent Skills 的安全/治理仍在早期**：Schmotz et al. 演示了通过长 `SKILL.md` 和引用脚本进行“trivially simple prompt injection”，可以绕过流行 coding agent 的系统级护栏 [S52]。Anthropic 捐赠时提出但尚未落实的 roadmap 包括 versioned releases、formal proposal process、security guidance [S53]。
- **扩展的可信供应链**：skills 数量/安装量快速增长，质量、版本和恶意包审查没有标准化；skill 内脚本有执行能力；skills 的数量/安装量增长见 [S53]。

### 3.3 Trellis 缺什么、多了什么

**Trellis 已经有了**：

- `.agents/skills/trellis/SKILL.md`，符合 Agent Skills 目录约定；README 说明 DSH 等运行时在打开项目时会加载，让 agent 从 `status`/`next` 开始而不是猜阶段（`README.md` [T-README]）。
- 一个零依赖 MCP stdio server：默认只读 21 个工具，`TRELLIS_MCP_WRITE=1` 才开放写工具；**gate 审批刻意不暴露在 MCP**，因为审批人不能是产出者（`README.md:150-170`）。
- 一个 A2A endpoint/export：`GET /.well-known/agent-card.json`、`tasks/get/list/cancel`；`message/send` **故意不支持**，因为工作只能通过 plan gates 创建（`README.md:243-254`）；状态映射到 A2A 的 task lifecycle（todo/ready→submitted，in_progress→working，done→completed）。
- 比协议层更持久的状态：stage/gate/evidence/lease/record/audit 都在`.trellis/`里，协议只是读写这些状态的入口 [T-README]。

**Trellis 缺/不在范围**：

- **认证/多租户/远程安全**：Trellis 是 local, single-user, trusted-agent 协议；security-model 明确说 A2A endpoint 无 auth/TLS，只应绑定 localhost；MCP 走 stdio（`docs/security-model.md` [T-SEC]）。A2A 1.0 自己已经定义 Agent Card security schemes [S47]；Trellis 不做，这是范围选择。
- **跨 agent 的发现/互操作**：Trellis 的 A2A 是单向 export + 本地读/取消，不是完整 A2A client/server（不支持消息驱动创建）。它没有 host 级 agent registry/session/activities；这些由宿主承担。
- **上下文入口的可发现性**：Trellis 只写 `.agents/skills/trellis/SKILL.md`，不写 AGENTS.md（仓库中 `src/`、`templates/`、`skills/` 没有 AGENTS.md）；只读 AGENTS.md 的 agent 不会自动看到 Trellis。AGENTS.md 有 60k+ 项目在用 [S50]。
- **MCP tool surface 的成本管理**：21 个读工具 + 19 个写工具（opt-in）；公开文档没有描述 progressive disclosure/搜索式 tool discovery；这与 MCP 官方的最佳实践、Taskmaster 的 token 预算、Backlog.md 直接退掉 MCP 的教训方向相反 [S44][S45][S28][S33]。
- **skill 的版本/完整性**：Trellis 的 skill 是文件；`skill sync` 会保留本地修改，但没有“skill 期望 hash/版本”与项目状态的绑定。Anthropic 在 2026-10 捐赠时仍将 versioned releases/security guidance 列为待提出的 roadmap [S53]。

### 3.4 对 Trellis 的启示（最多 3 条）

1. **MCP 保持“薄且读优先”，并把 tool 定义的上下文预算纳入协议设计。** 继续默认只读、写 opt-in、gate 审批只走 CLI；不要为了“齐全”把全部 CLI 命令镜像成 MCP 工具。可以参考 MCP 官方 best practices 的 progressive discovery，或把读工具合并/分层；并给出一个可测的 token budget。依据：Taskmaster 36 工具约 21k tokens、Backlog.md 直接退役 MCP、Beads FAQ 建议 CLI+hooks 优先 [S28][S33][S24][S44][S45]。
2. **把“说明”与“强制”继续分开，并对 skill/AGENTS.md 做完整性处理。** Trellis 的硬规则已经在 CLI，这是对的；下一步可给 skill 记录期望版本/hash（或在 init/doctor 中校验），并提供一个**可选、受管、短小**的 AGENTS.md 指针（不复制规则），覆盖只读 AGENTS.md 的宿主。依据：AGENTS.md 的 60k 采用量、context-file 的成本证据、Skills 的注入风险、Anthropic 的 versioning roadmap [S50][S51][S52][S53]。
3. **保持“机器可提案/执行、审批留在 CLI/人类”的不对称。** 当前 MCP 写工具可以按协议创建/更新任务，但不能批准 gate；A2A 不开放 `message/send`。建议继续保持这个边界，若未来扩展，优先增加**只读投影**（任务/证据/门状态、artifact/agent card），而不是让外部 agent 直接批准或绕过 stage/plan 检查。依据：MCP/A2A 本身没有 evidence/approval 语义，A2A 的信任/授权留给部署方 [S44][S47][S55]。

---

## 4. 相对位置（一张表）

| 维度 | 最强先例 | Trellis 现状 |
|---|---|---|
| 项目阶段/阶段门 | BMAD（流程深度）、Kiro（三阶段） | **更严格**：G0–G7 + digest/staleness；但门按项目而非按变更 |
| change 级规格与归档 | OpenSpec（change/archive）、Kiro（spec）、BMAD（story） | **缺**：只有项目级 stage + 任务 |
| 任务级依赖/ready | Beads（`bd ready`）、Taskmaster/Backlog（依赖） | 有 `next` + 依赖/scope 检查；没有 hash ID/自动 ready 广播 |
| 证据账本 | 未见等价物；BMAD/GitHub 有验证/检查但不是独立账本 | **有**：append-only per-task evidence + verdict + retract |
| 审批身份 | 未见与 Trellis 等价的角色门（BMAD 有签核但非同级） | **有**：approver role、waiver、审计 |
| 认领/lease | Beads（TTL+heartbeat+merge slot）、Backlog（只 assignment） | **有** lease + guard commit；无 liveness，无 integration lock |
| 多 agent 隔离 | BMAD（worktree+integration lock）、Vibe Kanban（worktree/workspace） | lease 是协议约束；worktree 是手工 recipe；没有 land |
| 宿主协作 | Linear/GitHub（issue、delegation、session、review） | 本地 + MCP/A2A 投影；没有 hosted 协作 |
| 指令/上下文 | AGENTS.md（通用）、Agent Skills（程序性知识） | skill 有，AGENTS.md 入口没有；MCP 默认只读 |

Trellis 的差异化不是“再做一个 tracker”，而是把**审批、证据、写约束**做成协议级对象；风险在于**变更粒度和运行时协调**不足，这两处正是 2026 年竞品演进最快的方向。

---

## Sources

### 规范驱动开发

- [S1] GitHub Spec Kit（仓库与能力清单）：https://github.com/github/spec-kit
- [S2] Spec Kit Quickstart（feature.json、命令序列）：https://github.github.io/spec-kit/quickstart.html
- [S3] Spec Kit Agentic SDD reference（clarify/checklist/analyze 质量门）：https://github.github.io/spec-kit/reference/agentic-sdd.html
- [S4] Spec Kit Workflows overview（gates、resume/verdict）：https://github.github.io/spec-kit/workflows/overview.html
- [S5] Spec Kit Discussion #2173（context explosion 与 harness 讨论）：https://github.com/github/spec-kit/discussions/2173
- [S6] OpenSpec（仓库与工作流）：https://github.com/Fission-AI/OpenSpec
- [S7] OpenSpec Quickstart（change folder、archive、validate）：https://openspec.dev/docs/quickstart
- [S8] OpenSpec spec-driven schema（spec delta、tasks 验证要求）：https://openspec.dev/docs/schemas/spec-driven
- [S9] OpenSpec Stores（beta；worktree/dedicated checkout）：https://openspec.dev/docs/stores
- [S10] Kiro Specs（三阶段、并行 wave、.kiro/specs）：https://kiro.dev/docs/specs/
- [S11] Kiro Requirements-First（EARS、逐阶段确认）：https://kiro.dev/docs/specs/feature-specs/requirements-first/
- [S12] Kiro Quick Spec（无审批门）：https://kiro.dev/docs/specs/quick-spec/
- [S13] BMad Method — How BMad Works（ticket tree、sign-off、built/done）：https://docs.bmad-method.org/start/how-bmad-works/
- [S14] BMad — The Ticket Tree（状态、verification、plan）：https://docs.bmad-method.org/reference/ticket-tree/
- [S15] bmad-loop — Ticket-tree mode（worktree isolation、integration lock、parallel）：https://github.com/bmad-code-org/bmad-loop/blob/main/docs/tickets-guide.md
- [S16] BMad — Build Your First Change（安装/ticket 入口）：https://docs.bmad-method.org/start/build-your-first-change/
- [S17] Birgitta Böckeler, “Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl”, martinfowler.com, 2025-10：https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html
- [S18] Thoughtworks Technology Radar — OpenSpec（Trial, 2026-11）：https://www.thoughtworks.com/en-cn/radar/tools/openspec
- [S19] Macedo, “From Prompt to Process: a Process Taxonomy and Comparative Assessment of Frameworks Supporting AI Software Development Agents”, arXiv 2606.04967：https://arxiv.org/abs/2606.04967
- [S20] API Evangelist, “Spec-Driven Development — Twenty Thousand Repositories, No Grammar”, 2026-09：https://standards.apievangelist.com/research/spec-driven-development
- [S21] BMAD-METHOD Issue #2003, “Structural Gaps and Contradictions of the BMAD Method V.6 Stable”：https://github.com/bmad-code-org/BMAD-METHOD/issues/2003
- [S22] Forbes, “AWS Open Sources Kiro Crew But Keeps The Agent Harness Closed”, 2026-08：https://www.forbes.com/sites/janakirammsv/2026/08/06/aws-open-sources-kiro-crew-but-keeps-the-agent-harness-closed/

### Agent 任务跟踪

- [S23] Beads 仓库（当前 gastownhall/beads；特点与命令）：https://github.com/steveyegge/beads
- [S24] Beads FAQ（Dolt、hash IDs、multi-agent、存储模式）：https://beads.gascity.com/reference/faq
- [S25] Beads — Agent Coordination（claim/assign、lease TTL/heartbeat、merge slot）：https://beads.gascity.com/multi-agent/coordination
- [S26] Beads — Gates（human/timer/GitHub gates）：https://beads.gascity.com/workflows/gates
- [S27] Beads Issue #2938, “Beads feels painful to use”：https://github.com/gastownhall/beads/issues/2938
- [S28] claude-task-master（仓库；36 MCP tools / 21k tokens；license）：https://github.com/eyaltoledano/claude-task-master
- [S29] Taskmaster — Task Structure（字段、testStrategy、tasks.json）：https://docs.task-master.dev/capabilities/task-structure.md
- [S30] Taskmaster — Clusters & Execution（依赖 DAG、并行 agent teams）：https://docs.task-master.dev/capabilities/clusters.md
- [S31] Backlog.md（仓库；Markdown tasks、DoD、review checkpoints、branch visibility）：https://github.com/MrLesk/Backlog.md
- [S32] Backlog.md BACK-760, “Share task IDs, assignment and status across branches and worktrees”（2026-12-15 仍为 To Do）：https://github.com/MrLesk/Backlog.md/blob/main/backlog/tasks/back-760%20-%20Share-task-IDs-assignment-and-status-across-branches-and-worktrees.md
- [S33] Backlog.md commit “BACK-998 - Tell backlog mcp callers that MCP is no longer supported”：https://github.com/MrLesk/Backlog.md/commit/d0d21ce5
- [S34] Vibe Kanban README（功能、sunsetting）：https://github.com/BloopAI/vibe-kanban
- [S35] Bloop, “Goodbye bloop / Vibe Kanban is sunsetting”, 2026-04-10：https://www.vibekanban.com/blog/shutdown
- [S36] Vibe Kanban Workspaces docs（each workspace = git worktree/branch；local/self-hosted）：https://vibekanban.com/docs/workspaces/index
- [S37] Linear — Agent platform（delegate、guidance、agents as app users）：https://linear.app/docs/agents-in-linear.md
- [S38] Linear — Developing the Agent Interaction（AgentSession 六状态、AgentActivity、10 秒 ack）：https://linear.app/developers/agent-interaction.md
- [S39] Linear — MCP server（read-only、OAuth、远程 transport）：https://linear.app/docs/mcp.md
- [S40] GitHub Blog, “Pick your agent: Use Claude and Codex on Agent HQ”, 2026-02：https://github.blog/news-insights/company-news/pick-your-agent-use-claude-and-codex-on-agent-hq/
- [S41] GitHub Docs — About Copilot coding agent（隔离环境、branch/PR 限制、任务会话）：https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent
- [S42] Taskmaster Migration Guide — `.taskmaster/` 目录与 `.taskmaster/tasks/tasks.json`：https://github.com/eyaltoledano/claude-task-master/blob/main/docs/migration-guide.md
- [S43] Beads — JSON Output Schema（acceptance_criteria、gated_by、状态）：https://beads.gascity.com/reference/json-schema
- [S56] Linear — Assign and delegate issues（delegate vs assignee、owner 保留）：https://linear.app/docs/assigning-issues.md

### Agent 协议与接入

- [S44] MCP Specification — Key Changes (2026-07-28)：https://modelcontextprotocol.io/specification/2026-07-28/changelog
- [S45] MCP — Client Best Practices（progressive discovery / tool search 的成本理由）：https://modelcontextprotocol.io/docs/2026-07-28/develop/clients/client-best-practices.md
- [S46] ACM TOSEM, “Model Context Protocol (MCP): Landscape, Security Threats, and Future Research Directions”：https://dl.acm.org/doi/10.1145/3796519
- [S47] A2A Protocol — full documentation / specification（v1.0.0；Agent Card、Task 八状态、artifacts）：https://a2a-protocol.org/latest/llms-full.txt
- [S48] Linux Foundation, “A2A Protocol Surpasses 150 Organizations…”, 2026-04：https://www.linuxfoundation.org/press/a2a-protocol-surpasses-150-organizations-lands-in-major-cloud-platforms-and-sees-enterprise-production-use-in-first-year
- [S49] AAIF, “A2A joins AAIF’s open agentic stack”, 2026-08：https://aaif.io/blog/a2a-joins-aaif
- [S50] AGENTS.md（open format；60k projects；AAIF stewardship；precedence）：https://agents.md/
- [S51] Gloaguen et al., “Evaluating AGENTS.md: Are Repository-Level Context Files Helpful for Coding Agents?”, arXiv 2602.11988, 2026：https://arxiv.org/abs/2602.11988
- [S52] Schmotz et al., “Agent Skills Enable a New Class of Realistic and Trivially Simple Prompt Injections”, arXiv 2510.26328, 2025：https://arxiv.org/abs/2510.26328
- [S53] Anthropic, “Donating Agent Skills to the Agentic AI Foundation”, 2026-10-22（70+ platforms、1M skills、280M installs、versioning/security roadmap）：https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation
- [S54] Claude Code Docs — Extend Claude with skills（SKILL.md、progressive disclosure、位置/扩展）：https://code.claude.com/docs/en/skills.md
- [S55] “From Glue-Code to Protocols: A Critical Analysis of A2A and MCP Integration for Scalable Agent Systems”, arXiv 2505.03864：https://arxiv.org/abs/2505.03864

### 本地 Trellis 基线

- [T-README] `README.md`（定位、固定 `.trellis/`、gate/evidence/lease、MCP/A2A 设计）：`README.md`
- [T-SPEC] `SPEC.md`（stages/gates/artifacts/tasks/evidence/roles/leases）：`SPEC.md`
- [T-LANE] `docs/lane-model.md`（worktree recipe、人工 lease reap、无 land 命令、worker 不自动抢占）：`docs/lane-model.md`
- [T-SEC] `docs/security-model.md`（local/single-user/trusted-agent；A2A 无 auth/TLS）：`docs/security-model.md`
