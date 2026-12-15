# Trellis 功能设计评估（含网络调研）

评估日期：2026-12-15　基线：`v0.9.95`（commit `60d76d4`）　方法：3 张网络调研票 + 本地现场（mote）+ 本地盘点；只读、不改代码。
范围：**功能设计**（概念、生命周期、治理、规模、并发、接入、采用），不评实现质量（那是前十轮的 4.2/5）。

## 0. 结论

**功能设计评分：3.4 / 5。** 一句话：

> **概念模型、治理规则、证据与审计是同类里最完整的；但在"变更的粒度、信任的身份、规模的边界"三处，设计假设了一个理想用户——会自觉填 `--by`、只用同一个根、任务板永远小。**

### 优先改进（4 个 P0）

| # | 改进 | 解决什么 | 可观察验证 |
|---|---|---|---|
| 1 | **canonical board root + 全局唯一任务 ID** | mote 的 4 个 worktree 各带独立 `.trellis`；`nextTaskId()` 会生成已占用的 T-1472；T-1491 一边 done 一边 in_progress | 两个 worktree 并发 `task add`：要么被拒（非 canonical 根）、要么冲突（一个根），绝不生成重复 ID |
| 2 | **change 级循环** | 项目阶段到 `maintained` 后没有"提出→验证→归档"的对象；普通 task add 让 G3/G4 stale，mote 已积 528 个任务与 stale G3 并存 | 新变更不改项目级 plan 门，任务/证据仍追溯到 change；G3 不再因行增长重批 |
| 3 | **验收条目化 + evidence 验证等级** | Acceptance 是自由文本，evidence.proves 没有可引用的条目 ID；pass 由执行者自填 | 每条 acceptance 有 ID；`done` 前可检查覆盖率；证据带 verification level（asserted/machine/independent）与命令/exit/commit/CI |
| 4 | **审批身份 + waiver 对象化** | `--by` 是自述；waiver 永久无范围；角色校验不等于身份认证 | 批准记录认证方式/独立性；waiver 绑定 check+digest+认证人+到期，可复审；风险分层的门选择 |

### 10 维评分

| 维度 | 分数 | 判断 |
|---|---|---|
| 定位与边界清晰度 | 4.5 | 定位、非目标、已知边界写得清楚且一致 |
| 概念模型与不变量 | 4.5 | 阶段/gate/产物/任务/证据/租约/记录/审计自洽；同类最完整 |
| 生命周期与门 | 3.5 | 门序、digest/stale、角色审批很好；但门集合固定、频率惩罚行增长 |
| 变更粒度 | 2.5 | 缺 change 循环；改造 path 只有项目级 stage 或任务级 |
| 角色与信任 | 2.5 | `--by` 自述；waiver 永久；自审批校验只防君子 |
| 证据与可验收性 | 4.0 | 独立证据账本、sha/commit/tree 绑定、可 retract；缺验收条目映射与验证等级 |
| 规模与上下文 | 3.0 | `next` 10 条/10KB 很好；但板 4.58MB、全表读 5–9 次、task list 200 卡/210KB、无板级 compact |
| 并发与多 agent | 3.0 | scope+lease+guard commit 方向对；但只保护一个根、无 liveness、无 landing 协调 |
| 互操作与接入面 | 3.5 | CLI+MCP（默认只读）+A2A+skill；缺 AGENTS.md 指针、MCP 工具预算/渐进发现 |
| 采用成本 | 3.0 | 8 门 + 多产物 + 全员同门；无 solo/quick 通道；SDD 证据显示审阅成本高 |

## 1. 做得好的设计（不应改）

