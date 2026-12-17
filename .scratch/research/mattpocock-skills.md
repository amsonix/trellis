# mattpocock/skills 调研记录（面向 Trellis）

- 调研日期：2026-12-17（Asia/Shanghai）
- 对象：<https://github.com/mattpocock/skills>
- 固定提交：`0cf239c83ccd814b53e8d526dd7bef0e9a49aca3`（2026-12-16 08:07:20 UTC，`setup-matt-pocock-skills: remove the symlink line (#1616)`）
- 方法：浅克隆到 `/tmp/mp-skills-8402` 后逐文件阅读 README、AGENTS.md、SCOPE.md、各桶 README、SKILL.md、docs、scripts 与 CI 配置；随后取消浅克隆读取完整历史；用 GitHub REST API 读取仓库元数据（2026-12-17）。Trellis 侧只读了本仓库当前工作区，没有改源码。Trellis 基线：提交 `5bf5335844bf7e44b8d87f80b57d44e36b8a0e2b`（2026-12-17，版本 0.13.0）。
- 证据标记：**[直证]** 为从固定提交的文件、git 历史或 API 直接读到/算出的内容；**[推断]** 为基于这些材料的设计判断。仓库目录与各 skill 的用途可直接对照下面的链接。
- 本记录中的 GitHub 文件链接都固定在上面的提交；仓库仍在活跃变化，结论按该提交与 2026-12-17 的 API 数据成立。

## 0. 关键结论

1. **[直证]** 这是一个按 Agent Skills 约定组织的 skill 集合，不是运行库或框架：39 个 `SKILL.md`，其中 27 个“promoted”（engineering 20 + productivity 7）进入 Claude Code/Codex/Copilot 插件，9 个在 `in-progress/`，3 个在 `misc/`，`deprecated/` 为空；另有 28 个人类文档页（27 个 promoted 页 + 1 个已移除 skill 的归档页）。MIT 许可。
2. **[直证]** 对外交付主要是 `SKILL.md` + 同目录的参考文件/模板脚本。用户可调用（user-invoked）与模型可调用（model-invoked）是唯一的一级分类；前者只能由人键入 `/name`，任何其他 skill 都不能调用它。skill 之间通过“Call the Skill tool with X”显式调用，且只允许调用 model-invoked skill。
3. **[直证]** 仓库里没有 MCP server、`.mcp.json` 或独立的 slash-command 定义；`/name` 是宿主对 skill 的暴露方式。仓库也不提供联网研究工具：`research`、`wayfinder` 都是提示词指令，真正的网页读取、子 agent 调度、git/issue tracker 操作都依赖宿主提供的工具与能力。
4. **[直证]** `research` 的 SKILL.md 只有 12 行：调用方开一个 fresh context 的 background agent；该 agent 以官方文档、源码、规范、一方 API 等一手来源为准，追踪每个断言到拥有它的来源，产出一个带引用的 Markdown，位置沿用仓库已有的笔记惯例。它没有规定搜索/抓取工具、引用格式、停止条件、来源白名单或复核步骤。
5. **[直证]** 仓库自己的文档承认了这些限制：没有 stopping criterion，来源是否高信任由模型自行判断，没有 verification pass，研究文件不会被后续会话自动复用；还记录了一个“研究 agent 递归再开研究 agent”的问题（issue #530）。该 issue 已被关闭为 `not_planned`，仓库理由是“嵌套限制应由 harness 负责”，不是 skill 的职责；但对应文档页仍称其为 open bug，说明文档存在陈旧点。
6. **[直证]** `wayfinder` 是“计划，不执行”的多会话规划流程：在 issue tracker 上建一个 `wayfinder:map` 父 issue，子 issue 是“decision ticket”，用原生 blocking 关系组成 frontier；四种票型为 research（AFK）、prototype（HITL）、grilling（HITL）、grilling（HITL）、task（HITL 或 AFK）。每会话默认只解决一个 ticket，research ticket 是例外；chart 阶段会把 research ticket 并行派给后台子 agent，结果放在一次性 `research/<name>` 分支，不建 PR。它明确依赖 tracker 配置、子 agent 和人工参与。
7. **[直证]** `grilling` 是真正的问题拆解引擎：把问题画成 design tree，每轮只问当前 frontier（前置决定已定的问题），一次给出整轮编号问题和推荐答案，等用户回答后再算下一轮；“事实由 agent 去查，决定由用户来做”；frontier 为空才结束。`domain-modeling` 是主动维护 `GLOSSARY.md` 与 ADR 的纪律：挑战术语、用边界场景施压、和代码交叉核对、满足三个条件才写 ADR。论文式的“一手来源 + 文档化”在 `research`，系统性的问题树与停止条件在 `grilling`，跨会话的决策推进在 `wayfinder`。
8. **[直证/推断]** 仓库的“专业方法”主要靠人维护的写作纪律和 co-authored 文档，CI 只做 YAML frontmatter 解析检查，没有 skill 行为测试或评测；`.agents/`、`SCOPE.md`、`.out-of-scope/` 的质量治理很值得借鉴，但不能把提示词当成协议保证。
9. **[推断]** Trellis 的 G1 研究指南已经覆盖了 Matt 仓库里最值得借鉴的大部分“质量规则”：决策驱动、Question map、一手来源、S# 登记、counter-evidence、停止条件、审批清单。真正的缺口是“执行层”：谁去联网、怎么拆分、哪些由人决定、什么时候停、如何自动落到 `.trellis/docs/RESEARCH.md`。建议把这部分写进 Trellis 既有 skill 的 G1 指南/参考，而不是复制一套 39-skill 生态或引入 issue tracker 地图。
10. **[推断]** 分层边界必须说清楚：skill 指令层让宿主 agent 使用其 web/search/fetch 与子 agent 能力；Trellis CLI/MCP 只能做确定性的读取、脚手架、结构校验、记录与审批；Trellis 核心没有 LLM、没有执行引擎、没有联网研究代码。MCP/CLI 工具本身不能“自主联网调研”；所谓“自动写入”是由宿主 agent 执行 skill 指令后用文件工具写 `.trellis/docs/RESEARCH.md`，再由人/architect 审批 G1。

## 1. 仓库包含什么

### 1.1 顶层结构

| 位置 | 内容与作用 |
|---|---|
| `skills/engineering/` | 20 个日常工程 skill，promoted |
| `skills/productivity/` | 7 个通用工作流 skill，promoted |
| `skills/in-progress/` | 9 个公开的 beta skill，不进插件、无文档页 |
| `skills/misc/` | 3 个保留但少用、不维护的 skill，不进插件 |
| `skills/deprecated/` | 空；README 说明退役 skill 删除，changeset 说明替代品 |
| `docs/engineering/`、`docs/productivity/` | 面向人的文档页，规范见 `.agents/writing-docs.md`；当前 28 个文件 |
| `.agents/` | 维护者说明：`invocation.md`、`writing-docs.md`、`install-block.md`、两个 ADR |
| `.claude-plugin/` | Claude Code 插件清单 `plugin.json` 与仓库自己的 `marketplace.json` |
| `scripts/` | 维护者脚本：frontmatter 检查、skill 列举/链接、插件版本同步 |
| `.out-of-scope/` | 已明确拒绝的请求及理由（递归防护、问题数量上限、原生提问 UI、更多 tracker 后端等） |
| `.github/` | issue 模板、`check.yml`（只跑 frontmatter 检查）、`release.yml`（changesets 发版）、triage label 工作流 |
| 根目录文档 | `README.md`（安装与总索引）、`AGENTS.md`（维护规则）、`SCOPE.md`（贡献门槛）、`GLOSSARY.md`（本仓库自身术语）、`CHANGELOG.md`、`CONTRIBUTING.md`、`package.json`、`LICENSE` |

- 维护规则见 [AGENTS.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/AGENTS.md)：promoted 桶中的每个 skill 必须在顶层 README 出现、进入 `plugin.json`，并有一个人文档页；非 promoted 桶三者都不能有。`ask-matt` 是所有 user-invoked skill 的路由索引。
- 当前 `docs/` 文件数 28：`engineering` 21 个、`productivity` 7 个。多出的一个 engineering 页是已移除的 `resolving-merge-conflicts` 的归档页（v1.3.0 移除，见 [CHANGELOG.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/CHANGELOG.md) 1.3.0）。
- `deprecated/` 的 README 说明该桶当前为空。维护者脚本与夹具见 [scripts/check-frontmatter.mjs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/scripts/check-frontmatter.mjs)、[scripts/link-skills.sh](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/scripts/link-skills.sh)、[scripts/list-skills.sh](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/scripts/list-skills.sh)、[scripts/sync-plugin-version.mjs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/scripts/sync-plugin-version.mjs)。

