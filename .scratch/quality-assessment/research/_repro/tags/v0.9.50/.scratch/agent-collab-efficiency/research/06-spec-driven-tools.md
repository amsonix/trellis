# 06 — 规格驱动工具：核心机制、强制力等级与 Trellis 的取舍

调研日期：2026-12-12。方法：只读检视五个项目的一手仓库源码与官方文档（不采信介绍文章），源码固定到 commit。
外部结论给 URL（源码用 permalink），本地结论给 `文件:行`。未运行任何测试，未修改仓库其他文件。
置信度只对"该不该这么做"下判断，逐条给推翻条件。

---

## 0. 结论先行

1. **五个工具里没有一个是"文档驱动的硬约束"**。真正能挡住 Agent 的只有三处执行体：**工具调用拦截**（Kiro hooks）、**运行态状态机**（Spec Kit / Kiro 的 workflow 引擎）、**CLI 校验器**（OpenSpec / BMAD / Trellis）。其余全部是提示词、模板和目录约定。→ §1、§2
2. **唯一到达"Agent 绕不过去"等级的机制是 pre-tool hook**：Kiro 的 `PreToolUse` hook 可以拒绝工具调用并把理由回给模型，`PermissionRequest` hook 可以用退出码 2 拒绝一次权限询问。这是 Trellis 当前最大的结构性缺口（`SPEC.md:467` 自认 lease 只是 advisory，`AGENTS.md` 把 file-level write enforcement 列为未实现）。→ §2.2、D1
3. **运行态状态机是"顺序"的硬约束，不是"质量"的硬约束**：Spec Kit 的 `gate` step + `on_reject: abort` + `workflow resume` 能保证没批准就进不了下一步，但门里通过什么由人判，且 verdict 只是 CLI 参数，能跑 CLI 的 Agent 可以自我批准。Kiro workflow 的 `stopCondition.fileCheck` 是同一思路的机器版（读 JSON 的 `verdict` 字段），但它自己也写 "iteration caps … do not prove quality"。→ §2.1、§2.2
4. **CLI 校验器是性价比最高的一档，而且好工具都做了两档**：OpenSpec 的 `validate` 把结构问题（缺段、requirement 无正文、Why 长度、delta 数量）默认判 ERROR，把内容问题（缺 SHALL/MUST、无 scenario、requirement 过长、Purpose 过短/占位）默认判 WARNING，`--strict` 才把 warning 计入失败；BMAD 的 `spec_lint.py` 更保守：默认 **exit 0 + JSON 警告**，`--fail-on-findings` 才进 CI。**"默认阻断结构、默认建议内容"**是本次最可直接复用的设计选择。→ §2.3、§2.5、D5
5. **"spec 生成代码"路线已在 Tessl 自身被放弃（至少从公开文档面）**：Tessl 起步于 spec-as-source（`.spec.md` 为主产物，`tessl build`/`edit`/`document` 围绕规格工作），当前文档里 `tessl build` 与 `.spec.md` 在非 changelog 页面**零出现**，包装格式从 tile 迁到 plugin，产品重心变成 skill/rule 注册表 + eval + CI verifier。这是该路线最硬的公开反例。→ §2.4
6. **每个硬门最后都配了逃生舱**：OpenSpec `archive --no-validate/--yes`，BMAD `--fail-on-findings` 的反向（默认不阻断），Kiro Quick Spec（跳过逐阶段审批）。Trellis 自己也有 `--force`、`--observe`、waiver。**没有逃生舱的硬门会被绕开，或者被加一个逃生舱**——这决定了 D1/D2 必须默认 observe。→ §3、§4

---

## 1. 判定标准：什么叫"硬约束"

一个机制算 hard，当且仅当：Agent 在正常执行路径上**无法只靠改提示词、改文档或换一句话绕过**，必须遇到一个返回非零退出码、拒绝动作或状态机拒绝的执行体。

| 等级 | 形态 | Agent 能否绕过 | 例子 |
|---|---|---|---|
| L4 | 工具调用拦截 | 不能（除非关掉 hook） | Kiro `PreToolUse` 拒绝写越界文件 |
| L3 | 运行态状态机 | 不能，但可放弃/重开 run | Spec Kit `gate` + `abort`；Kiro workflow `fileCheck` |
| L2 | CLI 校验/拒绝 | 能——只要不调用它 | OpenSpec `validate`/`archive`；`trellis gate approve` |
| L1 | CI 门 | 能——改 CI 或不推送 | Tessl `change verify`；`openspec validate --strict` |
| L0 | 提示词/模板/目录 | 能，无损 | Constitution Check、step 文件、steering |

关键区分：**L2 的硬只在"你调用了它"之后成立**。Spec Kit 的 `setup-tasks.sh` 在没有 `plan.md` 时确实 `exit 1`，但没有任何东西强制 Agent 去跑这个脚本；OpenSpec 的 `archive` 会拒绝，但 `validate` 同样可以被跳过。把 L2 当 L4 宣传，是这类工具最常见的过度承诺。

---

## 2. 逐个工具

### 2.1 GitHub Spec Kit

检视版本：`github/spec-kit@397432e`（2026-12-11）。