1. **固定 `.trellis/`，Markdown 是真相源，JSON 是可重建索引**：可 diff、可 review、可随 Git 审计；不需要数据库运维。行业里 Spec Kit/OpenSpec/BMAD/Backlog 也以文件为真相源。
2. **批准绑定产物 digest，变更即 stale**：这是同类未见等价物的设计。GitHub 保护分支的"新提交使旧批准失效"是同一思路的行业版。
3. **独立证据账本**：append-only、per-task 分片、verdict、sha256、commit/tree、可 retract。没有别的工具把"证据"作为协议对象而非 PR 评论。
4. **显式 write scope + lease + commit 时 guard**：解决多 agent 共享任务板时的"同时改同一文件"；`--observe` 先观察再强制是好设计。
5. **无自审批 + 人类 waiver 留理由**：角色门与审计闭环。
6. **agent 面的克制**：`next` 默认 10 条、skill 15.6KB、MCP 默认只读且审批只在 CLI、A2A 不允许 `message/send`——与上下文成本/注入风险的研究一致。

## 2. 设计问题与建议（按优先级）

### P0-1 没有 change 级循环（最明显的结构缺口）

- **现状**：stage 是项目级的；`maintained` 之后没有新变更的对象模型。普通 `task add` 让 G3/G4 的 TASKS digest stale；follow-up 例外只覆盖"执行期发现的小工作"（≤3 子、≤2 层、继承父 scope）。
- **mote 证据**：1,482 任务；`task.added` 942 次；G3 passed **247 次**（全部 human:amsonix），138/247 发生在 task.added 后 1 分钟内；最后一次 G3 批准（11-25）之后又新增 **528** 个任务，快照 G3 是 stale。两条路都坏：不停重批，或让门长期失效。
- **业界**：OpenSpec 的 change folder/delta/archive、Kiro 的 per-feature spec、BMAD 的 story/ticket 都是 change 粒度。Trellis 是项目治理协议，四家是变更交付系统。
- **建议**：引入轻量 `change` 对象：scope、spec delta、acceptance、关联 tasks、archive；任务可 `source: change#...`；归档合并不 stale G3/G4；`maintained` 阶段以此循环。
- **验证**：新增任务不再使 G3 stale（除非改里程碑/验收政策）；change 归档可查；`next` 仍返回当前可执行任务。

### P0-2 单写者保护的是"根"，不是"项目"；ID 是本地 max+1

- **现状**：`.trellis/.lock` 跨进程锁只覆盖同一目录；`T-NNN` 由本板最大编号 +1。
- **mote 证据**：4 个 linked worktree（t1454-r71、t1466-wt、t1483-wt、t1488-before）各带独立 `.trellis`（非 symlink；`.trellis` 被 git 跟踪 1,447 文件）。行数 1,455 vs 1,482；leases 4/6 vs 5；G4 在 worktree passed、主干 waived；t1454 的 `nextTaskId()` 会生成主干已占用的 **T-1472**；**T-1491** 主干 done、t1483 in_progress。每个根有自己的锁，互相看不见。`docs/lane-model.md` 假设 `.trellis` 通常未跟踪，与此相反。
- **业界**：Beads 用 hash ID + embedded 单写者/server 多写者；Backlog.md 官方任务记录 worktree 状态互相不可见的竞态；Claude Code 官方提醒同文件覆盖。
- **建议**：实现 `BOARD_NOT_CANONICAL`：mutating 命令检查 `git rev-parse --git-common-dir` 与 board id/UUID，非主根默认拒绝；`--dir <main>` 显式允许；ID 在 canonical root 分配或改全局唯一（hash）；更新 lane-model 与 skill；以后跨机才考虑 server 模式。
- **验证**：两个 worktree 并发 `task add` 不产生重复 ID；非 canonical 根命令明确失败；修后 mote 不再有"看似可用的第二块板"。

### P0-3 审批身份是自述；waiver 永久无范围