### 1.2 全部 skill 列表与用途

以下用途直接取自顶层 README 与各桶 README；调用方式取自各 `SKILL.md` 的 frontmatter。共 39 个。

**Engineering（20，均在插件中）**

| Skill | 调用 | 用途 |
|---|---|---|
| [ask-matt](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/ask-matt/SKILL.md) | 用户 | 按处境路由到适合的 user-invoked skill 或流程 |
| [grill-with-docs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/grill-with-docs/SKILL.md) | 用户 | 版÷ 用 grilling 拷问设计，同时 inline 产出 `GLOSSARY.md` 与 ADR |
| [triage](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/triage/SKILL.md) | 用户 | 用 triage 角色状态机推进 issue |
| [improve-codebase-architecture](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/improve-codebase-architecture/SKILL.md) | 用户 | 扫描“可加深模块”的机会，输出 HTML 报告，再 grilling 选一个 |
| [setup-matt-pocock-skills](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/setup-matt-pocock-skills/SKILL.md) | 用户 | 每仓库配置一次 issue tracker、triage labels、domain docs 布局 |
| [to-spec](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/to-spec/SKILL.md) | 用户 | 把当前对话综合成 spec 并发布到 tracker，不重新访谈 |
| [to-tickets](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/to-tickets/SKILL.md) | 用户 | 把计划/spec/对话拆成带 blocking 关系的 tracer-bullet tickets |
| [implement](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/implement/SKILL.md) | 用户 | 按 spec/tickets 实现，沿约定 seam 调 tdd，提交前 code-review |
| [implement-spec](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/implement-spec/SKILL.md) | 用户 | 在一个 integration branch 上实现整个 spec，沿 ready frontier 并发实现者子 agent |
| [wayfinder](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/wayfinder/SKILL.md) | 用户 | 把超出单会话的大块工作规划成 tracker 上的 decision ticket 地图，逐个解决到路清 |
| [retro](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/retro/SKILL.md) | 用户 | 复盘会话，按严重度提出改 agent 环境、检查、规范、steering 文件的建议 |
| [prototype](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/prototype/SKILL.md) | 模型 | 做一次性原型回答设计问题：单 HTML 状态/逻辑 demo，或多版本可切换 UI |
| [diagnosing-bugs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/diagnosing-bugs/SKILL.md) | 模型 | 先建会变红的反馈环，再最小化、假设、观测、修复、回归测试的排错循环 |
| [research](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/research/SKILL.md) | 模型 | 让后台 agent 对高信任一手来源调研，把带引用的结果写成一个仓库内 Markdown |
| [tdd](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/tdd/SKILL.md) | 模型 | red-green-refactor，一次一个垂直切片 |
| [domain-modeling](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a9aca3/skills/engineering/domain-modeling/SKILL.md) | 模型 | 主动挑战术语、压测边界场景、更新 `GLOSSARY.md` 和 ADR |
| [codebase-design](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/codebase-design/SKILL.md) | 模型 | 深模块设计的共享纪律和词汇：小接口后藏行为、clean seam、通过接口测试 |
| [code-review](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/code-review/SKILL.md) | 模型 | 从固定基点看 diff，Spec 与 Standards 两轴并行子 agent 审查 |
| [pr](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/pr/SKILL.md) | 模型 | PR 正文的写法：最小可视化摘要、前后证据、merge-danger 判断 |
| [wizard](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/wizard/SKILL.md) | 模型 | 生成交互式 bash wizard，带人做只有人能做的步骤（凭据、第三方后台、一次性迁移） |

**Productivity（7，均在插件中）**

| Skill | 调用 | 用途 |
|---|---|---|
| [grill-me](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/grill-me/SKILL.md) | 用户 | 就被访者当面拷问计划/设计，直到设计树每支解决 |
| [handoff](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/handoff/SKILL.md) | 用户 | 把当前对话压缩成给下一个 agent 的 handoff 文档 |
| [teach](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/teach/SKILL.md) | 用户 | 多会话教学，用当前目录作有状态工作区 |
| [to-questionnaire](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/to-questionnaire/SKILL.md) | 用户 | 把只有别人能回答的决定转成 Markdown 问卷，访谈只问“发给谁、要拿回什么” |
| [wait-what](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e9a49aca3/skills/productivity/wait-what/SKILL.md) | 用户 | 消息没讲清楚时，用缺失上下文和 `GLOSSARY.md` 词汇重讲一遍 |
| [grilling](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/grilling/SKILL.md) | 模型 | 计划/决定/想法的持续访谈原语；被 grill-me、grill-with-docs、triage、wayfinder 等调用 |
| [writing-for-agents](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/writing-for-agents/SKILL.md) | 模型 | 写给 agent 看的文档：skills、AGENTS.md/CLAUDE.md、任何被指针引到的文档 |

**In-progress（9，不进插件、无 docs 页）**

| Skill | 调用 | 用途 |
|---|---|---|
| [loop-me](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/loop-me/SKILL.md) | 用户 | 多会话用访谈把自己逼成可执行的 workflow spec |
| [writing-beats](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/writing-beats/SKILL.md) | 用户 | 按 beat 推进文章，选一个起点、只写当前 beat、再转向下一个 |
| [writing-fragments](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/writing-fragments/SKILL.md) | 用户 | 访谈中挖出零散素材，追加到一个素材文档 |
| [writing-shape](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/writing-shape/SKILL.md) | 用户 | 把素材 Markdown 逐段塑造成文章，每步论证格式选择 |
| [claude-handoff](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/claude-handoff/SKILL.md) | 用户 | 用 `claude --bg` 把对话交给 fresh background agent（宿主专用） |
| [setup-ts-deep-modules](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/setup-ts-deep-modules/SKILL.md) | 用户 | 用 dependency-cruiser 让 TypeScript 包成为深模块 |
| [software-factory](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/software-factory/SKILL.md) | 用户 | 设计 software factory 的共享语言：任务与服务 |
| [ea](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/ea/SKILL.md) | 用户 | 执行助理：委托子 agent、把学到的东西记到 wiki |
| [perfect-docs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/perfect-docs/SKILL.md) | 模型 | 库文档站的目标形态：quick start、Learn/Guides/Reference、导出覆盖、交叉链接 |

**Misc（3，不进插件、不维护）**

| Skill | 调用 | 用途 |
|---|---|---|
| [git-guardrails-claude-code](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/misc/git-guardrails-claude-code/SKILL.md) | 模型 | 配 Claude Code hooks 拦截危险 git 命令 |
| [migrate-to-shoehorn](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/misc/migrate-to-shoehorn/SKILL.md) | 模型 | 把测试里的 `as` 类型断言迁到 `@total-typescript/shoehorn` |
| [scaffold-exercises](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/misc/scaffold-exercises/SKILL.md) | 模型 | 生成练习目录结构（section、problem、solution、explainer） |

来源：[README.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/README.md)、[skills/engineering/README.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/README.md)、[skills/productivity/README.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/README.md)、[skills/in-progress/README.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/in-progress/README.md)、[skills/misc/README.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/misc/README.md)。我按 frontmatter 实际值核对调用方式；39 个 skill 中 24 个有 `disable-model-invocation: true`（user-invoked），其余 15 个 model-invoked。27 个 promoted skill 的 README 分类是 16 user-invoked + 11 model-invoked。

## 2. skill 的组织、打包、发现与调用

### 2.1 `SKILL.md` 与 frontmatter

实际字段（全仓库统计）：`name`、`description` 每个 skill 都有；24 个 `disable-model-invocation: true`；4 个 `argument-hint`（teach、handoff、loop-me、claude-handoff）；`pr` 还有一个 `metadata.credits`。没有逐 skill 的 version 字段；版本在仓库/插件级别。