**核心机制**：从"一组 slash command 模板"演化成了**多层可组合的包系统** + **可执行的 workflow 引擎**。README 自己的能力表列出十余项，核心是 integration / extension / preset / workflow / workflow-step / bundle / catalog / overlay 这八层（<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/README.md>）。经典 SDD 仍是 `/speckit.specify → plan → tasks → implement`，加上 `clarify`/`analyze`/`checklist`/`converge`/`constitution` 等质量命令（`templates/commands/` 共 9 个）。

**硬在哪**：

- **L3，run 级顺序**。`workflows/speckit/workflow.yml` 在 `specify` 与 `plan` 之间插了 `type: gate` 的 `review-spec`，`on_reject: abort`；`plan` 与 `tasks` 之间再一个 `review-plan`。
  <https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/workflows/speckit/workflow.yml>
  `docs/workflows/api.md` 写死了语义：`on_reject: abort` 时 reject → `StepStatus.FAILED` 并 halt run；gate 暂停时引擎保留输入与步骤结果；恢复要带 verdict input（`docs/workflows/overview.md` 给出 `specify workflow resume <id> --input speckit_review_spec_verdict=approve`）。注意：verdict 是**命令行参数**，能跑 CLI 的 Agent 可以自我批准——它的硬只在"顺序"，不在"审批人身份"，这点不如 Trellis 的 approver 角色。Spec Kit 自己的文档也写 "Gates do not make untrusted shell text safe."（`docs/workflows/developing.md`）。
  <https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/docs/workflows/api.md>
- **L3，shell step 失败即中止**。`src/specify_cli/workflows/step/shell/__init__.py:161` 在 `returncode != 0` 时抛 `Shell command exited with code N`，按 `api.md` 的规则中止整个 run。
- **L2，模板/前置脚本**。`setup-tasks.sh:32-40` 在缺 `plan.md`/`spec.md` 时 `exit 1`；`check-prerequisites.sh:140-168` 在缺 feature 目录/`plan.md`/`spec.md`（`--require-tasks` 时还缺 `tasks.md`）时 `exit 1`。但它们只是命令模板里"建议先跑"的脚本。
  <https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/scripts/bash/setup-tasks.sh>
- **版本声明（注意：advisory）**。workflow 头部 `requires.speckit_version: ">=0.15.1"`，但引擎源码把 `requires` 明确注释为 "the **advisory** pre-conditions documented for workflows"（`src/specify_cli/workflows/engine.py:164-171`），只校验形状（非 mapping 即报错，`engine.py:380`），不拦版本。这是一个**声明点**，不是版本门——如果 Trellis 要抄，要先决定它是门还是声明。

**软在哪**：

- `plan-template.md` 的 **Constitution Check** 写着 "*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*"，但这一节由 Agent 自己填写，`plan.md` 里写 "PASS" 就算通过；命令模板里"ERROR if violations unjustified"（`templates/commands/plan.md:68-69`）也只是给模型的话。
  <https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/templates/plan-template.md>
- `analyze` / `checklist` / `clarify` 全部是 prompt：输出是一段报告，没有 schema，也没有读报告的消费者。
- `templates/spec-template.md` 的章节要求（必须写 "Acceptance Scenarios" 等）只是模板里的占位文字，没有 linter。

**负担信号（复杂度，不是已证伪）**：这些层叠加后，文档站被拆成 bundles / presets / extensions / workflows / workflow-steps / integrations / catalogs / authentication / air-gapped 等分区；一个只想"先写 spec 再写码"的团队要先理解包系统。这不是被证明的失败，而是**入口成本**：Trellis 若照搬，会把零依赖协议变成包管理器。

**值得借的**：
1. **gate 作为一次 run 的持久状态**（暂停 → 人给 verdict → resume），比"审批写进 Markdown"更可审计。
2. **workflow 顶部声明机器可读的 `requires`**（版本、集成），并让 lint 拒绝非法形状；至少要诚实标注它是 advisory（Spec Kit 源码就是这么注释的）。
3. **`--json` 单一文档输出**（`docs/workflows/cli.md` 的 paused run 形状带 `gate.options/choice`），Agent 侧可解析。

**不值得借的**：YAML workflow 引擎本体（Trellis 的 CLI 已经承担状态机，再引入一层 DSL 是重复）、preset/extension/bundle/catalog 四层包系统。

---

### 2.2 AWS Kiro

检视文档：kiro.dev（页面更新 2026-08 至 2026-12）。Kiro 是闭源产品，没有可读源码，故只采信官方文档。

**核心机制**：三层——**specs**（`.kiro/specs/<name>/{requirements,design,tasks}.md`，EARS 记法）+ **hooks**（`.kiro/hooks/*.json`，事件触发的命令或 Agent 动作）+ **workflows**（YAML 编排，`step`/`parallel`/`repeat`/`watch`）。

**硬在哪**：

- **L4，PreToolUse hook 可以拒绝工具调用**。hooks 是独立 JSON 文件（`.kiro/hooks/*.json`，页面按 surface 列出各 trigger 的可用性，IDE 与 CLI V3 都读取）；`PreToolUse` 的文档原话："Triggers when the agent is about to invoke a tool. **Can validate and block tool usage.**" 工具名支持 `read`/`write`/`shell`/`web`/`spec` 类别与 `@mcp` 选择器。
  <https://kiro.dev/docs/hooks/types/>
