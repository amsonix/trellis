# 06 — 规格驱动工具的核心机制对比

Type: research
Status: resolved

## Question

GitHub Spec Kit、AWS Kiro、BMAD-METHOD、Tessl 等规格驱动工具的核心机制分别是什么？其中哪些是"硬约束"（工具或 CI 强制执行），哪些只是"软约定"（提示词/文档建议）？哪些机制值得 Trellis 借鉴，哪些已经被证明是负担？

## Answer

**决策：Trellis 缺的是"执行体"而不是更多文档；按 L4→L0 排序补，不引入 workflow DSL。**

1. **五个工具里没有一个是"文档驱动的硬约束"**。真正挡 Agent 的只有三处执行体：工具调用拦截（Kiro `PreToolUse` 可 block）、运行态状态机（Spec Kit `workflow gate`/`on_reject:abort`、Kiro `stopCondition.fileCheck`）、CLI 校验器（OpenSpec `validate`/`archive`、BMAD `HALT`、Trellis gate）。
2. **硬约束分五级**：L4 拦截 > L3 状态机 > L2 CLI > L1 CI > L0 提示词。L2 的"硬"只在调用后成立——Spec Kit 的 gate verdict 是 CLI 参数，能跑 CLI 的 Agent 可以自我批准（**顺序硬、审批软**）。
3. **最好用的设计是"两档校验"**：OpenSpec 把结构问题判 ERROR、内容问题（缺 SHALL/MUST、无 scenario）判 WARNING，`--strict` 才计入失败；BMAD 更保守，默认 exit 0 + JSON 警告，`--fail-on-findings` 才进 CI。
4. **"spec 生成代码"路线已被 Tessl 自己放弃**：当前文档里 `tessl build`/`.spec.md` 零出现，产品转为 skill/rule 注册表 + eval + CI verifier（默认只验改动文件，`--all` 全量）。
5. **对 Trellis 的 6 个决策**：D1 加 `guard write` pre-tool hook 适配器（默认 observe，这是 Trellis 唯一缺的 L4，对应 SPEC 自认 lease 只是 advisory）；D2 加 acceptance→evidence 覆盖检查（G5，`EVIDENCE_COVERAGE_GAP`）；D3 可选 gate artifact schema；D4 evidence 分 changed/full 两级；D5 prose 检查默认 warn、`--strict` 才阻断；D6 明确不引入 workflow DSL / spec-as-source / persona / LLM-judge 阻断门。
6. **不照抄的负担**：BMAD 的 step-file 微文件（一个任务读 5–8 个文件）、Spec Kit 的八层包系统、OpenSpec 的多根 store、Kiro 的逐阶段人工 Approve（其 Quick Spec 等于承认太重）。

**证据缺口**：Kiro CLI 是否也强制 spec 审批门未实测；BMAD `tickets.py` 只读文档未逐行读代码；Tessl `change verify` 是否必须联网未知。