- `name`、`description` 是硬要求；[scripts/check-frontmatter.mjs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/scripts/check-frontmatter.mjs) 用 `yaml` 解析 frontmatter，因为 `skills` 安装器会跳过解析失败的 skill；CI 的 [check.yml](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.github/workflows/check.yml) 只跑这个检查。
- 每个 skill（含 in-progress/misc）除了一个例外外还带 `agents/openai.yaml`（39 个 skill 中 38 个有；`in-progress/software-factory` 缺），其中 `interface.display_name`、`interface.short_description` 给 Codex 的 skill picker，`policy.allow_implicit_invocation: false` 与 Claude Code 的 `disable-model-invocation: true` 配对。这个“双 harness 元数据”约定见 [.agents/invocation.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.agents/invocation.md) 与 [CHANGELOG 1.2.0](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/CHANGELOG.md)。`software-factory` 的缺失与“每个 skill 都有”的规则不一致，是一个可观察的漂移点。
- 分类/调用规则：user-invoked skill 只能由人输入 `/name` 触发，其他 skill 也不得通过 Skill tool 调它；model-invoked skill 可由人或模型触发，其他 skill 用“Call the Skill tool with `name`”调用。`grill-me` 调用 `grilling`；`grill-with-docs` 调用 `grilling` + `domain-modeling`；`wayfinder` 的 grilling ticket 调用这两个；research ticket 调用 `research`。这些是显式指令，避免模型把裸 `/skill` 当作普通文本或者漏触发。

### 2.2 打包、安装与更新

- 仓库以 **Agent Skills** 约定发布 skill 目录（每个目录有 `SKILL.md`，可带参考文件与脚本），不要求宿主是 Claude Code。README 给出 Claude Code、Codex、GitHub Copilot CLI/VS Code、Gemini CLI、以及 `skills.sh`（Cursor、OpenCode、Devin、Windsurf、Amp、Pi 等）的安装路径。
- 两条互斥路线：**托管插件**（只读、随版本更新） vs **skills.sh**（把可编辑文件拷进项目，用户自己更新）。README 明确说“每个 agent 只选一种，否则会有两份”。
  - Claude Code：`claude plugin install mattpocock-skills@claude-plugins-official`；已经进入官方 marketplace，默认自更新。仓库自己的 [.claude-plugin/plugin.json](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.claude-plugin/plugin.json) 只列 27 个 promoted skill 的目录，C1 层 own [marketplace.json](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.claude-plugin/marketplace.json) 让仓库自己也成为 marketplace。
  - Codex、Copilot CLI/VS Code：从仓库 marketplace 安装；Codex 启动时更新，Copilot 需要一次 opt-in。
  - Gemini CLI：按 `--path` 安装 bucket 路径（manual update）。
  - 其他：`npx skills@latest add mattpocock/skills ...`；它复制文件，`skills@latest update` 不会补上后来新增的 skill，README 要求重新 `add`。
- 版本：`.claude-plugin/plugin.json`、`marketplace.json` 与 `package.json` 的版本由 [scripts/sync-plugin-version.mjs](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/scripts/sync-plugin-version.mjs) 同步。release workflow 用 changesets 生成版本 PR。
- 仓库里**没有**面向用户的安装脚本。`setup-matt-pocock-skills` 是 skill，不是确定性 installer，它自己说 "This is a prompt-driven skill, not a deterministic script"；安装完 skill 后每个仓库跑一次，配置 issue tracker、triage labels、domain docs 布局。它通常写 `docs/agents/issue-tracker.md`、`docs/agents/domain.md`、`docs/agents/triage-labels.md`，并在 `AGENTS.md` 或 `CLAUDE.md` 中维护 `## Agent skills` 指针。`scripts/link-skills.sh` 只给维护者把本仓库 skill 链接到 `~/.claude/skills`、`~/.agents/skills`；脚本注释明确不是受支持的安装器。
- 维护者文档与人工文档：promoted skill 的说明放在 `docs/...`，是发布在 aihero.dev 的面向人页面，**不是** `SKILL.md` 的副本，也不自动被 agent 读取。`.agents/writing-docs.md` 要求无 H1、固定问题区、只写“为什么/什么时候用/工作信号”，且不写安装命令；问题来自真实 wiki/issues/CHANGELOG。这体现了“agent 指令文件保持短，人类说明另放”的分层。

### 2.3 参考文件、脚本与调用方式

- 参考文件与 `SKILL.md` 同目录，路径相对引用即可随 skill 一起安装。例子：`domain-modeling/ADR-FORMAT.md` 与 `GLOSSARY-FORMAT.md`，`setup-matt-pocock-skills/` 的 tracker/domain 配置模板，`tdd/tests.md`、`mocking.md`，`prototype/UI.md`、`LOGIC.md`，`teach/` 的格式文件。
- 可执行脚本很少，且与 `SKILL.md` 同级打包，不是安装脚本：`wizard/template.sh`、`diagnosing-bugs/scripts/hitl-loop.template.sh`；in-progress 有 `setup-ts-deep-modules/dependency-cruiser.config.cjs`、`software-factory` 的分析文档；misc 有 `git-guardrails-claude-code/scripts/block-dangerous-git.sh`。`research`、`wayfinder`、`grilling`、`domain-modeling` 都没有自带可执行脚本或联网代码。
- 调用方式是宿主原生的：Claude Code 用 `/name`；Codex 也用 skill 触发并可自动发现；model-invoked 的 `description` 写足触发短语，user-invoked 的 `description` 写成面向人的一行摘要。`ask-matt` 是一张用户显式调用的路由表，不是自动发现的依赖图。
- 没有独立的 slash command 文件、command manifest 或 MCP。仓库内容中出现的 MCP 只是描述性/建议性文本（如 `retro` 建议排障工具经济性；`software-factory` 讨论 ticket tracker 形态），不是本仓库提供的 MCP server 或工具。搜索文件名未发现 `*mcp*`、`.mcp.json` 或 commands 目录；仓库没有 server 入口。
- 宿主依赖：至少需要“读 skills、执行文件读写与 shell、可调用 skill”的运行时；research/wayfinder/code-review/implement 等还需要**子 agent** 能力；wayfinder 还需要 issue tracker CLI（GitHub 的 `gh`、GitLab 的 `glab`）或本地 Markdown 约定、git 分支/remote（research branch）。`wayfinder` 的底层 tracker 操作在 setup 写出的 `docs/agents/issue-tracker.md` 中定义，不在 skill 里硬编码；没有这些能力时，它只能退到本地 Markdown 或部分失效。
- 仓库 README 未列 DSH 为正式安装目标；它押注的是 Agent Skills 标准。观察：本机 DSH 的 `~/.agents/skills/` 下已有 `research`、`grilling`、`domain-modeling`（mtime 2026-12-10），内容与上述固定提交一致，说明这种 `SKILL.md` 目录可被当前 DSH 会话加载；这是环境观察，不是仓库的官方支持声明。

## 3. `research` 工作流

### 3.1 输入、执行与产出

原文（[skills/engineering/research/SKILL.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/research/SKILL.md)）：

1. 调用方 spin up 一个 **background agent**，让调用方继续工作；该 agent 以 **fresh context window** 启动。
2. 该 agent 的 job 是：
   - 对 **primary sources**（official docs、source code、specs、first-party APIs）调研，不采信二手转述；每个断言追回拥有它的来源。
   - 把发现写进**一个 Markdown 文件**，每个断言标出来源。
   - 放在仓库已有此类笔记的地方；没有惯例就放在合理位置并告诉用户位置。
3. 结论：`research` 是一个把“阅读工作”委派给后台上下文的最小启动器，交付物是文件，不是聊天回答。仓库自己的文档进一步说：“它不在对话里回答你。输出是文件”；“一跑一个文件”；“repo 决定文件放哪，skill 只跟随已有惯例”；“没有标准家”。

### 3.2 联网与工具

- `research` 的词面只规定“来源类型”（official docs、source code、specs、first-party APIs），**没有**规定 WebSearch/WebFetch/curl 等具体工具，也没有在 skill 里实现任何网络访问。该提交全仓库 grep 没有 `WebSearch`/`WebFetch` 指令；能读官方文档/一方 API 隐含“宿主 agent 有相应读取工具”，但是否联网、能否打开网页取决于宿主提供的工具与权限。这在 DSH 上由 `web_search`/`web_fetch` 等宿主工具满足；对没有网络工具的宿主，skill 本身没有 fallback。
- 它也不强制访问网页：源码、本地 specs、本地文档都属于一手来源。所谓“联网”是来源的一个子集，不是 skill 自己的运行时能力。
- 文档页建议窄问题（一个 API、一个行为、一个版本断言），并说“有没有 web 深研模式”不是关键区别，文件与一手来源规则才是；同时承认“deep research 有时候太深，告诉 agent research 又常漏掉关键细节”，所以范围要由用户给。这是实践者观察，不是硬规则。