- **L4，PermissionRequest hook 可以 allow/deny 一次权限询问**：返回 `{"hookSpecificOutput":{"decision":{"behavior":"deny","message":...}}}`，或退出码 2；"deny or exit code 2 from any Hook wins over allow"。它拦不住 policy 已 deny 或需要人类的提示，但足以把"越界写"变成一条可执行的团队规则。
- **L3，workflow 的 `stopCondition.fileCheck`**。文档原话："`fileCheck` gives the runtime an **enforceable stopping condition**; a success claim in prose alone does not end the loop."；`repeat` 配 `maxIterations` + `onMaxIterations: abort|pause`，`parallel` 有 `joinPolicy`。
  <https://kiro.dev/docs/workflows/patterns/>
- **L3（仅就 IDE 观察），spec 的三阶段审批门**。标准 Feature Spec 在 requirements → design → tasks 之间每步要 review 后才继续；官方的对照物是 Quick Spec："Instead of approving each phase before the next begins… **auto-generates** requirements, design, and tasks in sequence, **with no approval gates between phases**."
  <https://kiro.dev/docs/specs/quick-spec/>

**软在哪**：

- requirements 的 EARS 质量（"WHEN … THE SYSTEM SHALL …"）是模板与校验建议，不是 linter；"Analyze Requirements" 是一次 Agent 分析，不是规则。
- hooks 本身不校验产物内容；`PostTaskExecution` 跑测试，但文档只承诺"report failures"，没有说会阻断任务完成。

**负担信号（已缓解，不是已证伪）**：Quick Spec 的存在就是"逐阶段审批门太重"的产品级承认；文档甚至给出适用边界——"Use standard Feature Specs when … the review gates genuinely add value for your team."（同上）。Kiro workflows 文档也自我限定："A workflow does not make an agent read-only by itself; the selected agent tools and permissions still govern side effects."（patterns 页）

**值得借的**：
1. **pre-tool 拦截**（D1）。这是 Trellis 缺、且除 Kiro 外其他三家也没有的层级。
2. **机器可读的 stop condition**：把"完成的证据"做成一个 JSON 文件里的 `verdict` 字段，由运行时读取，而不是由 Agent 口头声明。Trellis 的 evidence 已经有 `verdict`，差在"谁读"。
3. **审批门要允许降级**：Quick Spec 对应 Trellis 的 profile/`--fast` 路径——要么给低风险 profile 更少的门，要么会被绕开。

**不值得借的**：spec 三段式目录（requirements/design/tasks 与 Trellis 的 PROJECT/ARCHITECTURE/ROADMAP/TASKS 重复）、cloud workflows 依赖、按阶段点"Approve"的纯人工门。

---

### 2.3 BMAD-METHOD

检视版本：`bmad-code-org/BMAD-METHOD@5b9138e`（v7.2.1，2026-12-06）。

**核心机制**：v7 已从"agent persona + 模板"重构为 **Agent Skills 包**：`skills/<module>/<skill>/` 内含 `SKILL.md`、`bmod.toml` 清单、step 文件、Python 脚本；安装走 `npx skills add` 或 plugin marketplace（`pyproject.toml` 头注释明确"不是可分发包，仓库树本身是被安装物"）。工作流是 **step-file 架构**：一次只读一个 step 文件，按序执行，到 checkpoint 停下等人。

**硬在哪**：

- **L2，激活器会 HALT**。`bmad-build/SKILL.md` 让 Agent 跑 `render_skill.py --require-version 2`；脚本在版本不足、配置键非法、模板错误时输出 `HALT: <reason>` 并停止（`skills/core-tools/bmad/scripts/render_skill.py:958-979`）。`workflow.md` 里还用 `halt()` 校验 `workflow.route` / `workflow.review` 的取值。
  <https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/skills/method/bmad-build/workflow.md>
- **L2，清单校验进 CI**。仓库根的 `action.yml` 是一个 composite GitHub Action，用 `validate_manifests.py` 校验调用方仓库里的每个 `skills/*/bmod.toml`。
  <https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/action.yml>
- **L2，`tickets.py` 的结构性拒绝**：`done` 状态只能由用户或 orchestrator 用 `tickets.py mark` 写，build 只写 `built`/`in-review`；有 plan 的 ticket 拒绝再被当新票处理；program/parent initiative 上的 `find/pull/mark` 直接报错。
  <https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/tools/ticket-tree-rules.md>
- **L2，`tickets.py trace`**：确定性审计 declared requirement / capability 覆盖、悬空 `covers`、`context:` 路径存在性、plan 覆盖。
- **L1（可选），`spec_lint.py`**：检查 EARS 形状、无主语被动句、模糊词、>25 词句子；**默认 exit 0 只给 JSON 警告**，`--fail-on-findings` 才非零。仓库文档原话："It exits `0` with JSON warnings by default so human-edited artifacts are nudged rather than hard-blocked (`--fail-on-findings` opts into non-zero CI gating)."
  <https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/skills/method/bmod-method/scripts/spec_lint.py>

**软在哪**：