- **现状**：`--by role:name` 是自述字符串；`TRELLIS_AGENT` 只是归因；角色门只校验字符串角色。waiver 只能 human 发，有书面理由，但**不会过期**，也不绑定 check/digest。
- **证据**：anthropic 自报 Claude Code 权限提示 97% 被批准、计划审批 3% 被拒、1053 人测试中危险命令仅 13.6% 被拦（厂商数据）；arXiv 2606.08919 对"审批疲劳反安全"建模。RFC 2026 variance 是一时、具体、公开审查的例外。GitHub 保护分支：新提交使旧批准失效、要求另一人批准。
- **建议**：
  - 批准/证据记录至少带"认证方式"字段（本地 OS 用户 / Git 签名 / CI token / 自述），并区分 asserted 与 verified；`status` 显示"批准来源"。
  - waiver 对象化：绑定具体 check/gate、digest、认证人、到期（可续期）、关联任务/变更、关闭条件。
  - 审批角色保持"非产出者"；高风险门要求独立人/签名。
- **验证**：`--by` 伪造在需要认证的模式下会被记录为 asserted；waiver 到期后门重新生效；waiver 列表可按到期筛选。

### P0-4 验收与证据之间没有可检查链路

- **现状**：`Acceptance`/`Verification` 是自由文本；`evidence.proves` 是可选自由文本；done 只检查"至少一条 pass 且无 fail"。无法回答"哪条验收由哪份证据证明""是否每条验收都覆盖"。
- **业界**：SDD 至少把 requirements/acceptance 结构化成条目/场景（Kiro EARS、BMAD verification I/O matrix）；SLSA 把证据分成 L1 自述可伪造 → L2 平台签名 → L3 加固。
- **建议**：Acceptance 编号（`A1`, `A2`…）；`evidence add --proves A1` 引用条目 ID；`done` 可要求所有条目有 pass（或显式 waive 某条）；证据加 `verification` 等级 + 可重放字段（command、exitCode、commit、CI run URL）；`evidence` 校验命令/exit 与 verdict 一致。
- **验证**：`task show` 显示每个 acceptance 的覆盖；缺验收条目证据时 done 被拒（可配置）；证据能看出是自述还是机器重放。

### P1-1 门的频率应跟不可逆决策走，而不是板子行数

- **现状**：4 个 profile 都启用 G0–G7（G5 为 per-task）；只有 waiver 是出口。G4 的计划期 scope 互斥在 mote 的 38 个 open 任务、粗 scope 下不可满足，最终被 waive（理由：运行时 lease 更准）。
- **证据**：Stage-Gate 的 Cooper 自认过度官僚化是主挑战；Sethi & Iqbal 120 项目调查发现严格 gate 导致僵化/学习失败；Thoughtworks Radar 称 SDD workflow elaborate/opinionated；ESEM 2026 88,052 PR 未发现规格工件降低缺陷（null result）；CMU/Google 实践研究：选择性使用、规划/审阅成本更高。
- **建议**：
  - G3 只在计划形状变化时重批（里程碑/exit criteria/验收政策/scope 总体边界）；已批准里程碑内新增任务走协调者入板（仍验证 acceptance/dep/scope）。
  - G4 的计划期 scope 互斥降为 warn 或移到 claim 时 lease 检查；DAG/非法值/未知依赖/环仍阻断。
  - 真正的 gate profile / 风险分级：按变更风险选门集；solo/quick 通道显式标注（不接受"假装全走完"）；G5 明确 reviewer 风险抽查或按任务类型决定。
  - 采用指标：`gate approvals / 100 task adds`、stale 存活时长、waiver 比例、G5 覆盖率。
- **验证**：mote 类项目 G3 重批/100 次 task add 显著下降；G4 waiver 为 0 或有明确"运行时 lease 替代"；发布门 G6/G7 保留且能失败。

### P1-2 规模：单表全扫描，没有热冷分离或板级 compact

