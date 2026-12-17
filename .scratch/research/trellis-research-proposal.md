# 方案：Trellis 原生 research 工作流（基于 mattpocock/skills 调研）

日期：2026-12-17　状态：**待确认方案，不改代码**。
完整证据与来源见 [mattpocock-skills.md](mattpocock-skills.md)（固定提交 `0cf239c83ccd814b53e8d526dd7bef0e9a49aca3`）。

## 1. 调研结论

1. `mattpocock/skills` 是 **skill 集合**（39 个 `SKILL.md`），不是运行库或 MCP server；仓库里没有 MCP 实现、没有联网代码。`/research`、`/wayfinder` 等是宿主把 skill 暴露成的命令。
2. 它的 `research` 只有 12 行：让调用方启动一个 fresh-context 后台 agent，按一手来源读取，把带引用的结论写进一个 Markdown 文件，位置沿用仓库习惯。真正联网、读文件和调度子 agent 的是宿主 agent。
3. 它的 `wayfinder` 是重型、user-invoked 的多会话规划：issue tracker 上的 map + decision tickets，四种类型（research/prototype/grilling/task）；research ticket 会派发 research 子 agent。它明确是“规划，不执行”。
4. 仓库的强项是 skill 层设计：小 skill + disclosed references、context pointers、明确调用权限（user/model-invoked）、按问题拆小、fresh-context 子 agent、一手来源、单文件产出。它的 `writing-for-agents` 还给出了 progressive disclosure、leading words、停止/完成条件等写作方法。
5. 它明确承认的弱点：research 没有停止条件，来源可信度由模型判断、没有 verification pass，文件不自动复用；`wayfinder` 有嵌套派发、瀑布返工、用户不在场时偏移等问题。因此不能把“写了 skill 指令”当成“系统保证”。
6. 对 Trellis 的结论：**正确形态是独立 `trellis-research` skill（不是联网 MCP 工具）**，由宿主 agent 调用自己的 web/search/fetch 与子 agent 能力，把结果写入固定的 `.trellis/docs/RESEARCH.md`。Trellis 的 MCP 仅做确定性读写辅助，不内置 LLM/网络。

## 2. 推荐方案（分层）

### A. 指令/工作流层：新增 `trellis-research` skill（推荐先做）

- 新增 `skills/trellis-research/SKILL.md`，安装到 `.agents/skills/trellis-research/SKILL.md`；由 `init` / `skill sync` 与主 `trellis` skill 一起分发，并跟踪其哈希/漂移（doctor）。
- **model-invoked**（参照 `research`，而不是重型的 user-invoked `wayfinder`）：用户可显式调用 `/trellis-research`，主 `trellis` skill 在 G1 discovery 时也能显式调用它。
- skill 保持很短，只写步骤；细节指向现有 `trellis guide G1` / `skills/trellis/references/g1-research.md`，不复制方法全文。
- 流程：
  1. 检查 `trellis brief --role architect --json` / `status`；确认当前是 G1/discovery，否则停止或转交 G1 工作。
  2. 读 `trellis guide G1` 和 `.trellis/docs/RESEARCH.md`，先明确 `Decision served`。
  3. 维护 Questions 表；每个 blocking Q 指定 type（desk/human/spike/external）、Blocks、Owner、Status。
  4. 对一个窄问题派发一个 **background/fresh-context 研究子 agent**；明确告知它：
     - 使用宿主提供的搜索/抓取工具，优先一手来源（文档、源码、规范、API）；
     - 只回答这个 Q，不无限扩大；
     - 不要再次调用 `trellis-research` 或再派研究子 agent（防止递归）；
     - 每条结论带来源、访问日期，区分事实/推断/限制；
     - 只把结果返回给主 agent（或写到一个 staging 文件），**不要并发改 RESEARCH.md**。
  5. 主 agent 唯一写入 `.trellis/docs/RESEARCH.md`：更新 Questions / Findings / Sources / Unknowns / Out of Scope / Risks；需要人类决定的问题用 `trellis record add --kind decision --global ...`，只有 human 能 resolve。
  6. 宿主没有联网/搜索能力时：将无法验证的东西放入 Unknowns/External，不编造来源，不声称“确认不存在”。
  7. 运行 `trellis doc check RESEARCH`，停止；由 architect/human 审批 G1，agent 不自批。G1 批准后再改 RESEARCH 会触发 stale，应走新问题/change 流程。
