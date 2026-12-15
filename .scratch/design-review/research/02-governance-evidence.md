# 02 — 治理、证据与阶段门的先例调研

- Type: research
- Status: done
- Baseline: Trellis v0.9.95
- Date: 2026-12-15
- Method: 只读仓库；网络检索与全文抓取，每条事实性结论附 URL。仓库内结论用 `SPEC.md:行号` / `README.md:行号` 表示，行号以仓库根目录为准。
- 证据口径：正文按语义区分一手规范/官方文档、同行评议研究、厂商材料/未同行评议预印本；对未找到权威来源的术语与统计显式写"未证实"。

## 结论摘要

1. **Stage-Gate 的核心是稀疏的、具备 go/kill 能力的决策点，而不是更多审批。** Cooper 本人把 "overbureaucratizing" 列为主要实施挑战，并主张 "gates with teeth"、更精简的 gate、明确 gatekeeper 规则（[Cooper 2008](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1540-5885.2008.00296.x)）。Sethi 与 Iqbal 对 120 个项目的调查发现：反复执行严格、客观的 gate 评审标准会使项目更僵化，进而导致学习失败，且 "gate conditionality"（更宽松的 gate 评审）并不能缓解这种负面效应（[Sethi & Iqbal 2008](https://journals.sagepub.com/doi/10.1509/jmkg.72.1.118)）。
2. **"gate fatigue" 在同行评议中还没有稳定构念**（未证实，见 §5）；但在 AI agent 场景中已有可引用的行业遥测与预印本：Anthropic 报告 Claude Code 权限提示约 97% 被批准，而计划审批的拒绝率是 39%（权限请求仅 3%）（[Anthropic 2026](https://claude.com/resources/articles/auto-mode-default-in-claude-code)）。这说明计划级/阶段级审批比逐动作审批更有信号，也说明人类审批的注意力是有限资源（[arXiv 2606.08919](https://arxiv.org/html/2606.08919v1)）。
3. **证据机制的关键区分不是"有没有证据"，而是"谁产生、谁独立验证、绑定到哪个树"。** SLSA Build L1 的 provenance "trivial to bypass or forge"，L2 才要求托管构建平台签名（[SLSA Levels](https://slsa.dev/spec/v1.0/levels)）。Trellis 已经有文件 sha256、commit/dirty/worktree 与 `EVIDENCE_STALE_TREE`（`SPEC.md:308-347`），欠缺的是证据的验证独立性与验收条款覆盖，而不是再发明一种摘要。
4. **批准语义是当前最值得补强的治理缺口。** Trellis 的 `--by role:name` 是自述、不是凭据（`SPEC.md:361-363`）；"不自我批准"只能约束角色字符串，不能约束同一个 actor 换一个角色名。GitHub 的 "approval of the most recent reviewable push by someone other than the person who pushed it" 与 "dismiss stale pull request approvals when new commits are pushed" 是可借鉴的语义（[GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)）；Trellis 的 gate digest 已经做了内容过期，下一步应把同样的约束扩展到身份和审查依据。
5. **豁免应当是"有范围、有期限、可结案的例外"，不是永久旁路。** Trellis 的 waiver 由人类给出、有理由、可见，但被明确设计为永不 stale（`SPEC.md:96-107`）；在长时间运行的 agent 流程里，一次例外很容易变成反复引用的长期政策。RFC 2026 的 variance 流程是一次性、针对具体条款、公开审查的例外（[RFC 2026 §9](https://www.rfc-editor.org/rfc/rfc2026.txt)），是更接近的治理先例。
6. **应该借语义，而不是搬机制。** 不建议把 CODEOWNERS 式的路径所有权、完整 SLSA/可复现构建、或 Rego 策略引擎塞进零依赖的本地账本；它们在 Trellis 的规模和运行模式下，维护成本很可能大于收益。

---

## 1. Trellis 的现有设计与边界

| 机制 | 现状（只读核对） | 本票关注点 |
|---|---|---|
| 阶段门 | G0–G7；门是审批事件而非文件；不可重复批准；有前序门顺序与 approver 角色检查（`SPEC.md:52-53, 75-98`）。 | 已具备"能失败"的结构检查（`README.md:439-440`），但仍有大量人类判断项。 |
| 门过期 | 批准时记录依赖 artifact 的 digest；artifact 变更后 `GATE_STALE`，后续门被拒绝，只能重新批准（`SPEC.md:99-108`）。 | 与 GitHub 的 stale approval dismissal 同构，已经是很好的先例对照。 |
| 豁免 | 只有人类可 waive，需写理由；waiver 不随 artifact 变更 stale（`SPEC.md:96-97, 106-107`）；G1 缺 RESEARCH 也可 waive，但 waiver 不产生研究内容（`SPEC.md:486-490`）。 | 关键不是"能不能豁免"，而是例外能否过期、收窄、结案。 |
| 证据 | 每任务 append-only shard；`verdict`、可选 `proves`、`producedBy`；本地文件 sha256；记录 commit/dirty/worktree；跨树证据不证明当前树（`SPEC.md:308-347`）。 | 已接近 provenance 的"树绑定"；待补"独立验证等级"和验收条款覆盖。 |
| 身份 | `--by role:name` 自述；`TRELLIS_AGENT` 只是归属标签，不是凭据（`SPEC.md:361-363`）。MCP 刻意不暴露 gate approval（`README.md:169-170`），但 CLI 可用。 | 角色检查≠身份认证；MCP 约定≠不可绕过的强制点。 |
| 运行方式 | agent 可连续执行 tasks；只有 gate、task review、stale approval、blocked task 或失败检查才需要停下（`README.md:191-204`）。 | 每个 task review 都是一次审批机会；任务量大时可能退化为高频审批。 |
| 已知边界 | 文件级写入未强制，lease 是 advisory（`SPEC.md:469-470`）；policy versioning 与 live lease revalidation 尚未实现（`SPEC.md:547-555`）。 | 这是"流程账本"而不是"执行沙箱"；治理建议不能假设存在凭证或强制拦截。 |

---

## 2. 各项先例

### 2.1 Stage-Gate（Robert Cooper 及后续研究）

**解决什么。** 把创新/产品开发拆成若干 stage，每个 gate 评估是否继续投入；官方原则明确 gate 始终先于 stage，并采用 options-based 决策：保留继续的权利、没有继续的义务，用 gate 停止弱项目、重新配置资源（[Stage-Gate International](https://www.stage-gate.com/blog/6-principles-of-stage-gate/)）。它解决的是"分阶段投入 + go/kill + 可见组合"的问题，不是"每一步都盖一个章"。

**代价。** Cooper 在 2008 年的回顾中直接列出的挑战包括：治理问题、**overbureaucratizing**、把 Six Sigma/Lean 等成本削减体系误用到产品创新；对应解法包括 "gates with teeth"、明确的 gatekeeper 与 gatekeeper 规则、leaner gates、self-managed gates（[Cooper 2008](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1540-5885.2008.00296.x)）。官方页面也强调流程要随风险裁剪，"one size fits all" 不适用（[Stage-Gate International](https://www.stage-gate.com/blog/6-principles-of-stage-gate/)）。更细、更频繁的 gate 有真实成本：时间、准备材料、评审注意力。

**已知失效。** Sethi 与 Iqbal 的 120 项目调查给出最直接的实证批评：严格且反复执行的客观 gate 标准 → 项目不灵活 → 学习失败；"gate conditionality" 并未缓解；在技术环境动荡时更严重；最终损害新颖产品的市场表现（[Sethi & Iqbal 2008](https://journals.sagepub.com/doi/10.1509/jmkg.72.1.118)）。这把"gates 让决策更理性"变成了"gates 可能让组织更僵化"。

**两个批评标签。**
- **gate fatigue**：行业博客把它定义为审批请求的数量超过评审者能认真分配的注意力时，审批仍在、但已变成队列清理（[Fullstack Labs 2026](https://www.fullstack.com/labs/resources/blog/gate-fatigue-when-human-approval-stops-meaning-anything)）。Anthropic 的一手遥测与测试给出了 agent 场景的强信号：Claude Code 权限提示约 97% 被批准，而计划审批有 39% 被拒绝；在其 1,053 名付费测试者的受控研究中，替换进去的危险命令只有 13.6% 被人类拦下，自动模式拦下 89%（[Anthropic 2026](https://claude.com/resources/articles/auto-mode-default-in-claude-code)，厂商自报，非同行评议）。一份预印本进一步把评审者建模为"随升级负载疲劳"，得到"更多升级审批反而可能降低系统安全"的 inverted-U 结论；作者明确说明疲劳曲线是建模假设、不是人类实验（[arXiv 2606.08919](https://arxiv.org/html/2606.08919v1)）。**该术语没有同行评议的统一定义（未证实，见 §5）**，但"审批量超过注意力"的机制有直接证据。
- **checkbox theatre / tick-box**：未找到把 "checkbox theatre" 作为 Stage-Gate 专有术语的权威定义（未证实，见 §5）。可核实的相邻证据是英国 FRC 委托 YouGov 做的审计信心调查：受访者担心 "tick box" 方式不能保证质量，并明确提到指标可能被 gaming（[FRC/YouGov 2016](https://www.frc.org.uk/docs/1058/html/)；该页为官方 AI 转写版，原报告为 PDF）。更早的学术线索是 Michael Power 的 *The Audit Society: Rituals of Verification*——标题本身即把审计/核验作为"验证仪式"来考察（[OUP](https://global.oup.com/academic/product/the-audit-society-9780198296034)；本文不引用其具体论证与页码）。

**对 agent 流程账本的适配。** 适合：项目级、稀疏的 milestone/gate，且 gate 要能终止或改变方向；不适合：每个动作、每个任务的同等人力审批。Trellis 的 gate 已经能拒绝、能 stale、能 waive，但模型里没有 Stage-Gate 的显式 kill/hold 处置；如果拒绝只意味着"改到通过"，gate 就更容易变成打勾。**形式主义的触发条件**：门只有在通过时才有动作、检查无法失败、低风险项与高风险项共用同一审批重量、审批由无法区分的 actor 完成。

### 2.2 ADR（Michael Nygard）

**解决什么。** Nygard 2011 年的原始文章指出：敏捷并不反对文档，只反对没有价值的文档；大文档从不被保持更新，小而模块化的记录才可能被维护。ADR 记录"架构上重要"的单个决定，包含 Context、Decision、Status、Consequences；顺次编号、不重复使用，决定被推翻时保留旧记录并标记 superseded，而不是删掉（[Nygard 2011](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions)）。微软的指南补充：ADR 应是 append-only，不要修改已接受的记录；新决定用新记录 supersede 并互相链接；可记录置信度；**不要把 ADR 写成设计指南**，否则会失去"决策记录"的价值（[Microsoft Learn](https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record)）。Thoughtworks 将其列为 Adopt，并强调放在版本控制里、与代码保持同步（[Thoughtworks Radar](https://www.thoughtworks.com/radar/techniques/lightweight-architecture-decision-records)）。

**代价。** 写作与维护成本；记录过多会变成"决策日记"；记录必须随项目演进保持状态；ADR 只记录决定及其理由，不能自动证明决定被执行。Nygard 自己就说文档只有"kept up to date"才有价值（[Nygard 2011](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions)）；微软也说没有 justification 的记录会随时间失去价值（[Microsoft Learn](https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record)）。

**已知失效。** 写后不读（write-only）；旧 ADR 被当成当前设计；status 没有在决策改变时更新；把 ADR 当设计指南之后维护成本上涨；决策被遗忘导致重复争论（微软明确点到这一点）。这些是由原始定义和指南推出的失效条件，不是某个单一研究所证的统计结论。

**对 agent 流程账本的适配。** 很适合做"为什么这样做"的决策账本，不适合充当"这件事已经做了"的执行证据。Trellis 已把 reports/records 与 evidence 分开，并明确 "Reports are human-facing and never count as evidence"（`SPEC.md:258-266`）；这是正确边界。**形式主义的触发条件**：要求每个小决定都建 ADR、只写 Decision 不写 Context/Consequences、用 ADR 的存在作为 G2/架构合规的替代品、status 长期不更新。

### 2.3 RFC 流程

**解决什么。** IETF 的 RFC 2026 定义了公开、可追溯的标准化流程：公开记录、Last-Call 公共评论、申诉机制，目标包括技术卓越、先有实现与测试、开放公平、及时性；同时承认这些要求需要"significant time and effort"（[RFC 2026](https://www.rfc-editor.org/rfc/rfc2026.txt)）。RFC 7282 更清楚地说明了决策哲学：不是投票，而是在充分讨论后确认"未解决的异议已被处理"的 rough consensus；主席不能只凭人数宣布共识，投票式程序会产生 vote stuffing、horse-trading、capitulation 和少数意见被淹没等问题（[RFC 7282](https://www.rfc-editor.org/rfc/rfc7282.txt)）。

**代价。** 长周期、公共评论、重复讨论和流程维护；RFC 7282 也承认寻找共识"takes some patience"，并可能出现极化与政治妥协。Rust 的软件工程型 RFC 流程是较现代的版本：重大变更先合入 RFC；由 sub-team 提出 final comment period（FCP）和 disposition（merge/close/postpone）；FCP 为 10 个日历日；进入 FCP 前 sub-team 全体 sign off；但 "active is not a rubber stamp"，接受 RFC 不等于承诺优先级或最终实现（[rust-lang/rfcs](https://github.com/rust-lang/rfcs)）。

**已知失效。** 讨论数量压过实质；用投票/人数替代异议处理；参与者疲劳；大量 RFC 被接受但无人实现；设计在实现中漂移（Rust 文档明确提到 active RFC 的最终设计可能与合入时不同）。Rust 流程还明确说，仓促提案可能因准备不足而被快速拒绝（[rust-lang/rfcs](https://github.com/rust-lang/rfcs)）。

**对 agent 流程账本的适配。** 适合"会改变接口/架构/流程本身"的设计决定，以及需要记录异议与回应的场合；不适合每个小改动。Trellis 的 `task ask` / decision record 已经在记录"需要人类回答的问题"，但没有 RFC 式的公开异议与 disposition 结构；是否增加要结合 agent 项目的参与者规模判断。**形式主义的触发条件**：一人分饰"社区"、RFC 只产文档不产 disposition、流程很长但决策无约束力、接受被当成实现完成。

### 2.4 CODEOWNERS 与评审门

**解决什么。** CODEOWNERS 把文件路径映射到 owner，打开 PR 时自动请求相应 owner 评审；当管理员同时开启 branch protection 的 "Require review from Code Owners" 时，变更必须经 owner 批准才可合并（[GitHub: About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)）。它解决的是"变更应该由懂这块的人看"的路由问题，而不是保证审查质量。

**代价。** 需要持续维护所有权映射；语法有坑（无效行使该行被跳过、顺序/最后匹配优先、路径大小写敏感），用户/团队必须有 write 权限；超过 3MB 的 CODEOWNERS 不会被加载（[GitHub: About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)）。职责变多时仍需要人力与时间。

**已知失效。**
- "自动请求评审"不等于"评审被强制"：只有 branch protection 开启 "Require review from Code Owners" 才是合并条件；而且只要任意一位 owner 批准即可，不要求全体（[GitHub: About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)）。
- 规则文件本身需要被保护：GitHub 文档明确建议为 CODEOWNERS 本身指定 owner，否则它保护的规则可能被拥有写权限的人修改（[同上](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)）。
- "request → 看一眼 → approve" 可能变成仪式；一个宽泛的团队 owner 也可能让审批退化为同事间默认通过。文档没有给出这种行为的统计，但这是由"任意一位 owner 即可"与"自动请求"机制直接推出的风险。

**对 agent 流程账本的适配。** 值得借的是"责任归属要显式、审批要能被强制、规则文件要自我保护的"这三条；不必照搬路径级 CODEOWNERS。Trellis 的 role + task scope 已经覆盖了写域归属，增加一层需持续维护的路径 owner map，在单 agent/小团队项目里更可能制造形式。**形式主义触发条件**：owner 列表长期不更新、把"request"当成"reviewed"、一个 owner 覆盖一切、规则文件没有保护。

### 2.5 Definition of Ready / Definition of Done

**解决什么。** 2020 Scrum Guide 把 Definition of Done 定义为 Increment 满足产品质量要求时的正式描述，是 Increment 的 commitment；不满足 DoD 的 Backlog item 不能发布，也不能在 Sprint Review 展示，而要回到 Product Backlog；组织若定义了 DoD，各团队必须至少遵循（[Scrum Guide 2020](https://scrumguides.org/scrum-guide.html)）。DoD 解决的是"完成"的共享语义和质量底线；它明确不是发布门（Sprint Review 不应被视为发布价值的 gate）。

Definition of Ready 不是 Scrum Guide 的一部分。Scrum.org 的作者指出：DoR 常见为 INVEST 之类的 checklist，容易从 guideline 变成开发团队和 Product Owner 之间的 contract，只允许满足全部 checklist 的条目进入 Sprint——这实际上是在用 sequential, phase-gate mindset，增加不必要的 process overhead；Scrum 的替代做法是持续的 backlog refinement（[Scrum.org](https://www.scrum.org/resources/blog/why-isnt-definition-ready-described-scrum-guide)）。Mike Cohn 也警告：DoR 若包含"必须先 100% 完成"的规则，会把团队推向 stage-gate/waterfall，破坏并行工程；他建议多用 guideline、少用硬规则（[Mike Cohn](https://www.mountaingoatsoftware.com/blog/the-dangers-of-a-definition-of-ready)）。

**代价。** DoD 太弱 → "done"失去意义；太强 → 工作无法闭合、Sprint 空转。DoR 的代价是给"开始工作"设置前置条件，可能阻塞并行、增加准备成本。

**已知失效。** DoD 被拆成技术任务清单而非价值/质量结果；DoR 变成"全部做完才能开始"的串行门；团队将 checklist 当作契约，讨论变成合规检查（Scrum.org / Cohn 的明确批评）。DoD 还有一个重要治理含义：它约束的是产物质量，而不是"审批动作本身"；把 DoD 简化成"有人签过字"会失去意义（由 Scrum Guide 的定义推出）。

**对 agent 流程账本的适配。** DoD 与 Trellis 的 `done` 要求（至少一条 pass 证据、无 fail，`SPEC.md:227-233`）是同构的，适合作为任务完成的语义；DoR 与 G4/任务的 acceptance/verification 也有对应关系，但 Trellis 的脚本/agent 任务往往可以在结构上并行准备，硬性 DoR 更容易变成形式。**形式主义触发条件**：验收条件写成无法验证的愿望、G5 只看"有 evidence"不看 evidence 证明了什么、DoR 被实现为"人类批准才能开始"。

### 2.6 证据与证明机制

#### 2.6.1 SLSA provenance

**解决什么。** SLSA 把 provenance 定义为"关于软件产物如何被生产的可验证信息"，记录 build platform、build definition、输入依赖与构建执行信息；消费者据此验证产物是否按预期构建，必要时可以重建（[SLSA provenance](https://slsa.dev/spec/v1.0/provenance)）。SLSA Build 级别区分信任强度：L1 只要求存在 provenance，明确说"trivial to bypass or forge"；L2 要求托管构建平台签名；L3 要求加固的构建平台（[SLSA levels](https://slsa.dev/spec/v1.0/levels)）。它的核心是"把构建事实变成可验证证据"，不是"让代码变安全"。

**代价。** 需要托管构建平台、签名与验证链路；`resolvedDependencies` 的完整性到 L3 也只是 best effort（[SLSA provenance](https://slsa.dev/spec/v1.0/provenance)）；消费者仍需知道"预期 provenance 是什么样"并进行验证（[SLSA levels](https://slsa.dev/spec/v1.0/levels)）。L1 的 provenance 容易伪造，不能提供抗篡改保证。

**已知失效。** 自签/未签的 provenance 被当成可信；只存档不验证；信任边界之外的 build 参数（externalParameters）不验证；把 provenance 的"构建来源"误读为"代码正确/无漏洞"（后者不从 provenance 推出，本文按定义判断）。SLSA 文档明确要求下游验证 provenance 的真实性（[SLSA levels](https://slsa.dev/spec/v1.0/levels)）。

#### 2.6.2 Build attestation（GitHub Artifact Attestations）

**解决什么。** GitHub Artifact Attestations 在 Actions 工作流中用 `actions/attest` 生成构建 provenance：需要 `id-token: write`、`contents: read`、`attestations: write` 权限；用 `gh attestation verify` 验证；可为二进制、容器镜像和 SBOM 生成 attestation（[GitHub Docs](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)）。它把"构建来源"交给一个托管平台签发，而不是由产物提供者口头声明。

**代价。** 需要托管 CI/workflow、权限配置与验证步骤；某些私有仓库场景受计划限制（GitHub 文档列出的 plan 限制），离线环境还需要另做验证（[GitHub Docs](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)）。验证本身是单独的流程，不是生成 attestation 后自动成立的。

**已知失效。** 生成了 attestation 但从未验证；只验证签名而忽略"这是否是预期的构建者和工作流"；把"能证明在哪里构建"当成"构建内容安全"。与 SLSA 一样，验证者必须接受特定 signer/builder 组合（[SLSA provenance](https://slsa.dev/spec/v1.0/provenance)）。

#### 2.6.3 可复现构建（Reproducible Builds）

**解决什么。** 定义：给定相同的 source、build environment、build instructions，任何一方都能重建 bit-by-bit 相同的产物；用密码学哈希做逐位比较（[Reproducible Builds](https://reproducible-builds.org/docs/definition/)）。它要回答的是"这个二进制是否确实来自这份源码与这套构建方式"。

**代价。** 需要固定依赖版本、构建标志、环境变量、locale 等环境属性（文档说这些属性应尽量缩小）；产物需预先定义；并非所有构建链都容易确定性复现。它要求比较的逐位一致，对非构建型工作（文档、研究、任务记录）基本不适用。

**已知失效。** 不可复现的根源（时间戳、路径、随机性、环境差异）会让验证无法成立；即使可复现，也只证明"产物对应这份源码/构建方式"，不证明源码本身可信或正确（后者超出定义）。对 agent 流程账本而言，实用类比是"任务的可验证命令 + 工作树摘要 + 可重放结果"，不必要追求文档或代码产物的逐位一致。

#### 2.6.4 Decision Records 与执行证据的边界

ADR/RFC 记录的是**决策与理由**，不是"执行已经发生"的证据。Nygard 的 ADR 是上下文/决定/后果的记录（[Nygard 2011](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions)），RFC 的 accepted 也不保证实现（[rust-lang/rfcs](https://github.com/rust-lang/rfcs)）。Trellis 已经区分 reports/records 与 evidence，并规定报告永不算证据（`SPEC.md:258-266`）；这个边界是应该保留的。把决策记录当证据会制造"文档即证明"的 checkbox theatre。

### 2.7 策略即代码

#### 2.7.1 OPA / Rego

**解决什么。** OPA 把策略从服务实现中解耦，使负责策略的人可以读写、分析、版本化、分发策略；Rego 策略可基于任意结构化数据做决策（[OPA Philosophy](https://www.openpolicyagent.org/docs/latest/philosophy/)）。OPA 提供 `opa test`、覆盖率和测试框架（[OPA Policy Testing](https://www.openpolicyagent.org/docs/policy-testing)），把"策略"变成可审查、可测试的代码。

**代价。** 引入一门策略语言与运行时、数据加载、策略分发和测试/维护成本；策略错误本身就是安全漏洞。OPA 文档要求为策略编写测试并测量覆盖率，说明测试充分性不是自动保证的（[OPA Policy Testing](https://www.openpolicyagent.org/docs/policy-testing)）。

**已知失效。** 策略测试跑空也会成功：`opa test` 在没有任何测试运行时仍然成功，除非显式使用 `--fail-on-empty`（[OPA Policy Testing](https://www.openpolicyagent.org/docs/policy-testing)）。这就类比"一个不会失败的检查"。另外，策略未被真正执行时只是文档（参见下节 branch protection 的默认 bypass）；测试通过也不等于策略覆盖了真实输入空间。策略与数据漂移的风险，是由文档所述的"策略/数据解耦 + 测试由作者负责"推出的判断。

**对 Trellis 的适配。** Trellis 的检查是 hard-coded 的 `src/core` + profile 数据（`SPEC.md:499-501`），零依赖；为这类本地账本引入 Rego 运行时很可能得不偿失。应借的是"策略本身也要有测试和负控制"这一原则——与 Trellis 的 "A rule that cannot fail is not a rule"（`README.md:439-440`）一致——而不是 Rego 本身。

#### 2.7.2 GitHub branch protection 的审批

**解决什么。** Branch protection 把"合并前必须有 N 个批准""必须通过指定 status checks""必须解决对话"等策略变成强制条件；可以要求 code owner 批准；可以在新提交把 diff 改变时 dismiss stale approvals；可以要求最近一次可评审推送由推送者之外的人批准（[GitHub: About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)）。这是"审批绑定被批准内容、内容变化使旧批准失效"的最清晰产品先例。

**代价。** 规则复杂、多个设置的组合需要理解；branch protection 只允许单个规则生效，多个规则同时命中时难以判断哪个生效（[About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)）；管理员默认可以绕过，除非开启 "Do not allow bypassing the above settings"；组织还可以配置 bypass 名单（[Managing a branch protection rule](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule)）。

**已知失效。** 默认设置下管理员绕过（可由设置收紧）；"必须的批准"可由任何有 write 权限的人满足；"Dismiss stale approvals" 是可选项，不是默认；required status checks 默认可以由任何有 write 权限的人或集成设置状态，除非限定到特定 app 来源（[About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)）。这再次说明：策略只有被正确配置和执行时才是策略。

**对 Trellis 的适配。** "审批与内容 digest 绑定"已经是 Trellis 的既有设计（`SPEC.md:99-108`）；还值得借的是：让批准者必须是推送者/生产者之外的人；在新内容/新 commit 后让旧的批准失效（已部分实现）；明确谁是"规则文件"的保护者（GitHub 要求保护 CODEOWNERS 本身，[About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)）。**形式主义风险**：规则存在但没有执行、管理员/bypass 成为默认出口、审批数量不绑定到被批准内容。

---

## 3. 适配判断一览

| 做法 | 解决的核心问题 | 主要代价 | 已知失效 | 对 agent 流程账本的适配 / 何时变形式 |
|---|---|---|---|---|
| Stage-Gate | 分阶段投入、go/kill、组合可见 | 官僚化、材料与评审时间 | 严格 gate 造成僵化与学习失败；审批疲劳；只通过不终止 | 适合稀疏的项目级门；**变成形式**当门没有 kill/hold、或每个任务同权重审批 |
| ADR | 决策理由与后果的长期记忆 | 写作、维护、发现成本 | write-only；status 漂移；被当设计指南；被当执行证据 | 适合决策账本；**变成形式**当每个小决定都强制写、或 ADR 代替证据 |
| RFC | 重要设计变更的公开讨论与异议处理 | 时间、参与、维护 | 投票化、horse-trading、接受不等于实现 | 适合少量高影响设计决定；**变成形式**当没有真正异议、或只有文档没有 disposition |
| CODEOWNERS | 把评审路由给领域 owner | 映射维护、语法/权限坑 | 自动请求不等于强制；任意一个 owner 批准；规则文件未保护 | 借"归属显式 + 规则自我保护"；**变成形式**当照搬路径所有权但无人维护 |
| DoR / DoD | 开始与完成的可共享标准 | DoD 过弱/过强；DoR 阻塞并行 | DoR 变 contract/phase-gate；DoD 变任务清单 | DoD 很适配（验收+证据）；DoR 宜做结构检查而非硬性人门 |
| SLSA provenance / attestation | 产物构建来源可验证、可追溯 | 构建平台、签名、验证、依赖完整性 | L1 可伪造；存档不验证；把 provenance 当质量保证 | 借"验证等级/独立验证"；**变成形式**当只存 attestation 不验证 |
| 可复现构建 | 产物与源码/构建方式逐位对应 | 环境固定、确定性要求高 | 非确定性无法复现；不证明源码可信 | 只对构建型产物有意义；Trellis 用命令+树摘要的轻量类比即可 |
| OPA / Rego | 策略与实现解耦、可版本化可测试 | 新语言、运行时、测试维护 | 空测试也成功；测试仅覆盖已知输入；策略未执行 | 借测试/负控制原则；零依赖本地 CLI 不宜引入 Rego |
| Branch protection 审批 | 内容绑定的强制批准、过期、强制检查 | 配置复杂、绕过设置、权限管理 | 管理员默认绕过；stale 默认未开启；状态可被任意写者设置 | 与 Trellis gate digest 高度同构；下一步补身份和审批依据 |

---

## 4. 对 Trellis 的 3 条建议

### 建议 1 — 给证据加"验证等级"，并把结论绑定到验收条款与工作树

**现在哪个具体设计造成问题。** 证据记录同时包含机器可核对字段（本地文件 sha256、`commit`/`dirty`/`worktree`、`EVIDENCE_STALE_TREE`）与自述字段（`verdict`、`producedBy`、可选 `proves`）（`SPEC.md:308-347`）。`task finish` 会运行任务自己的 `Verification` 命令并记录 passing evidence（`SPEC.md:291-295`）；于是"这是一条 pass"和"它证明了哪个验收条款、由谁独立确认"之间没有分级。一个 agent 可以选择容易通过的命令、让证据不指向任何验收条款（`proves` 留空）、或用自述的 verdict 让 G5/G6 通过。Trellis 已经有"证据必须 verify"的检查，但没有"验证者独立于生产者"的语义。

**建议的改动。**
1. 在 evidence/check 结果上加一个**验证等级**，例如 `asserted`（生产者自述）、`machine-rechecked`（Trellis 能重算哈希/确认 commit 与当前树）、`independently-checked`（由与生产者不同的已认证主体重新执行或审查）。profile/gate 可设最低等级；G5/G6 可要求验收关键项达到更高级。
2. 把 `proves` 从可选改成 gate 可选启用：**每个 acceptance 子句至少有一条 pass evidence 指向它**；没有覆盖的条款不能被 G5/G6 当作完成。这直接复用已有字段，不需要新协议。
3. URL/commit 型证据在无法解析/校验时停留在 `asserted`；不要因为记录存在就当成已验证。`verify`/`report` 显示等级分布与未覆盖条款。

**改后哪个可观察量会变。** 当前 `report` 能数"done 但没有 passing evidence"的任务（`README.md:376-380`）；改后可新增：done 任务中仅 `asserted` 证据的占比、未覆盖的 acceptance 子句数、被拒绝的 gate 中因证据等级不足的数量、证据树过期数量。目标是让 `asserted` 在 G5/G6 不再能单独关闭任务。

**先例。** SLSA 用 L1/L2/L3 区分"存在 provenance / 平台签名 / 加固构建"，并明确 L1 可伪造（[SLSA levels](https://slsa.dev/spec/v1.0/levels)）；GitHub attestation 要单独 `verify`（[GitHub Docs](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)）；可复现构建用逐位比较回答"是否来自同一源码"（[definition](https://reproducible-builds.org/docs/definition/)）。**不要**为此引入完整构建签名或要求所有任务的可复现构建；Trellis 的规模只需要明确"谁独立验证了什么"。

### 建议 2 — 让"批准"是可认证、独立、对内容负责的决定

**现在哪个具体设计造成问题。** 门批准是状态账本里的事件，包含 approver、时间、note（`SPEC.md:52-53`），但核心输入 `--by role:name` 自述、不是凭据（`SPEC.md:361-363`）。因此"不允许同一角色既生产又批准"只能检查角色字符串；同一个 agent 完全可以在有 shell 的会话里以 `human:...` 或 `reviewer:...` 身份调用 `gate --approve`。MCP 不暴露 gate approval 只是一个工具面约定（`README.md:169-170`），不是认证边界。另一方面，agent 连续跑任务时，每个 G5 review 都会产生一次"停下等人"的机会（`README.md:191-204`），任务多时可能变成高频审批。

**建议的改动。**
1. 区分 `claimedActor`（`--by`）与 `authenticatedActor`：对需要人类作为批准者的 gate 与 waiver 要求经过带认证的渠道（例如操作系统用户、带签名的批准 receipt、外部审批服务），把认证强度写入记录；`check` 按门的要求拒绝不满足认证强度的批准。不要声称已经完全防篡改，只把现有自述身份显式降级为"未认证"。
2. 强制**生产者 principal ≠ 批准者 principal**（不是两个角色标签）。如果 G5 由自动检查完成，就记录为自动检查而不是人类审查；人类只批准真正需要判断的项。
3. 批准事件记录**被审查的内容**：已有 artifact digest（`SPEC.md:99-108`），再加所依据的检查/evidence id 与策略版本；这样"批准过"可以复核。策略版本目前在未实现清单里（`SPEC.md:553`），正好可在批准语义里补上。
4. 控制审批频率：保留项目/计划级的 gate，把低风险任务的 G5 改为抽样/分层检查，而不是给每个任务同等人力仪式；否则会复制"逐动作权限提示 97% 被点过"的失效模式。

**改后哪个可观察量会变。** 当前 `report` 能看 gate/task 数量、阻塞检查、无证据 done、超期 lease（`README.md:377-380`）；改后可统计：未认证的人类批准数、生产者=批准者的 principal 对数、无 evidence/检查依据的批准数、G5 批准数/任务数、审批延迟与拒绝率、抽样复检发现的问题数。目标值：需要人类批准的 gate 中未认证批准数为 0；同 principal 对为 0；用指标观察审批是否是橡皮图章。

**先例。** GitHub 要求批准、可开启 "Require approval of the most recent reviewable push by someone other than the person who pushed it"、可在新提交后 dismiss stale approvals（[About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)）；Anthropic/Claude Code 的数据显示计划审批拒绝率 39% 而权限提示只有 3%，说明审批粒度影响注意力质量（[Claude Code](https://claude.com/resources/articles/auto-mode-default-in-claude-code)，厂商自报）；预印本显示评审者疲劳可能使更多升级审批反而更不安全（[arXiv 2606.08919](https://arxiv.org/html/2606.08919v1)，建模结果，非人类实验）。RFC 7282 的"不要用投票/人数替代对异议的处理"也支持：批准应绑定到被处理的问题，而不是计数（[RFC 7282](https://www.rfc-editor.org/rfc/rfc7282.txt)）。

### 建议 3 — 把豁免做成有范围、有期限、可结案的例外

**现在哪个具体设计造成问题。** 只有人类可 waive、需理由、记录可见（`SPEC.md:96-97`），这是好事；但 waiver 被明确设计为**不 stale**，因为它是"explicit human decision"（`SPEC.md:106-107`）。这对一次性的人类判断是合理的，但 agent 项目会持续数周/数月，缺失 artifact 的情况可能后来被补齐、被审查的内容可能改变；豁免若永不失效，就会从"例外"变成长期政策。当前 G1 缺 RESEARCH 可整体 waive、而 waiver 又不产生研究内容（`SPEC.md:486-490`），正说明 waiver 是内容缺失的旁路，不是完成。

**建议的改动。**
1. 把 waiver 建模成**例外对象**，而不是 gate 状态：记录被豁免的具体 check/gate、批准时的 artifact digest、已认证的人类批准者、理由、到期时间/续期、结案条件。状态区分 `approved` 与 `waived`；waiver 不冒充通过。
2. 在以下情况要求重新确认：依赖 artifact 的 digest 变化、被豁免的缺失条件已被补齐、到期；若条件已满足则自动结案。不要继续把"人类曾经同意"当作永久有效。
3. 在 `status`/`report` 里把 waiver 作为**治理债务**显示：开放 waiver 数、按 gate/年龄分布、由 waiver 通过的 gate 比例、已过期/即将到期数量。让"这次批准是靠豁免"可见；必要时为高安全风险 invariant 设置不可 waive 的检查。

**改后哪个可观察量会变。** 当前 `status` 能显示 waiver，但没有其年龄与到期；改后可观察：开放 waiver 数/中位年龄、waiver 通过的 gate 占总通过比例、过期未续期数、被补齐后结案数。目标不是消灭所有 waiver，而是降低"长期无主的豁免"。

**先例。** RFC 2026 的 variance 程序是**一次性、临时**的破例：声明具体 provision、说明问题与 benefit/cost、经过至少 4 周的 extended Last-Call，才能由 IESG 批准，且永久修改仍须走正常 BCP 流程（[RFC 2026 §9.1](https://www.rfc-editor.org/rfc/rfc2026.txt)）；GitHub 的 bypass 名单是显式、可配置的，批准可在内容变化后被 dismiss（[branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)）。Sethi 与 Iqbal 的结果提醒：放宽 gate 评价条件本身不能修复过严标准造成的僵化（[Sethi & Iqbal 2008](https://journals.sagepub.com/doi/10.1509/jmkg.72.1.118)）；因此 waiver 不应被用来长期替代对 gate 设计的修复。

---

## 5. 未证实与边界

- **未证实：** "gate fatigue" 未找到同行评议的统一构念定义。本文引用的是 AI 审批场景下的行业定义（Fullstack）、厂商遥测（Anthropic）和一份未同行评议的预印本；它们的机制相符，但证据等级不同，不能当作"Stage-Gate 的 gate fatigue 已被证实"。
- **未证实：** "checkbox theatre" 作为固定英文术语，未找到权威、可引用的定义；本文用 FRC 的 "tick box" 调查与 Power 的 "rituals of verification" 作为相邻证据。也没有找到专门针对 Stage-Gate "checkbox theatre" 的定量研究。
- **厂商与预印本局限：** Anthropic 的 97%/39%/13.6% 数据来自其自身文章，研究由厂商组织；arXiv 2606.08919 的 125 条动作集只有一个作者的人工标签、评审者是 LLM persona、疲劳曲线是假设模型，作者明确说 inverted-U 是建模结果而非人类实验。这些都是"方向性证据"，不应被写成普适定律。
- **未对 Trellis 做使用测量：** 本文没有 Trellis 项目的真实审批率、waiver 率或 G5 拒绝率，因此不能声称 Trellis 已经发生 rubber-stamping；建议中的目标可观察量是提案，不是现状统计。
- **访问限制：** 少数出版商/商业站点有订阅或反爬限制；本文只引用实际抓取到全文或摘要的页面，未引用无法核实的数字。OUP 站点因 JS 挑战未能抓取正文，但该书的书目信息与副标题来自搜索结果；本文只使用其书名概念，不引用具体页码或统计。

---

## Sources（检索日期 2026-12-15）

### Stage-Gate 与批评

- Cooper, R. G. (2008). *Perspective: The Stage-Gate® Idea-to-Launch Process—Update, What's New, and NexGen Systems*. Journal of Product Innovation Management. <https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1540-5885.2008.00296.x>
- Sethi, R., & Iqbal, Z. (2008). *Stage-Gate Controls, Learning Failure, and Adverse Effect on Novel New Products*. Journal of Marketing. <https://journals.sagepub.com/doi/10.1509/jmkg.72.1.118>
- Stage-Gate International. *The 6 Principles of Stage-Gate*. <https://www.stage-gate.com/blog/6-principles-of-stage-gate/>
- Fullstack Labs (2026-10-01). *Gate Fatigue: When Human Approval Stops Meaning Anything*. <https://www.fullstack.com/labs/resources/blog/gate-fatigue-when-human-approval-stops-meaning-anything>
- Turan, E. (2026). *Oversight Has a Capacity: Calibrating Agent Guards to a Subjective, Fatiguing Human*. arXiv:2606.08919. <https://arxiv.org/html/2606.08919v1>
- Anthropic (2026). *Auto mode is now the default in Claude Code for Pro, Max, Ultra, and Team plans*. <https://claude.com/resources/articles/auto-mode-default-in-claude-code>
- Power, M. *The Audit Society: Rituals of Verification*. Oxford University Press. <https://global.oup.com/academic/product/the-audit-society-9780198296034>
- Financial Reporting Council / YouGov (2016). *YouGov survey — Confidence in the Value of Audit*. <https://www.frc.org.uk/docs/1058/html/>

### ADR、RFC、CODEOWNERS、DoR/DoD

- Nygard, M. (2011-11-15). *Documenting Architecture Decisions*. <https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions>
- Microsoft Azure Well-Architected Framework. *Maintain an architecture decision record (ADR)*. <https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record>
- Thoughtworks Technology Radar. *Lightweight Architecture Decision Records*. <https://www.thoughtworks.com/radar/techniques/lightweight-architecture-decision-records>
- Bradner, S. (1996). *The Internet Standards Process — Revision 3*. RFC 2026, BCP 9. <https://www.rfc-editor.org/rfc/rfc2026.txt>
- Resnick, P. (2014). *On Consensus and Humming in the IETF*. RFC 7282. <https://www.rfc-editor.org/rfc/rfc7282.txt>
- Rust RFC repository. *The Rust RFC process*. <https://github.com/rust-lang/rfcs>
- GitHub Docs. *About code owners*. <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners>
- GitHub Docs. *About protected branches*. <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches>
- GitHub Docs. *Managing a branch protection rule*. <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule>
- Schwaber, K., & Sutherland, J. (2020). *The Scrum Guide*. <https://scrumguides.org/scrum-guide.html>
- Scrum.org. *Why isn't the Definition of Ready described in the Scrum Guide?* <https://www.scrum.org/resources/blog/why-isnt-definition-ready-described-scrum-guide>
- Cohn, M. *The Dangers of a Definition of Ready*. <https://www.mountaingoatsoftware.com/blog/the-dangers-of-a-definition-of-ready>

### 证据与证明机制

- SLSA. *Build provenance* (v1.0). <https://slsa.dev/spec/v1.0/provenance>
- SLSA. *Security levels* (v1.0). <https://slsa.dev/spec/v1.0/levels>
- GitHub Docs. *Using artifact attestations to establish provenance for builds*. <https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations>
- Reproducible Builds. *Definitions*. <https://reproducible-builds.org/docs/definition/>

### 策略即代码

- Open Policy Agent. *Philosophy*. <https://www.openpolicyagent.org/docs/latest/philosophy/>
- Open Policy Agent. *Policy Testing*. <https://www.openpolicyagent.org/docs/policy-testing>