- **现状**：`TASKS.md` 4,578,318 B / 1,482 行；`status` 全表读 **5 次**、`next` **9 次**；每次状态修改整文件重写；`task list` 默认 200 卡/209,897 B；markdown 解析器只认第一张表，不能搬第二表；`BOARD_LARGE`/`ROW_TOO_LARGE` 只是警告，没有 action。49.2% 字节来自未识别列"出处"。
- **业界**：Jira 归档出热索引（链接仍可查）；GitHub Projects 50k 上限 + archive page；Linear 自动归档且要求项目内 issue 可归档以保图计算；Beads 用 compaction 摘要旧 closed 任务并转 Dolt SQL。
- **建议**：
  - 先处理 49.2%：未知列（出处）迁到 Source/报告，保留内容；`board strip --column` 有迁移路径。
  - 实现 `compact --board`：保留所有行的图字段（id/milestone/role/scope/depends/parent/source）；已完成行散文缩为报告指针；未完成行保留完整验收；不搬第二表（保图计算/依赖/coverage/next）。
  - 先统一 TASKS digest 语义（SPEC 说含 title/acceptance/verification，实现 structure digest 不含）：建议"图字段决定 stale，散文变化只报 content drift"。
  - `task list` 默认页从 200 降到几十（诊断视图，不是任务选择入口）。
  - 板级预算出现 fail 时给出显式路径（不是只有 warning）。
- **验证**：compaction 后图字段/依赖/coverage/ready 集合不变；板降到 1MB 以下；`BOARD_LARGE` 消失；`status`/`next` 读取字节下降；不触发新 stale。

### P1-3 lease 无 liveness，缺 landing/integration 协调

- **现状**：lease 人工 reap；无 heartbeat/TTL（mote 5 个活跃 lease 已持约 3.2 小时）；无 integration 命令（有意不做 land），CI 之前的"谁正在合"不可见。
- **业界**：Beads 有 TTL lease + `bd heartbeat` + `bd reclaim` + merge slot；BMAD 有 worktree isolation + integration lock + candidate verify。
- **建议**：
  - 默认 observe-first：记录 heartbeat/lease age；`--observe` 模式下报告"可回收"，成熟后再允许显式 reclaim；审计 expired/reclaimed/taken_over。不做静默抢占。
  - 增加轻量 integration intent/lease 对象（目标分支/集成者/候选提交/验证状态），不一定要实现 merge 命令。
- **验证**：死 worker 的 lease 能被识别并收回；同一目标的 landing 冲突提前可见；不破坏"人类决定"原则。

### P1-4 record 与 task 脱节；acceptance 无结构

- **现状**：mote 320 条记录里只有 13 条带 `fromTask`（coverage 4）；决定/缺口难追溯回任务。
- **建议**：新记录默认要求或强烈建议 `fromTask`（缺失时 warn 或拒绝）；`task show`/`show` 同时呈现关联记录；decisions/gaps 有 owner/due 可选字段。
- **验证**：新增记录 100% 有来源任务（或显式标记 global）；按任务能查到其决策/缺口。

### P2 接入面与采用成本

- **现状**：只写 `.agents/skills/trellis/SKILL.md`，不写 AGENTS.md（60k+ 项目使用）；MCP 为 21 读 + 19 写，无渐进发现/工具预算；A2A 只有只读投影与 cancel。
- **证据**：AGENTS.md 受控研究未发现成功率提升、平均推理成本 +20%+；Skill 可被长 SKILL.md/脚本做 prompt injection；MCP 官方建议 progressive discovery（Context tool schemas 易膨胀）。
- **建议**：可选、短小、受管的 AGENTS.md 指针（不复制规则）；skill 记录期望版本/hash，`doctor` 可校验；MCP 保持薄且读优先，给出 token budget 或工具搜索/分组；保持"审批只在 CLI/人类"的不对称，A2A 只读扩展。
- **验证**：只读 AGENTS.md 的宿主也能发现 Trellis；MCP 工具列表有预算/分组；skill 版本漂移在 doctor 可见。

## 3. 与业界对照（一张表）