- step 文件里的 "CRITICAL: never skip steps"、"WAIT FOR INPUT"、"Sequential Enforcement" 全是给模型的话；没有任何运行时阻止跳步。
- Definition of Ready / scope 900–1600 tokens 等标准被自己标注为 "Neither limit is a gate. Both are proposals with user override."（`bmad-build/workflow.md`）——这是一个很诚实的软约定样本。

**负担信号（已被自身修复动作证明）**：v7.2.0 changelog 的标题句是 "removes early-flow friction"；v7.2.0 的 features 里出现 "Frictionless pre-commitment runs"、"silently drop `/{active_initiative}` … instead of prompting"。每个 skill 还带 `not_when` 路由字段（如 `bmad-build` 的 `not_when = "Trivial typo/config edits"`），说明误触发与仪式感是真实成本。
<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/CHANGELOG.md>

**值得借的**：
1. **advisory-by-default + 显式 `--fail-on-findings`**（D5）：同一份检查，本地是提醒，CI 才阻断。这是"软约定升级为硬约束"的最平滑路径。
2. **`<frozen-after-approval>` 意图块**：plan 里冻结 story 的 `REQ/CAP/INV/OKR` ID 与 `context:` 路径，后续只许在冻结块外改。Trellis 的 gate digest 已经覆盖了"产物变了就 stale"，但没有"单任务执行期间冻结验收条款"的显式块——不过 Trellis 的 `TASKS` digest 已经把 acceptance 纳入结构摘要（`SPEC.md:112-114`），所以只差"执行中可见的冻结副本"，优先级低于 D1/D2。
3. **`trace` 式覆盖审计**（D2）：Trellis 的 `coverage.mjs` 已经做 ROADMAP 退出标准 → task `Source` 的映射，但没做到"task 验收条款 → evidence"。

**不值得借的**：step-file 微文件架构（一个任务读 5–8 个文件，token 成本高，且没有运行时强制）、24+ 个 skill 的角色路由、persona 化 agent。

---

### 2.4 Tessl

检视来源：`docs.tessl.io/llms-full.txt`（1.38 MB，2026-12-12 抓取）与 `tesslio/*` 公开仓库。CLI 闭源，故只采信官方文档。

**核心机制（当前）**：已经不是 spec 工具，而是 **agent context 的包管理与质量门**：rules（总是生效）/ skills（按需加载）/ plugins（带 MCP server 与 hooks 的版本化包）/ Registry / evals / verifiers / loops（云端定时 Agent）。

**硬在哪**：

- **L1，verifier + `verify` 配置**：verifier 是"LLM-as-judge 对照 JSON 里的不变量"；`tessl.json` 的 `verify` 块用 include/exclude glob 选文件并给每条规则 `warn` 或 `error` 级别；`tessl change verify` 在 `error` 级别命中时非零退出，GitHub App 的 "Verify PRs" 会因此 fail check。文档明确 `warn` 只警告、`error` 阻断。
  <https://docs.tessl.io/codifying-and-enforcing/verifiers-overview.md>
  <https://docs.tessl.io/codifying-and-enforcing/verify-agent-changes-in-ci.md>
- **L1，review 分数阈值**：`tessl review run ./my-skill --threshold 80`，低于阈值非零退出；`--json` 供脚本读取。
  <https://docs.tessl.io/codifying-and-enforcing/gate-skill-quality-in-ci.md>
- **差分作用域是默认**：只验 PR 改动的文件；`--all` 做全量审计；`--changed-verifiers-scope all` 处理"规则本身变严"的场景。文档还诚实说明 "a run with no targets has not tested the rule"。

**软在哪**：rules 是 always-on 上下文（L0）；skills 是"按 description 匹配加载"的提示词包；registry 的版本/评分是分发层，不约束本仓库行为。

**最重要的发现（路线被放弃）**：Tessl 早期是 spec-as-source 框架——`.spec.md` 为主产物，`tessl build` / `tessl edit` / `tessl document` 一组命令围绕规格与代码工作（这些命令如今只出现在 CLI changelog 里，<https://docs.tessl.io/changelog-cli.md>），当时的 "full-framework" 是 closed beta。当前文档中：

- 非 changelog 页面检索 `tessl build` / `.spec.md`：**0 处命中**（对 `llms-full.txt` 按页切分后逐页检索）；
- 包装格式迁移文档写明 "Tessl started with **tiles**: prepackaged bundles of context for agents. Since then, the wider agent ecosystem is settling on **plugins**…"；
  <https://docs.tessl.io/guides/use/tile-to-plugin-migration.md>
- 现在的 "Core concepts" 页只讲 rules / skills / plugins / registry / org / workspace / project / loop，不再有 spec 文件格式。
  <https://docs.tessl.io/introduction-to-tessl/core-concepts.md>

**值得借的**：
1. **差分作用域 + 全量审计两级**（D4）：Trellis 的 evidence 目前没有"只验改动路径"的概念；Tessl 的 `diff` 默认 / `--all` 显式审计，正好对应"任务级快检、门级全检"。
2. **`warn`/`error` 逐规则分级 + 渐进采纳**（D5）：与 Trellis `SPEC.md:435-445` 的 pass/warn/fail/unavailable 同构，可以直接对齐语义。
3. **`--json` 报告的 `deprecations` / `status` 数组**：机器可读的失败原因，Trellis 的 JSON envelope 已是同类。