### 3.3 在更大的流程里怎么用

- `research` 是 model-invoked、standalone；文档定位是“随时可用的独立 skill”，不是构建链的一步。它的文件被人工带进 `/grilling`、`/grill-with-docs`、`/to-spec` 等下一步；没有 skill 自动读取旧 research 文件。[docs/engineering/research.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/docs/engineering/research.md) 明确说“没有东西会自动载入过去的 research 文件”，价值在于“你把它手动喂给下一步”。
- 唯一直接调用它的是 `wayfinder` 的 research ticket：chart 阶段对每个 research ticket 并行派子 agent，子 agent 以 fresh context 调用 `research`，把结果放在一次性 `research/<name>` 分支，ticket 留下 context pointer；不建 PR、不合并。
- 它没有“自动记忆/自动复用”；这与 Trellis 把 `RESEARCH.md` 放进 gate 与 read set 的模型不同。

### 3.4 质量机制与已知限制

- **有**：一手来源类型、每个断言带来源、一份合并文件、仓库惯例落盘；调用方可以继续干别的；fresh context 减少上下文污染。
- **没有（按文档与源码直读）**：没有规定引用格式；没有停止条件；没有来源白名单、域名门槛或 verification pass；没有显式反证/反例步骤；没有验证者角色；没有限制递归产生子 agent；没有标注来源的访问时间/版本；没有自动复用。
- 仓库文档的原文判断：
  - “The skill has no stopping criterion.” 这也导致两类抱怨：过深、或铺得广却漏关键细节；需要人来给窄问题。
  - “The model decides” 什么算高信任一手来源；源码 `SKILL.md` 只列出类别，没有 allowlist、域名门、verification pass；“你唯一的保护是每个断言上的引用；跟着两三条链接走。如果它们落在对东西的摘要而不是东西本身，这次运行失败。”
  - “No … verification pass”；“Does a later session reuse what an earlier run found? No.”
  - 关于研究文件是否进 git：文档说社区观点大致是只保留 ADR，research 文件到期归档或删除，否则会变成“cruft（杂物）”，且“research 文件记录的是写它当天的真实，过期比没有更糟”。这是该仓库文档的观点，不是规范；Trellis 将 RESEARCH 作为 gate artifact 的做法不同，应保留“标注访问日期/事实时效”这一点而不是照搬“不要提交研究”。
  - 递归生 agent：文档称“open bug, issue #530”；但 2026-12-17 查 GitHub API，该 issue 创建于 2026-07-13，2026-10-06 被关闭为 `not_planned`，评论说防止子 agent 递归应由 harness 负责。固定提交下的文档页仍写“open bug”，这是一个文档滞后；`.out-of-scope/subagent-recursion.md` 也明确不对 skill 增加防护。行为的根因（调用方与被调用方都照着同一句“spin up a background agent”做）在 skill 文本里没有结构性解决。

## 4. `wayfinder` 工作流

来源：[skills/engineering/wayfinder/SKILL.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/wayfinder/SKILL.md)、[docs/engineering/wayfinder.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/docs/engineering/wayfinder.md)。

### 4.1 定位与前提

- 适用于“大到单会话装不下、且到目的地的路还不清楚”的工作；它是规划，不执行。**目的地**可以是 spec、一个要先锁定的决定、或一次就地变更；目的地在第一张票之前先定，因为它划定范围。
- 需要仓库已经配置 issue tracker（由 `/setup-matt-pocock-skills` 写出的 docs 提供 map/ticket/blocking/frontier 的操作说明）；没有 tracker 时默认本地 Markdown。仓库的 ADR 0001 明确把 issue tracker 这种依赖划为 hard dependency（`to-spec`/`to-tickets`/`triage` 等），wayfinder 至少需要追踪面。
- 每个 map、每个 ticket 都是一个 issue，用**名字**（标题）指代，不用裸 issue 号。map 是**索引，不是仓库**：决定只存在其 ticket 中，map 只放一行 gist + 链接；会话低分辨率读 map，按需打开 ticket。

### 4.2 数据模型

- Map：单个 issue，label `wayfinder:map`；正文固定五段：`Destination`、`Notes`、`Decisions so far`、`Not yet specified`（fog of war）、`Out of scope`。
- 子 ticket：map 的子 issue；每张贴一个 `wayfinder:<type>` label（`research`、`prototype`、`grilling`、`task`）；body 只写 `## Question` 给的问题；答案在解决时写 resolution comment，不在 body。资产从 issue 链接而非粘贴。
- 认领：把 issue assign 给自己（先 assign、后工作）；未认领 = 未 assign。并发会话看到 assignee 会跳过。
- Blocking：用 tracker 原生 issue dependency；原生 UI 上形成可视的 frontier；无原生 blocking 的 tracker 退化为 body 里的 `Blocked by:`。ticket 在所有 blocker 关闭时 unblocked。
- Frontier：开放、无阻塞、未被认领的子 issue；默认取最早的一张。
- HITL vs AFK：HITL ticket 必须由能说话的人参与，agent 不能替人回答自己的问题；grilling agent 若自问自答就违反了这一条。

### 4.3 两种运行模式

**Chart the map（用户给一个 loose idea）**

1. 先定 Destination：调用 `grilling` + `domain-modeling`，把目的地钉下来。
2. 广度优先地再 grill 一遍，找出当前能提出的决策；如果根本没有 fog（一步就能走到），就不要建 map，停下问用户怎么继续。
3. 创建 `wayfinder:map` issue，填 Destination、Notes、空的 Decisions so far、把还模糊的写进 `Not yet specified`。
4. 把当前能说清楚的 ticket 先建成子 issue；**第二遍**才连 blocking 边，因为建 issue 才拿到 id；交叉引用必须用真实 id，占位 `#<n>` 会自动链到无关 issue。连边后自然分成 frontier 与被阻塞的票；不能具体化的留在 fog。
5. 对刚建的每个 research ticket，派 fresh context 子 agent，调用 `research`，在一次性 `research/<name>` 分支上写发现，ticket 留 context pointer；**push 但不建 PR，也永不合并**。
6. 停：charting 是一轮会话的工作，不在这里解决 ticket。

**Work through the map（用户给 map URL 或编号，可选给 ticket）**

1. 低分辨率加载 map，不加载全部 ticket。
2. 选票：用户指定优先；否则第一条 frontier；**先 assign 认领**。
3. 按 `wayfinder:<type>` label 解决。类型不是由 body 猜的：`research`（AFK，由子 agent 调用 research）、`prototype`（HITL，调用 prototype 并链接产出）、`grilling`（HITL，调用 grilling + domain-modeling）、`task`（做一件必须做才能决定的事，agent 能做的自己做，否则给人精确 checklist）。
4. 解决：发 resolution comment，关闭 issue，往 map 的 `Decisions so far` 加一条 context pointer。
5. 新浮出的问题追加 ticket（先建后连边）；能具体化的 fog 毕业成 ticket；如果答案表明某票超出目的地，移到 `Out of scope`；决定改变时更新/删除受影响票。
6. 并发：用户可能并行跑 unblocked ticket，所以要考虑其他会话在改 tracker。
7. 规则：“never resolve more than one ticket per session, with the exception of research tickets.”（无论在 chart 还是 work through。）图表清空、没有剩余决策时，路就清了；它交付给下一步 spec，不交付 PR。

### 4.4 质量与已记录的问题