- **自动整合的含义**：skill 让主 agent 在子 agent 返回后直接写 `.trellis/docs/RESEARCH.md`；这是由宿主文件工具完成的，不需要额外数据库或第二个 artifact。G1 仍是人工审批门。

### B. 可选确定性集成层：MCP/CLI helper（建议技能跑通后再决定）

不做联网研究器；只做确定性的薄包装：

- 读：`trellis_research_brief`（MCP read）/ `trellis research brief` 可聚合当前 G1 guide、RESEARCH 内容与缺失项、未决全局 record；但如果已有 `trellis_guide` + `trellis_doc_show` + `trellis_record_list` 够用，可不加。
- 写（可选）：`trellis_research_apply`（MCP write，仅在 `TRELLIS_MCP_WRITE=1` 时）/ `trellis research apply`：接受结构化 Q/F/S 结果，校验并合并进 RESEARCH.md，走锁与审计；**不联网、不生成结论、不批准 gate**。仅在发现“宿主没有文件写入工具”或直接编辑易出错时加入。
- 不建议在 core/MCP 内置 web 搜索、LLM 调用或 `trellis research <question>` 自动执行器：Trellis 的定位是零依赖、无 LLM、无执行引擎、MCP 不暴露 gate 审批；这属于宿主 agent 的职责。

### C. 不照搬的部分

- 不引入 issue tracker / `wayfinder:map` / ticket / 原生 blocking 作为 Trellis 必需对象；G1 已有 RESEARCH.md 的 Questions 映射和全局 record，G3 前没有 task board。
- 不复制 27 个通用 engineering/productivity skills；`trellis-research` 只保留调研所需的最小流程。
- 不把原始研究文件散落到仓库多个位置；最终事实只在 `.trellis/docs/RESEARCH.md`，staging 只是临时产物。
- 不让 skill/子 agent 代替人类审批或用 `record resolve` 回答 human 问题。

## 3. 分阶段落地与验收

**P0（推荐先做）**
- 新增 `trellis-research` skill、安装/哈希跟踪与 main skill 的 G1 引用；适当在 g1 guide 增加“执行方式”小节（若 skill 已有则只保留指针）。
- 验收：G1 项目能触发/调用；有网络时产出带来源的 Findings 并写入 RESEARCH；无网络时只写 Unknowns/External；human 问题只产生 open record；`doc check RESEARCH` 后仍等人工审批；没有 self-approve；skill 重复调用/递归被明确禁止。

**P1（可选）**
- 若真实使用出现并发覆盖、格式漂移或 MCP-only 宿主无法编辑文件：再加 `trellis_research_apply` 结构化合并工具（锁、审计、Q/S ID 校验、负向测试：缺来源、未知 Q、重名、非法状态等）。
- 可加 advisory citation lint（warning only，不把“有链接”当成“来源真实可靠”）；若要成为 blocking check，必须新增负向对照测试并更新 SPEC/模板。

**P2（按规模需要）**
- 多会话超大研究才考虑 wayfinder 式 map/frontier；默认不引入，避免与 Trellis 的 gate/ledger 重复；每个大问题用现有 `change`/记录机制即可。

## 4. 仍需用户决定

1. 是否按推荐先做 **独立 `trellis-research` skill**（model-invoked）？
2. 自动整合先用宿主文件工具直接写 RESEARCH，还是同时要求做 `trellis_research_apply` MCP/CLI 合并工具？
3. 需要支持的宿主是否都有 `web_search`/`web_fetch` 与后台子 agent；没有时是否接受“只记录 Unknowns/External”的降级流程？
4. 是否只做 G1 研究，还是后续扩展成 wayfinder 式多会话 map？默认建议只做 G1。

## 5. 参考来源（固定提交）

- 仓库：<https://github.com/mattpocock/skills>
- research skill：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/research/SKILL.md>
- wayfinder：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/engineering/wayfinder/SKILL.md>
- writing-for-agents：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/skills/productivity/writing-for-agents/SKILL.md>
- 调用模型：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/.agents/invocation.md>
- research 文档页（停止条件/来源/嵌套问题自述）：<https://github.com/mattpocock/skills/blob/0cf239c83ccd814b53e8d526dd7bef0e9a49aca3/docs/engineering/research.md>