| 维度 | 最强先例 | Trellis | 判断 |
|---|---|---|---|
| 阶段门 | BMAD、Kiro | G0–G7 + digest/stale | **强**；但按项目而非按变更 |
| 变更粒度 | OpenSpec change/archive、Kiro spec、BMAD story | 缺 | **最明显缺口** |
| 任务依赖/frontier | Beads、Taskmaster、Backlog | next + 依赖/scope | 够用 |
| 证据账本 | 未见等价物 | append-only evidence、verdict、retract | **独有** |
| 审批角色 | BMAD 签核（较弱） | approver role、waiver、审计 | **强**；但身份自述 |
| 认领/lease | Beads（TTL+heartbeat+reclaim+merge slot） | lease+guard commit | 方向对；无 liveness |
| 多 agent 隔离 | BMAD worktree+integration lock | 手工 recipe | 不足 |
| 宿主协作 | Linear/GitHub（issue/delegate/session） | 本地 + MCP/A2A | 定位选择 |
| 上下文/指令 | AGENTS.md、Agent Skills | skill 有，AGENTS.md 无 | 补入口 |
| 规模 | 归档/分页/唯一 ID | 单表全扫 | 需 compact/canonical ID |

## 4. 不建议做的（守住设计）

- **不要为了规模立刻换数据库/服务器**：先做 canonical root + 板 compaction + 唯一 ID；跨机再做一个独立 storage mode。
- **不要加更多门或更多检查码**：问题在频率和分层，不在数量。
- **不要把审批搬到 MCP/A2A**，不要为齐全把 CLI 全镜像成 MCP 工具。
- **不要降低证据/无自审批要求**。
- **不要在 Markdown 加第二张任务表**（解析器只读第一张，会静默丢图数据）。
- **不要把 4.58MB 板子塞进 skill/prompt**。

## 5. 证据质量与限制

- 外部证据等级不一：同行评议（ICML 2026 并发控制、ESEM 2026 null result、TACL、Process Debt）；预印本（arXiv SDD 实践研究、SLSA 前身）；厂商数据（Anthropic 审批统计、GitLab 调查）；体验报告（Böckeler、Eberhardt n=1）。
- 未证实：Linear 硬上限；Vibe Kanban 关闭后本地 issue 形态；mote stale G3 是刻意还是失配；worktree 中是否实际运行过本地板；Trellis gate 是否降低缺陷率没有直接实证；板/载荷 token 数未用 tokenizer 测。
- mote 是活项目，数据为 2026-12-15 19:46 快照。

## 6. 来源

- 调研票 01：[Tool landscape](.scratch/design-review/research/01-tool-landscape.md)（56 URL）
- 调研票 02：[Governance & evidence](.scratch/design-review/research/02-governance-evidence.md)（26 URL）
- 调研票 03：[Scale, concurrency & adoption](.scratch/design-review/research/03-scale-concurrency-adoption.md)
- 本地盘点：[00-local-inventory.md](.scratch/design-review/research/00-local-inventory.md)
- 主要外部来源：OpenSpec https://openspec.dev/docs/quickstart ；Kiro Quick Spec https://kiro.dev/docs/specs/quick-spec/ ；BMAD ticket tree https://docs.bmad-method.org/reference/ticket-tree/ ；Beads https://github.com/steveyegge/beads ；Beads coordination https://beads.gascity.com/multi-agent/coordination ；GitHub Projects archiving https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project ；Jira archiving https://confluence.atlassian.com/adminjiraserver/archiving-an-issue-968669980.html ；Linear archive https://linear.app/docs/delete-archive-issues ；Thoughtworks Radar SDD https://www.thoughtworks.com/en-ca/radar/techniques/spec-driven-development ；Böckeler https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html ；Eberhardt https://blog.scottlogic.com/2025/11/26/putting-spec-kit-through-its-paces-radical-idea-or-reinvented-waterfall.html ；SLSA levels https://slsa.dev/spec/v1.0/levels ；GitHub protected branches https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches ；RFC 2026 https://www.rfc-editor.org/rfc/rfc2026.txt ；ESEM 2026 https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.84 ；ICML 2026 https://proceedings.mlr.press/v306/yang26dy.html ；Git worktree https://git-scm.com/docs/git-worktree ；SQLite WAL https://www.sqlite.org/wal.html ；AGENTS.md https://agents.md/ ；Skills https://code.claude.com/docs/en/skills.md ；MCP client best practices https://modelcontextprotocol.io/docs/2026-07-28/develop/clients/client-best-practices.md