- 有效的一面：Destination 先定、fog 与 ticket 的判别标准是“现在能不能精确陈述问题，而不是现在能不能回答”、Out of scope 与 fog 分离、原生 blocking 让 frontier 可在 UI 看见、认领语义、HITL/AFK 类型、research 是唯一 AFK 并行例外、每会话只解决一票。它把“决定”与“实现”严格分开：`task` 票只有在解除一个决定时才配留在 map 上，否则不该变成实现切片。
- 文档记录的失败模式（下列都是仓库自己披露的实践问题）：
  - Agent 把“本 map 可以执行”写进它自己写的 `Notes`，后续会话把这条当豁免并写生产代码；skill 没有“我本来要的是默认不执行”的硬停止。
  - 一次 chart 27 张票，做到第 13 张时前面的假设已被推翻，形成瀑布式返工；建议把 map 限定在一个有界 epic，并积极用 prototype 验证，不要“planmaxxing”。
  - 并行做多张 grilling 票时，会话彼此看不到上下文，可能重复问/互相矛盾；建议一次一张，或先人工审依赖图。
  - prototype 票被 agent 自己选定了 UI 变化并关了票，但选择本应属于用户。
  - 没有原生 blocking 的 tracker 上靠文本推依赖，必须人工纠正；本地 Markdown 把工件留在仓库里“容易持久化得不是时候”；开源维护者的公开 tracker 容易被 agent 生成的规划票淹没。
  - 与 grill-with-docs 的边界靠“会话数”：单会话能装下用 grill-with-docs，多会话才用 wayfinder；文档多次称这是最常见的问题。
  - 与 to-spec/to-tickets 的边界：清完的 map 是“链接的决定”，不是构建计划；要先 to-spec 汇总，再 to-tickets 拆，然后再 implement；直接接 implement 会丢失链接细节（或在 effort 很小的时候才可跳过）。
- 它**没有** code-review 或独立验证门；所谓校验主要靠 HITL 决策票与人工看 tracker。研究票的结果完全交给 `research` 的质量。

## 5. `grilling` 与 `domain-modeling`

### 5.1 `grilling`（可复用访谈原语）

文献：[skills/productivity/grilling/SKILL.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/grilling/SKILL.md)。调用入口：`grill-me`（用户调用，直接调 grilling）、`grill-with-docs`（用户调用，调 grilling + domain-modeling）、`wayfinder` 的 grilling ticket、`triage` 等。

- 把问题画成 **design tree**；节点是决定，每个决定下面挂依赖它的决定。
- 一轮只问当前的 **frontier**：前置决定已经落定、现在不需要猜未知答案就能问的那些问题。一次把整轮 frontier 编号列出，每题给推荐答案；等用户回答后才算下一轮。答案重画树，新 frontier 再问。依赖另一个本轮未答问题的，属于下一轮。
- 要求问题的措辞让用户回“yes”就等于接受推荐答案。
- **事实是 agent 的工作，不是用户的工作**：需要查事实时派 fresh context 子 agent 去查；用户只做决定。不要问用户你能自己查到的东西。
- 结束条件：frontier 为空（设计树每支都走过、事实都查过、没有默默假设的空白）。得到用户确认“已达成共识”之前不要行动。
- 无问题数量上限（`.out-of-scope/question-limits.md` 拒绝加 cap，理由是会话长度应由自然语言控制，硬上限会混淆“规格不足”和“低质量问题”）。不使用宿主原生提问 UI（`.out-of-scope/native-question-tool.md`：要 harness 中立；选择题 UI 会把开放访谈变成预烘焙选项，方向相反）。这两点都是明确的仓库设计选择。
- 反证/边界思考更多落在 `domain-modeling`：用具体场景逼问边界；和代码交叉核对，发现矛盾就摆出来。`grilling` 本身靠 design tree 的完整性而非“红队”话术。

### 5.2 `domain-modeling`（主动维护领域模型）

文献：[skills/engineering/domain-modeling/SKILL.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/domain-modeling/SKILL.md)、[ADR-FORMAT.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/domain-modeling/ADR-FORMAT.md)、[GLOSSARY-FORMAT.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/domain-modeling/GLOSSARY-FORMAT.md)。

- **主动**纪律：只读 GLOSSARY 查词不算这个 skill；它用于改变模型时。
- 文件结构：单 bounded context 用根 `GLOSSARY.md` + `docs/adr/`；多 context 用根 `GLOSSARY-MAP.md` 指向各 context 的 `GLOSSARY.md` 与各自 ADR。懒创建：第一次有词/决定时才建文件/目录。
- 会话中：
  - 用户用词与现有 glossary 冲突就立即挑战；
  - 模糊/过载的术语提出精确 canonical term；
  - 用具体场景（尤其边界）逼问概念边界；
  - 与代码交叉核对，发现代码与说法矛盾就指出；
  - 决定一确定就**就地**更新 `GLOSSARY.md`，不攒批；glossary 只放领域术语，不放实现细节、不当 spec/草稿。
- ADR 只在这三条全部为真时提议：难逆、没有上下文会令人惊讶、是真实取舍的结果。格式可以是单段，编号按已有最大值递增；决策变更时写新 ADR，把旧方案放进 Considered Options，删旧 ADR（git 留历史）。
- 它给了术语句式和“避免叫什么”；GLOSSARY-FORMAT 还要求用粗体链接其他术语。这里的专业方法是“共享语言 + 决策记录”，不涉及联网。

## 6. 质量与专业方法评估

| 维度 | research | wayfinder | grilling / domain-modeling |
|---|---|---|---|
| 来源/引用 | 要求一手来源、每断言带引用；无 allowlist、无 verification pass、无格式规范；来源可信度由模型判断 | 决策/事实来自 research 或人；地图自身不保存研究细节 | 不要求外部引用；domain-modeling 要求与代码交叉核对 |
| 问题拆解 | 不拆；文档建议把 scope 设窄 | Destination → chart 广度 grill → fog/frontier/ticket；结构化最强 | design tree + frontier/round；粒度清楚 |
| 反证/冲突 | 无显式步骤（文档没提） | 依赖 HITL 与 prototype；没有独立反证流程 | domain-modeling 明确用边界场景和代码矛盾施压；grilling 靠未堵分支 |
| 停止 | 无 stopping criterion；靠用户给范围 | charting 一轮；每会话一票；frontier 空/路清即结束 | frontier 空；得到用户确认才行动 |
| 复核 | 无 verification pass；人可跟引用 | 无独立复核；靠 HITL 与合作；保护/决策由用户做 | 用户逐轮回答；domain-modeling 和代码核对，但没有独立 reviewer |
| 产出 | 单个 Markdown，位置由仓库惯例决定；不自动复用 | tracker 上 map + child tickets；research 分支不合并；清完交 to-spec | 会话内共识；domain-modeling 改 GLOSSARY/ADR 文件 |
| 已知风险 | 递归嵌套 agent、无停止条件、来源不经门槛、文件过期 | 自写 Notes 绕过计划约束、瀑布返工、并行 grilling 冲突、prototype 自选、tracker 语义差异 | 无数量上限导致冗长；问题质量依赖模型；ADR 门槛靠自述 |

仓库层面的质量实践（不只针对这些 skill）：

- [SCOPE.md](https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/SCOPE.md) 要求每个 issue/提案有**实际观察到的失败**（跑过什么、skill 做了什么、预期什么），纯粹的“如果能更好”不收；还要符合仓库哲学。这把反馈变成可复现证据。
- `.out-of-scope/` 为已经拒绝的请求留下推理（递归防护、问题上限、原生提问 UI、更多 tracker 后端、harness 名字冲突、新 skill 提案等）。这避免了维护者反复被同一要求拉扯，也让额外功能有明确边界。
- 人类文档页用真实问题（issues、changelog 等）构造 `Common questions`，不复制 SKILL.md；只写一个 skill 的“定义性约束”和可检测的“It's working if”。对 agent 指令文件保持短小。这一点与 Trellis 将“指南”作为 agent 读的参考、文档保持面向人相似，值得继续坚持。
- **缺口**：CI 只有 frontmatter 解析检查；没有 skill 行为测试、评测或引用校验。没有自动机制验证本 skill 是否按文中承诺做研究。`research` 中“高信任来源”“每断言引用”只是指令，不是可失败规则。文档还会滞后（如 #530 已关闭但文档仍说 open；一个 in-progress skill 缺 `openai.yaml`）。因此不可以把“写了 skill 规则”当成“系统保证”。

## 7. 活跃度、规模与最近变化

**2026-12-17 通过 GitHub REST API 读到的数据**（`GET https://api.github.com/repos/mattpocock/skills`、`/releases`、`/issues/530`）：