**不值得借的**：LLM-as-judge 作为**阻断门**（概率未校准，Tessl 自己也把它放在 PR check 而非本地命令）、registry/workspace/SSO 那一整套平台设施、cloud loops。

---

### 2.5 OpenSpec

检视版本：`Fission-AI/OpenSpec@e6dd0c8`（v2.3.0，2026-12-11）。

**核心机制**：**change 目录 + 可声明 schema 的 artifact graph + 文档 delta 合并**。一次 change 在 `openspec/changes/<name>/` 下按 schema 产出 `proposal.md` → `specs/**/spec.md` → `design.md` → `tasks.md`；`openspec archive` 把 delta（ADDED/MODIFIED/REMOVED/RENAMED）合并进 `openspec/specs/` 主规格。

**硬在哪**：

- **L2，`validate` 是两档规则**。ERROR 来自 schema 与结构：`Why` 必须 50–1000 字符、`What Changes` 非空、deltas 1–10 条、requirement 正文非空、`skip_specs` 与存在的 spec 文件冲突。WARNING 来自内容语义：正文缺 SHALL/MUST（正文为空才是 ERROR）、requirement 没有 scenario、requirement >500 字符、Purpose 过短或仍是占位符、delta 描述过短。`--strict` 时 `valid = errors===0 && warnings===0`，否则只看 ERROR。
  <https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/src/core/validation/validator.ts>
- **L2，`archive` 拒绝**：校验失败 → `archive_validation_failed` + 退出码 1；有未完成任务 → `archive_tasks_incomplete`（JSON 模式必须 `--yes`）；跳过校验必须 `--no-validate` 且 JSON 模式还要 `--yes`。
  <https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/src/core/archive.ts>
- **L2/L3（半），`apply` 的 artifact 依赖**：schema 声明 `apply.requires: [tasks]`，`openspec instructions apply --json` 在缺依赖时返回 `state: "blocked"` + `missingArtifacts`；Agent 若遵守指令就会停。但没有 hook 阻止它直接改代码。
- **CLI 自己就是给 Agent 的 API**：`instructions <artifact> --json` 返回 `instruction`（该写什么）、`template`、`dependencies`、`unlocks`、`rules`、`references`——一份 150 行的 `docs/agent-contract.md` 把这些形状固定下来，连"哪些字段是 snake_case、哪些是 camelCase"都写了。

**软在哪**：`/opsx:apply` 是否真的先读 `instructions` 取决于 Agent；capability 命名规范、design 文档该写什么，都是 instruction 文本；"4 个 `#` 才是 scenario，3 个会静默失败"这种坑只能靠文档提醒（`schemas/spec-driven/schema.yaml` 里用 CRITICAL 标注）。

**负担信号（作者自己承认）**：`docs/agent-contract.md` 末尾有 "Known inconsistencies" 一节，列了 8 条（snake_case/camelCase 混用、四种 envelope 类型、`list --json` 复用 `status` 键等）；store/worktree 进入 beta，`openspec/` 根解析有 5 级优先级。**当一个协议的机器接口复杂到要写"已知不一致"清单时，它已经开始收税了。**

**值得借的**：
1. **声明式 artifact graph**（D3）：`requires` 依赖 + `apply.requires` + 每产物的 `instruction`，一份 schema 同时驱动"下一步写什么"和"缺什么不能 apply"。Trellis 的 G0–G7 必产清单写死在 `src/core/profiles.mjs` 的四个 profile 里，扩一个产物要改代码。
2. **normal / `--strict` 两档，且默认只阻断结构**（D5）：与 Trellis 的 warn/fail 可一一对应；关键在默认阈值设在哪一档。
3. **`instructions` 作为 Agent 的单一入口**：Trellis 的 `next` 已经接近，但 OpenSpec 把"该写什么、模板、依赖、解锁了什么"一次性给全。

**不值得借的**：以散文 delta 为主规格（没有代码/测试锚点，靠人读）、store/worktree 的多根模型、为兼容历史而保留的双壳命令。

---

## 3. 横向对比

| 工具 | 核心机制 | 最硬的一层 | 软的核心 | 谁在读产物 |
|---|---|---|---|---|
| Spec Kit | command 模板 + 包系统 + workflow 引擎 | L3 gate/abort + shell step 失败 | constitution/analyze/template | 人；引擎只读 gate verdict |
| Kiro | specs + hooks + workflows | **L4 PreToolUse 拦截**；L3 fileCheck | EARS 质量、spec 模板 | 运行时读 `verdict` JSON |
| BMAD | skills 包 + step 文件 + Python 工具 | L2 HALT / `tickets.py` / CI 清单校验 | step 文本、Ready-for-Development 标准、scope 建议 | 脚本读 ticket/plan；linter 默认只警告 |
| Tessl | rules/skills/plugins + eval + verifier | L1 `error` 级 verifier / threshold | rules 上下文、registry 评分 | CI check 读 verifier 结果 |
| OpenSpec | change 目录 + artifact graph + delta | L2 validate/archive | apply 指令、命名规范 | CLI 读 spec/任务；Agent 读 instructions |
| Trellis | 阶段 + G0–G7 + 任务板 + evidence | L2 `gate approve` / `guard commit` / `task report done` | SKILL.md、模板、prose 检查 | 自己读 JSON/表格；digest 防 stale |