| 字段 | 值 |
|---|---|
| 全名 | `mattpocock/skills` |
| 许可证 | MIT（API 与仓库 LICENSE 一致，Copyright (c) 2026 Matt Pocock） |
| 创建时间 | 2026-02-03T11:15:53Z（首个 commit 2026-02-03） |
| 最近 push | 2026-12-16T08:07:36Z |
| commits | 616（unshallow 后 `git rev-list --count`） |
| contributors | API pagination 显示约 10（`anon=true`, `per_page=1` 的末页为 10） |
| stars / forks / watchers | 350,090 / 29,692 / 1,753 |
| open issues | 228（GitHub API 的 `open_issues_count`，包含 PR） |
| 最新 release | `v1.3.2`，2026-10-29T10:27:41Z |
| package/plugin 版本 | 1.3.2 |
| 待发布 changeset | 48 个 `.changeset/*.md`（HEAD 尚未发版） |
| skills | 39 个 SKILL.md；27 promoted、9 in-progress、3 misc、0 deprecated |
| docs 页 | 28（27 promoted + `resolving-merge-conflicts` 归档页） |

最近提交（git 历史，日期为提交日）：2026-12-16 `setup-matt-pocock-skills: remove the symlink line (#1616)`；2026-12-15 把 in-progress 的 `chief-of-staff` 改名为 `ea`（#1612），`implement` 复查本会话全部 commits（#1608），out-of-scope 记录问题元数据；2026-12-14 `code-review` 去掉 400 词上限（#1605）、`improve-codebase-architecture` 改称 `codebase-design` skill（#1604）、`teach` 只引本会话打开过的 URL（#1603）；2026-12-12 `wayfinder` 把已解决决定写入 `Decisions so far`（#1585）；2026-12-11 改为以 `AGENTS.md` 为指令文件、去掉 `CLAUDE.md` 符号链接（#1583），`tdd` 增加 mock drift 反模式（#1580）。这些变化表明项目仍高频维护；最近 release 之后有大量未发版 changeset。这个仓库的 `research` skill 首次加入见 CHANGELOG 中 #409；`wayfinder` 在 v1.1 从 `decision-mapping` 改名而来（docs 页 FAQ）。

## 8. 对 Trellis 的启示

以下与 Trellis 0.13.0 对照；Trellis 的具体规则见 `skills/trellis/references/g1-research.md`、`templates/RESEARCH.md`、`SPEC.md`。

### 8.1 Trellis 已经具备什么（不要重复造）

- **G1 自己的研究工件**：Trellis 已有 `.trellis/docs/RESEARCH.md`，`init` 会从 `templates/RESEARCH.md` 写出（即使 profile 里 `RESEARCH` 是可选）。模板要求/建议包含：`Decision served`、`Questions`、`Findings`（Sources、Confidence、Design impact、Counter-evidence and limitations）、`Prior art`、`Unknowns`、`Out of scope`、`Risks`、`Sources`。见 [templates/RESEARCH.md](../../templates/RESEARCH.md)。
- **G1 方法指南已覆盖 Matt 仓库的强项**：[g1-research.md](../../skills/trellis/references/g1-research.md) 已有：决策驱动（Decision served）、`Questions` 表 + `Q#` 稳定引用、`desk/human/spike/external` 四种问题类型、每条来源登记为 `S#`（标题/URL/路径/commit/访问日期/primary-secondary）、Findings 必须给来源 ID/置信度/影响/最强反证或替代方案、Unknowns 要有 owner 与解决路径、Out of scope、停止条件（blocking questions 证据足够就停，不追全）、approver checklist、anti-patterns。它比 Matt 的 `research` 文本更严格、更结构化。
- **审批与防篡改机制更强**：G1 由 architect 或 human 审批；缺 `RESEARCH` 时 `gate G1 --approve` 会以 `RESEARCH_REQUIRED_OR_WAIVE` 拒绝，除非人类先写明豁免理由；批准后修改 RESEARCH 内容会使 G1 stale，需重新审批。见 [SPEC.md](../../SPEC.md) 与 [skills/trellis/SKILL.md](../../skills/trellis/SKILL.md)。这解决了 Matt research “没有 verification pass”的一半问题：Trellis 有 gate 与 digest，但真正的内容核验仍由人做。
- **人机分工已有位置**：G1 时还没有 task board（`task add` 在 G3 前被拒，除非 profile/override 规则允许）；需要人决定的事项用 `trellis record add --kind decision --global`，只有人能 `record resolve`，research 可以引用 `R#`（见 g1 guide）。这正好可承接 `grilling` 的“决定是用户的”原则。
- **“指南”与“检查”分层**：Trellis 明确 guides 是 advisory，`doc check` 只做结构；是否提高为 blocking 规则需要代码、测试和负向对照。这符合 Matt 的 `.agents/writing-docs` 的“文档不重复 skill 过程”思路。
- **无 LLM、无执行引擎、无网络**：Trellis README 的设计原则写“**No LLM in the core**”；skill 也写“Trellis itself has no execution engine and never spawns an agent”。MCP 是 stdio 服务器，读工具 + `TRELLIS_MCP_WRITE=1` 的写工具；没有网页访问，也没有文档内容写入工具（有 guide、doc list/show/check；写 `RESEARCH.md` 仍需 agent 的文件工具）。MCP 不暴露 gate 审批。见 [README.md](../../README.md)、[src/mcp/server.mjs](../../src/mcp/server.mjs)、[skills/trellis/SKILL.md](../../skills/trellis/SKILL.md#L196-L228)。
- **已有整个阶段的骨架**：G1 的问题/未知项/范围外、G2 的 GLOSSARY/ADR、G3 的任务图、G5 的 review、G6 集成。不要把 Matt 的 27 个 skill 和 issue tracker 地图整体搬进来；那会与 Trellis 的 board、stage、gate 形成第二个事实来源。

### 8.2 值得借鉴的点（映射到 Trellis）

| Matt 仓库的做法 | 可借鉴的核心 | 在 Trellis 的落点（建议值） | 不要怎样用 |
|---|---|---|---|
| `research`：后台/fresh-context agent、一手来源、每断言引用、单个 Markdown | 将“事实查证”从主上下文剥离；要求来源可追 | G1 guide 加一节“如何执行一次研究”；宿主有子 agent 时按问题派发，主 agent 汇总并写 `RESEARCH.md` | 不要依赖仓库没有的 WebSearch/WebFetch 具体工具；不要把子 agent 结果直接写多个文件；不要让子 agent 自行无限递归 |
| `research` 的单文件输出与“仓库惯例” | 把研究固化成可审阅文档 | Trellis 有固定路径 `.trellis/docs/RESEARCH.md`，比“自己找位置”更好；保持单文件/索引式，长原始笔记通过链接外置（g1 guide 已有） | 不要引入“研究文件放哪由 agent 决定”的歧义 |
| `grilling`：design tree、每轮整个 frontier、推荐答案、事实归 agent、决定归人、frontier 空才停 | 提问质量与停止规则；避免 agent 替人决定 | 在 G1 guide/流程中加“只向人问 blocking 的 human 问题；每题给推荐答案；用 global record 记录，只有人 resolve；事实问题自己查完再问；当阻塞问题都有足够证据就停” | 不要照搬“按轮发一堆题”的交互节奏到已完成审批的 artifact；不要在 G1 用 task 承载问题（G1 没有 task board） |
| `domain-modeling`：挑战术语、具体边界场景、代码交叉核对、及时更新 GLOSSARY/ADR、三条 ADR 门槛 | 让追问逼出精确概念；ADR 节制 | 在 G2 guide 或 GLOSSARY/ADR 参考中补充这些提问与准入条件；使用 Trellis 的 `.trellis/docs/GLOSSARY.md` 与 `trellis adr new` | 不要调用 Matt 的 domain-modeling skill 直接写根 `GLOSSARY.md` / `docs/adr/`：Trellis 路径不同，且这些文件不在 Trellis 的 gate/ledger 管理下 |
| `wayfinder`：Destination 先行、fog vs ticket 的判别、Out of scope 分离、frontier、HITL/AFK、一票一会话 | 多会话大研究的范围控制与“未成形”建模 | G1 已用 `Decision served`、`Questions`、`Unknowns`、`Out of scope` 覆盖；如需并行研究，只借 research ticket 的“独立 desk 问题可并行”思路，由宿主子 agent 做，主 agent 汇总 | 不要引入 `wayfinder:map` issue tracker、assignee 认领、原生 blocking、子 issue、`research/<name>` 分支；G1 之后没有任务，且 Trellis 明确有唯一 `.trellis` 事实来源 |
| 文档页的 “It's working if”、Common questions、真实 issue 引用、已知失败模式 | 把质量信号写成可检查的行为，把已知失败讲清楚 | 在 G1 guide 末尾加“何时算完成/如何识别失败”的小节；保持由真实使用反馈更新 | 不要把文档变成 skill 的过程副本；不要把未经验证的提示词承诺当门禁 |
| `.agents/invocation.md`：显式说明跨 skill 调用、user/model 边界 | 避免隐式“裸 /skill”依赖 | 若 Trellis 将来增加更多 skill 或指南，仍应以清晰的“读取 guide/执行命令”指令组织 | 不要把 27 个 skill 的目录和路由表搬进 Trellis；Trellis 是协议，不是 skill 超市 |
| `SCOPE.md` 的“observed failure”门槛、`.out-of-scope` 登记 | 贡献/反馈要有可复现问题；拒绝项要留理由 | 可作为 Trellis 对 guide 改进/issue 流程的参考；不是必须的协议改动 | 不要把它误当成对最终用户的使用资格限制 |

### 8.3 建议的 Trellis 原生方案（分层）

**A. 指令层（最小、优先）：把“研究怎么做”写进 G1 指南/现有 skill**

建议在 `skills/trellis/references/g1-research.md` 增加一个明确的小节（而非新增第 28 个 skill 或一个 MCP server），大意如下；实际实现时应保持跨宿主中立，不写死 DSH 工具名：

1. 只在 G1 需要时执行：读 `trellis guide G1` 与 `.trellis/docs/RESEARCH.md`，先命名 Decision served；如果找不到阻塞选择的 research question，停并请人类决定是否 `gate G1 --waive`，不要为完成文件而制造研究。
2. 建立 `Questions` 表：每个 blocking question 标 `desk / human / spike / external`、Blocks（决定/ADR）、Owner、Status；小于“能清楚陈述”的问题放 Unknowns；不在本轮范围的放 Out of scope。此结构沿用 Matt `grilling`/`wayfinder` 的分解精神，但用 Trellis 已有表。
3. **事实归 agent，决定归人**：desk 问题由 agent 使用宿主提供的网页搜索/抓取/读文件工具解决；human 问题写成 `trellis record add --kind decision --global ... --owner human:<name> --by ...`，由人 `record resolve`；agent 绝不代替人回答。没有网络/抓取工具时，在 Unknowns 标记可用的解决路径，不得编造来源或把“没找到”写成“确认不存在”。
4. 来源纪律：优先一手来源（官方文档、源码、规范、一方 API）；每条来源登记 `S#`，至少包含标题、URL/路径/commit、访问日期、primary/secondary；二手来源要标注；记录版本/时间点（对易变事实尤其重要）。每个 Finding 给出答案、S#、置信度、对决定的影响、最强反证/限制；无法支持的内容转为 Unknown/Out of scope，而不能只靠推断写成事实。
5. 若宿主支持子 agent 且有多个相互独立的 desk 问题，可用 fresh-context 子 agent 分头查（参考 Matt 的 background agent），但这是**宿主能力**：子 agent 只回报带来源的发现，不直接写 `.trellis/docs/RESEARCH.md`，不自己再派子 agent；主 agent 唯一写入并核对。宿主不支持子 agent 时顺序执行。
6. 写入：直接更新固定路径 `.trellis/docs/RESEARCH.md`（`init` 已建模板；如缺可用 `trellis doc scaffold RESEARCH --by ...`），保留 frontmatter 与必需段；长摘录用链接，不把原文件堆满。这是“自动写入”的真实含义：skill 让 agent 在调研完成后自己落盘，而不是 MCP 代写。
7. 停止与审批：当 blocking questions 有足够证据支持决定、Unknowns 都有 owner/解决路径、Out of scope 明示时就停，不追求完整；运行 `trellis doc check RESEARCH`，请 architect/human 审批 G1（agent 不得自批）。G1 一旦批准，再改 RESEARCH 会使其 stale；新问题用新问题/change 流程，不要静默扩写。审阅时让审批者抽查至少两三条引用，确认它们是真正拥有该事实的一手来源且支撑该断言（这一条可直接借用 Matt 文档中对“高信任”缺口的自承）。

**B. CLI/MCP 工具层（可选，确定性、非自治）**

- 现有可用工具已经够让 agent 开始：`trellis guide G1` / MCP `trellis_guide` 提供方法；`trellis doc scaffold RESEARCH` 建缺失模板；`trellis doc check RESEARCH` 校验结构；`trellis record add` 记录 human decision（MCP 在 write 模式下也可写 record）；`trellis gate G1` 仅由人审批（MCP 不暴露 gate）。
- 若要把质量从“提示词”提高为“可失败规则”，最小改动是**结构/引用 lint**：例如在 `doc check RESEARCH` 或一个 `trellis doc lint RESEARCH` 里检查（a）每个 `Findings` 条目至少一个存在的 S#；（b）每个 `Sources` 条目有标题、URL/path、日期、primary/secondary；（c）Questions 的 Status 合法、引用的 `R#` 存在；（d）有序号的 Acceptance/Question 引用可解析。先做成 warning/advisory，统计后再决定是否进入门禁；任何 blocking check 必须按 Trellis 规则在 `test/` 里加负向对照（“规则必须有能失败的反例”）。这些只能验证格式与标识符存在，**不能证明来源真实、一手或支持断言**。
- **不要**在 CLI/MCP 增加“trellis research <question>”这类会联网/调模型的命令，也不要把 gate 审批或研究内容生成塞进 MCP：这与 Trellis 的“No LLM in the core”“no execution engine”“gate approval not in MCP”直接冲突。MCP 可以返回 lint 结果/guide/文档，但网页访问与内容生成属于宿主 agent；插件/服务器本身不能在没有模型和网络的情况下“完成”调研。
- **自动写入的实现方式**：Trellis 现有 MCP 没有 doc 内容写入工具，也不应有（写 artifact 目前是 agent 文件编辑 + gate，避免绕过审批）。如果未来要加写工具，必须有角色/审计/锁和 digests 的考虑；但为了当前目标不需要。所谓“自动”来自 G1 skill 的完整闭环：agent 调研 → 自己编辑 `.trellis/docs/RESEARCH.md` → `doc check` → 请求人类审批。

**C. 宿主层（DSH 等）**

- 让 DSH 的 `web_search`/`web_fetch`（或相应宿主工具）与子 agent 能力可用；Trellis 只规定“用宿主可用的一手来源读取能力”，不要 hard-code 工具名。宿主没有网络时，流程应降级为记录 Unknowns/External，而不是假装完成。
- 如果宿主里同时安装了 Matt 的 `research`/`domain-modeling` skill（本会话的 `~/.agents/skills` 就有），需要明确边界：通用 `research` 会把结果写到“它认为仓库放笔记的地方”，通用 `domain-modeling` 会写根 `GLOSSARY.md` 与 `docs/adr/`；这些都不等于 Trellis 的 `.trellis/docs/RESEARCH.md` / `.trellis/docs/GLOSSARY.md` / `.trellis/docs/adr/`，并且可能绕过 Trellis 的 gate digest。建议 Trellis 的 G1 指令明确 adoption：可以做 interview/查证，但**输出必须汇入 `.trellis/docs/RESEARCH.md`，不得直接调用外部 skill 改 Trellis 文件位置**；或者由宿主 Hook/编排把通用 research 当作只读 research 子任务，主 agent 负责落盘。这是一个“命名/约定碰撞”的实际风险，而非理论问题。
- 会话级自动化（例如 G1 时自动触发研究）可以放在 DSH 的 orchestration 层；它不属于 Trellis core，也不改变“人审批 G1”。`examples/host-orchestrator.md` 已经说明 Trellis 只决定“什么 ready”，宿主决定“谁执行”，G1 也应遵循同一分层。

### 8.4 不应照搬的部分

1. **Issue tracker 作为决策地图**：`wayfinder` 依赖 GitHub/GitLab sub-issue、blocking、labels、assignee 作为状态机。Trellis 的唯一 board/source of truth 是 `.trellis/`，G1 前无 task board；移植会制造两个事实来源，且需要外部 tracker 才能做研究，违背本地可用。
2. **27 个 skill 的目录、`ask-matt` 路由、插件/ marketplace 包装**：Trellis 是协议/库/CLI/MCP，只随 init 安装一个 skill 和 8 个 guide；用户需要的是协议操作 handle，不是技能超市。把内容做成更多可自动触发的 skill 会增加上下文和冲突。
3. **研究文件位置自由与“研究过期就删/不提交”**：Trellis 把 RESEARCH 作为 G1 工件、与 gate digest 绑定，必须固定在 `.trellis/docs/RESEARCH.md`；但应借鉴“记录访问日期/时效”，而不是把研究文件当一次性笔记。还要避免 Matt 文档中“no standard home”的歧义。
4. **没有停止条件、来源门槛、verification pass 的 research 本体**：Trellis 的 g1 guide 在这一点上已经更强；不要把 `research` 原样当作 G1 质量标准，只借它的“fresh background 读一手资料”的执行模式。
5. **递归子 agent / 无上限问题**：Matt 明确把递归防护推给 harness，且问题数量无上限；Trellis 若要使用研究子 agent，必须由宿主限制深度/数量，并在 skill 中声明子 agent 只读、不复委派；不要把“提示词会拦住”当保证。G1 的提问若交给用户，G1 问题表本身应设“阻塞选择所需”的过滤，避免为满足模板而无限追问。
6. **直接调用外部 `research`/`domain-modeling` skill 写文件**：路径与批准权限不匹配，易产生 Trellis 不认识的 artifacts；只借方法，不借默认落盘目标。
7. **把“来源存在”等同于“来源可信/支持断言”**：Matt 文档自己承认无 domain gate/verification；Trellis 若实现 lint，也只校验引用结构，内容验证仍需审批者抽检（以及 agent 的反证披露）。

### 8.5 落地顺序与验证建议

1. **Phase 0（无协议改动）**：在 `g1-research.md` 增加“执行研究”小节；在 `skills/trellis/SKILL.md` 的 G1 步骤指向它。用一次真实项目（或 fixture）走 G1：有网络工具时用一手来源；关闭网络时确认会记录 Unknown/External。不要新增 CLI/MCP 命令。验收点：只写 `.trellis/docs/RESEARCH.md`，不新增 task，不自行 approve G1；来源可追；Stopping 条件明确。
2. **Phase 1（可选，先观测）**：如果实际使用显示 citation 结构常缺，再考虑在 `doc check` 加 advisory lint；在 `RESEARCH` 模板中先补齐 `Findings`/`Sources` 的推荐结构（它们现在已存在，但未强制）。任何 blocking 变更要更新 SPEC/templates、提供负向对照测试、并考虑 `RESEARCH` 是 optional 的 profile 语义（不要误伤 waiver 路径）。
3. **Phase 2（MCP/宿主集成）**：最多将 lint 结果通过已有 `trellis_doc_check`/`trellis_guide` 暴露；不新增联网或模型工具。若 DSH 要一键自动研究，作为 DSH 的编排/hook 实现，明确由宿主模型 + 网络完成，Trellis 只是提供 guide 与校验。
4. **测试场景**：一个带本地 fixture sources 的 RESEARCH（无网络）证明 agent 会引用本地来源并写对 path；一个“human”问题证明 agent 只用 record 记录、不冒充人解决；一个无工具/无网络场景证明它会转 Unknowns 而不是编造；一个在 G1 批准后修改的测试证明 stale 机制生效。若加 lint，至少覆盖缺失 S#、未知 Q#、来源缺 URL/date、引用不存在的 R# 等负向夹具（参照 AGENTS.md 的“负向对照”要求）。

### 8.6 尚未拍板的问题

- 是否需要在 DSH/宿主层把“G1 自动研究”作为默认行为，还是保持由用户布置研究范围（Matt 文档也强调要窄问题）；建议默认由 agent 在 G1 执行，但保留 human waiver 和 human Q 的 decisions。
- 是否要把 `RESEARCH` 在结构上强制为 `Questions/Findings/Sources`（可能破坏当前 optional 与 waiver 语义）；建议先改 guide 与模板，后看真实使用再决定是否升级为 blocking。
- 如果未来需要多会话、大规模研究，是否需要 Trellis 自己的持久 question/ticket 机制；当前 G1 的 Questions + global records 足以起步，不宜复制 wayfinder 的外置 tracker。

## 9. 主要一手来源

**Matt Pocock skills（固定提交 `0cf239c83ccd814b53e8d526dd7bef0e9a49aca3`）**

- 总说明与全部 skill 索引：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/README.md>
- 维护/组织规则：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/AGENTS.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/SCOPE.md>
- 调用模型：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.agents/invocation.md>
- 打包与安装：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.agents/install-block.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.claude-plugin/plugin.json>
- 研究 skill 与文档：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/research/SKILL.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/docs/engineering/research.md>
- wayfinder：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/wayfinder/SKILL.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/docs/engineering/wayfinder.md>
- grilling / domain modeling：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/grilling/SKILL.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/domain-modeling/SKILL.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/domain-modeling/ADR-FORMAT.md>、<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/domain-modeling/GLOSSARY-FORMAT.md>
- setup / tracker 模板：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/setup-matt-pocock-skills/SKILL.md>、`issue-tracker-github.md`、`issue-tracker-local.md`、`issue-tracker-gitlab.md`、`domain.md`、`triage-labels.md`
- 拒绝清单：<https://github.com/mattpocock/skills/tree/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.out-of-scope>（尤其 `subagent-recursion.md`、`question-limits.md`、`native-question-tool.md`、`mainstream-issue-trackers-only.md`）
- CI/发版：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.github/workflows/check.yml>、`release.yml`、`scripts/check-frontmatter.mjs`、`scripts/sync-plugin-version.mjs`
- 元数据与 issue：GitHub API `https://api.github.com/repos/mattpocock/skills`、`/releases`、`/issues/530`（2026-12-17 读取）；issue #530 关闭状态与评论；release v1.3.2（2026-10-29）；git 历史（clone 后 unshallow，616 commits）。

**Trellis（当前工作区，0.13.0）**

- [SPEC.md](../../SPEC.md)：§5 Gates（G1）、§6 Artifacts（RESEARCH 的必需段）、§13 Profiles（RESEARCH 可选与 G1 waiver）。
- [skills/trellis/references/g1-research.md](../../skills/trellis/references/g1-research.md)：已有的 G1 方法、问题映射、证据规则、审批清单、反模式、停止条件。
- [templates/RESEARCH.md](../../templates/RESEARCH.md)：现有 RESEARCH 模板与 Findings/Counter-evidence/Sources 字段。
- [skills/trellis/SKILL.md](../../skills/trellis/SKILL.md)：G1 写入/waiver、no self-approval、阶段顺序、无执行引擎；[README.md](../../README.md)：技能/指南安装、MCP 面、No LLM in the core、非目标。
- [examples/host-orchestrator.md](../../examples/host-orchestrator.md)：宿主执行、Trellis 不 spawn agent 的分层。
- [src/core/guides.mjs](../../src/core/guides.mjs)、[src/mcp/server.mjs](../../src/mcp/server.mjs)：guide 列表与 MCP 工具面（无 doc 内容写入、无 gate 审批）。

## 10. 直接证据 vs 推断（交付给 Trellis 的阅读提示）

- **直接读到的事实**：仓库结构、39 个 skill 及其 frontmatter/用途；27 promoted、38 个 `agents/openai.yaml`、24 user-invoked/15 model-invoked；无 MCP/无 slash command 文件/无联网代码；`research` 的 12 行文本与 wayfinder/grilling/domain-modeling 的具体规则；docs 中对停止条件、来源可信度、verification、自动复用、嵌套问题的自述；GitHub API 的数值与 issue #530 关闭状态；Trellis 的 G1 guide/模板/gate 规则、无 LLM/no execution engine、MCP 工具面。
- **推断/建议**：Matt 的做法对 Trellis 的适配、A/B/C 分层落地、将 citation lint 作为可选确定性增强、G1 自动研究的 DSH 编排、把外部 skill 与 Trellis 文件路径隔离、“自动写入应由 agent 文件工具完成”。这些不是 Matt 仓库或 Trellis 已实现的内容，需要 Trellis 侧设计与测试验证。