一句话：**除 Kiro 的 tool hook 外，没有工具能强制 Agent 在写代码前读规则；但所有工具都能阻止"记录上不合法"。** Trellis 已经站在第二类的第一梯队（gate digest、stale、waiver、audit、negative control 都有），缺的是第一类的最外层。

---

## 4. 对 Trellis 的决策

格式：决策 → 依据 → 落地形态 → 验收（必须能红的负控） → 置信度 → 推翻条件。

### D1（高）加一层 pre-write 拦截，作为 hook 适配器，不做平台插件

**决策**：新增 `trellis guard write`，从 stdin 读通用 JSON（`{tool, tool_input, cwd, session_id}`），按 `task claim` 的 lease + scope 判定路径；`--observe` 只记 `guard.write.observed` 并退出 0；非 observe 时默认退出码 2，`--json` 时输出 `{"decision":"deny","reason":...}`。同时给出 Kiro `.kiro/hooks/*.json` 的即用片段（`PreToolUse` + `matcher`）与一份与宿主无关的 stdin JSON 约定，文档里明确"这是宿主能力，不是 Trellis 的 invariant"。

**依据**：Kiro 的 `PreToolUse` 文档原话 "Can validate and block tool usage"（<https://kiro.dev/docs/hooks/types/>）；Trellis 自己承认 `SPEC.md:467` "The lease is advisory to writers who do not run the guard"，`AGENTS.md` 把 "File-level write enforcement" 列为 intentionally missing。

**验收（负控）**：`test/` 里放一份伪造的 PreToolUse 载荷，路径不在 scope → 期望 deny（exit 2，或 `--json` 时 `decision: deny`）且 reason 含 `OUT_OF_SCOPE`；同载荷 `--observe` → exit 0 且有 audit 事件；路径在 scope → exit 0。三个用例缺一不可。

**置信度：高**（这是唯一 L4 机制，且与 Trellis 现有 lease 模型同构）。
**推翻条件**：若目标宿主（DSH/团队实际用的 Agent）没有能在工具调用前阻断并把 reason 回给模型的 hook，那么 D1 退化为"多一个需要主动调用的 L2 命令"，价值大幅下降——此时应只保留 `guard write` 的 observe 形态，不宣传为强制。

### D2（高）把"验收条款 → evidence"的覆盖做成 G5 阻断规则

**决策**：`task report --state done` / G5 增加 `EVIDENCE_COVERAGE_GAP`：task 的 acceptance 若可枚举（编号项或 `|` 分隔项），每一项必须被至少一条 `verdict: pass` 的 evidence 的 `proves` 字段命中（子串或显式 id）；无法枚举时退化为"task 级至少一条 proves 指向该 task"。`proves` 从自由文本升级为可选受检字段。

**依据**：BMAD `tickets.py trace` 的确定性覆盖审计（<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/tools/ticket-tree-rules.md>）；Tessl 的 "each file against the specific rules you define for it"；Trellis `src/core/evidence.mjs:189-260` 已经有 `proves` 字段但只校验非空，`gates.mjs` 不读它。

**验收（负控）**：fixture 任务有 2 条 acceptance、只有 1 条 evidence 且 `proves` 命中第一条 → G5 fail，code `EVIDENCE_COVERAGE_GAP`；补第二条 → pass；`proves` 为空但 evidence pass → 仍是 fail（否则规则可被空 proves 绕过）。

**置信度：高**（"证据存在"和"证据覆盖验收"是两件事，当前只做了前者）。
**推翻条件**：若真实任务板里 acceptance 普遍是长句散文、无法稳定切分，则改为"task 级 + 人工 `--covers` 映射"，并接受覆盖率是软的；用 2–3 个真实项目的 TASKS.md 先测误报率。

### D3（中高）用一份可选 schema 取代写死的 gate 必产清单

**决策**：新增可选 `.trellis/schema.json`（或 `trellis.json` 的 `gates` 块），字段限定为 `artifacts[].{id,path,requires,requiredAt,severity}` 与 `applyRequires`；缺省时行为与今天完全一致。G0–G7 编号不变，只让"某门需要哪些产物、产物依赖谁"可声明。

**依据**：OpenSpec `schemas/spec-driven/schema.yaml` 的 `artifacts[].requires` + `apply.requires`（<https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/schemas/spec-driven/schema.yaml>）；Trellis 的 profile 是四个硬编码对象（`src/core/profiles.mjs:3-30`），G7 的 `OPERATIONS` 已经出现"when the profile requires it"这种按 profile 变化的需求，说明扩展点已在承压。

**验收（负控）**：schema 声明 G2 额外需要 `SECURITY`，缺失时 `gate approve G2` 拒绝并报 `MISSING_ARTIFACT`；无 schema 文件的现有项目 `status` 输出逐字节不变（快照测试）；schema 里 `requires` 成环 → `SCHEMA_CYCLE`。

**置信度：中高**（形态正确；风险是"配置化"变成新的理解成本）。
**推翻条件**：若四个内置 profile 覆盖 ≥90% 真实用法，且新增产物需求一年内 ≤1 次，则收益不足，保持硬编码更符合零依赖定位。

### D4（中）evidence 增加"改动范围"与"全量"两级

**决策**：`evidence add --scope changed --base <ref>` 记录本次验证只覆盖改动路径；G6 要求每个 task 至少一条 `scope: full` 的通过证据（或一次 milestone 级全量）。`status` 显示 `changed-only` 计数，`check` 给 `EVIDENCE_SCOPE_MISMATCH`。

**依据**：Tessl 的默认 diff 作用域 + `--all` 全量审计，及其"a run with no targets has not tested the rule"的自我限定（<https://docs.tessl.io/codifying-and-enforcing/verifiers-overview.md>）；Trellis 当前 evidence 只有 kind/uri/verdict，没有范围概念。

**验收（负控）**：只有 `scope: changed` 证据的 task → G6 拒绝，code `FULL_SCOPE_REQUIRED`；补一条 full → 通过；`--base` 指向不存在的 ref → `EVIDENCE_BASE_UNKNOWN`（unavailable，不得当 pass）。

**置信度：中**（取决于 evidence 是否真的是"命令输出"而非"路径扫描"；若是后者，范围天然存在）。
**推翻条件**：如果 Trellis 的 evidence 实际都是 `npm test` 这类全量命令输出，scope 只是元数据噪音，不做。

### D5（中）prose 检查默认 advisory，`--strict` 才阻断

**决策**：把"占位符/TODO、Purpose 过短、验收项缺可验证动词、verification 命令缺失"做成一组 prose check，默认 `warn`；`trellis check --strict` 或 `gate approve --strict` 时升级为 fail。不在 `task report` 路径上默认阻断。

**依据**：BMAD `spec_lint.py` 的默认 exit 0 + `--fail-on-findings`（同 §2.3）；OpenSpec 默认就是"结构 ERROR / 内容 WARNING"，`--strict` 才把 warning 计入失败（`validator.ts` 的 `createReport`）；Trellis 的 `SPEC.md:435-445` 已有 pass/warn/fail/unavailable 四态，语义可直接复用。反例警示：Trellis 0.9.47 修过 `TASK_SCOPE_PROSE` 与反引号误判（`CHANGELOG.md:10-20`），说明 prose 规则的误报会直接伤害可用性。

**验收（负控）**：一个含 `TBD` 的 ARCHITECTURE.md 在默认 check 下 `warn` 且 gate 可过；`--strict` 下 gate 拒绝；一个正常文档不得出现任何 warning（false-positive 回归用例）。

**置信度：中**（方向对，规则集容易过度）。
**推翻条件**：在 Trellis 自身与 2 个真实项目上跑，误报率 >10% 就砍到只保留"占位符"一条。

### D6（高）明确不引入的五件事

| 不引入 | 理由（证据） |
|---|---|
| YAML workflow 引擎 / run 状态机 | Trellis 的 `next`+gate+task 已是状态机；Spec Kit 需要它是因为 slash command 无状态。引入即双重真相源。 |
| spec-as-source（先写规格再生成代码） | Tessl 已从文档撤下该路线（§2.4）；其余四家没有一家把"生成代码"做成可执行的门。 |
| 角色 persona（PM/Architect/Dev agent） | BMAD 自己的 `not_when` 与 v7.2 "removes early-flow friction" 显示路由成本高；Trellis 的 role 是审批权限，不是人格。 |
| LLM-as-judge 作为阻断门 | Tessl 把它放在 PR check 且允许 `warn`；概率未校准，不适合 `gate approve` 的 fail 语义。 |
| preset/extension/bundle/catalog 包系统 | Spec Kit 的八层机制对零依赖 Node 项目是反向负担；Trellis 的 skill 分发（`trellis skill sync`）已够。 |

---

## 5. 决策汇总

| ID | 决策 | 层级 | 置信度 | 最小可红验收 |
|---|---|---|---|---|
| D1 | `guard write` hook 适配器（默认 observe） | L4 | 高 | 越界载荷 exit 2；observe exit 0 + audit |
| D2 | acceptance → evidence 覆盖检查 | L2 | 高 | 2 条验收 1 条证据 → G5 fail |
| D3 | 可选 gate artifact schema | L2 | 中高 | 加 `SECURITY` 后 G2 拒绝；无 schema 快照不变 |
| D4 | evidence scope（changed/full） | L1/L2 | 中 | 仅 changed → G6 `FULL_SCOPE_REQUIRED` |
| D5 | prose 检查默认 warn，`--strict` 阻断 | L2 | 中 | 默认过、strict 拒、正常文档零警告 |
| D6 | 不引入五件事 | — | 高 | 代码里不出现 workflow DSL |

建议顺序：D1 → D2 → D5 → D3 → D4。D1/D2 各改一个模块，能各自带负控；D3 是结构性改动，放最后。

---

## 6. 证据缺口（会改变结论的地方）

1. **Kiro 的审批门是否在 CLI 也强制**：官方只明确 Quick Spec "no approval gates between phases"，没有一句"未批准则 CLI 拒绝进入 design"。本次未实测 CLI 是否可以不经 review 直接进入实现；若可以，则 §2.2 的 L3 判断只对 IDE 成立。
2. **Spec Kit 的 gate 是否能被 `--input` 伪造**：`workflow resume --input speckit_review_spec_verdict=approve` 是命令行参数，任何能跑 CLI 的 Agent 都能自我批准。若是，L3 只是"顺序硬、审批软"——这正好支持 Trellis 的"approver 角色"设计，但会削弱"Spec Kit 有硬审批"的说法。
3. **BMAD `tickets.py` 的实际拒绝面**：本次只读了 `ticket-tree-rules.md` 与 `spec_lint.py` 头部，没有逐行读 `tickets.py`；若它只做提示不做 exit，则 L2 判断需下调。
4. **Tessl 的 `change verify` 是否可在本地无网络运行**：文档强调 API key 与 workspace，若必须联网，则它只是 L1，不是本地门。
5. **Trellis 真实板子的 acceptance 形态**：D2 的收益完全取决于 acceptance 是否可枚举；需看 2–3 个真实 `.trellis/` 项目（本次未读，避免越界）。

---

## 7. 来源

**Spec Kit**（commit `397432e`）
- README / 能力矩阵：<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/README.md>
- `workflows/speckit/workflow.yml`（gate/on_reject/requires）：<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/workflows/speckit/workflow.yml>
- `docs/workflows/overview.md`、`api.md`、`cli.md`：<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/docs/workflows/overview.md>
- `scripts/bash/setup-tasks.sh`、`check-prerequisites.sh`：<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/scripts/bash/setup-tasks.sh>
- `templates/plan-template.md`（Constitution Check）：<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/templates/plan-template.md>
- `src/specify_cli/workflows/step/shell/__init__.py`（shell 失败）：<https://github.com/github/spec-kit/blob/397432e607a73e7d2d7f2929075ab57b360cdde9/src/specify_cli/workflows/step/shell/__init__.py>

**Kiro**（官方文档）
- Specs：<https://kiro.dev/docs/specs/>
- Feature Specs（两种流程 + 审批门对照）：<https://kiro.dev/docs/specs/feature-specs/>
- Quick Spec（无审批门）：<https://kiro.dev/docs/specs/quick-spec/>
- Hook types（PreToolUse / PermissionRequest / File Save / Pre-Task）：<https://kiro.dev/docs/hooks/types/>
- Workflow patterns（fileCheck / repeat / maxIterations）：<https://kiro.dev/docs/workflows/patterns/>

**BMAD**（commit `5b9138e`，v7.2.1）
- CHANGELOG（v7.2 EARS/spec_lint，friction 修复）：<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/CHANGELOG.md>
- ticket tree 规则（tickets.py / trace / advisory linter）：<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/tools/ticket-tree-rules.md>
- `skills/method/bmad-build/workflow.md` / `SKILL.md`：<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/skills/method/bmad-build/workflow.md>
- `spec_lint.py`：<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/skills/method/bmod-method/scripts/spec_lint.py>
- `render_skill.py`（HALT）：<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/skills/core-tools/bmad/scripts/render_skill.py>
- `action.yml`（CI 校验 bmod）：<https://github.com/bmad-code-org/BMAD-METHOD/blob/5b9138e610fb5f9d16e302b4be3f5f031f440864/action.yml>

**Tessl**（官方文档，CLI 闭源）
- Verifiers overview（warn/error、diff/--all）：<https://docs.tessl.io/codifying-and-enforcing/verifiers-overview.md>
- Verify in CI（PR check 失败语义）：<https://docs.tessl.io/codifying-and-enforcing/verify-agent-changes-in-ci.md>
- Gate by review threshold：<https://docs.tessl.io/codifying-and-enforcing/gate-skill-quality-in-ci.md>
- tiles → plugins 迁移：<https://docs.tessl.io/guides/use/tile-to-plugin-migration.md>
- Core concepts（rules/skills/plugins/loops）：<https://docs.tessl.io/introduction-to-tessl/core-concepts.md>
- 全文文档包（用于"零命中"检索）：<https://docs.tessl.io/llms-full.txt>

**OpenSpec**（commit `e6dd0c8`，v2.3.0）
- 默认 schema（artifact graph / apply.requires）：<https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/schemas/spec-driven/schema.yaml>
- `src/core/validation/validator.ts`、`constants.ts`：<https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/src/core/validation/validator.ts>
- `src/core/archive.ts`（拒绝与逃生舱）：<https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/src/core/archive.ts>
- `src/commands/workflow/instructions.ts`（blocked 状态）：<https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/src/commands/workflow/instructions.ts>
- Agent contract（已知不一致）：<https://github.com/Fission-AI/OpenSpec/blob/e6dd0c847fca55c3569f7c95a814fc7933ea4c0d/docs/agent-contract.md>

**Trellis（本地，只读）**
- `SPEC.md:75-118`（G0–G7 与 stale 规则）、`SPEC.md:435-470`（checks 与 lease）、`AGENTS.md`（intentionally missing）、`src/core/profiles.mjs:3-30`、`src/core/evidence.mjs:189-260`、`src/core/coverage.mjs`、`CHANGELOG.md:8-20`。
