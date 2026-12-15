# 02 — 治理、证据与阶段门的先例调研

Type: research
Status: resolved

## Question

业界在"流程治理"上有哪些成熟做法与已知失败模式？至少覆盖：

- Stage-Gate 流程（Cooper）及其批评（gate fatigue、checkbox theatre）
- ADR（Nygard）、RFC 流程、CODEOWNERS/评审门、Definition of Ready/Done
- 证据/证明机制：SLSA provenance、build attestation、可复现构建、Decision Records
- 策略即代码：OPA/Rego、GitHub branch protection 的审批

回答：每种做法解决什么问题、代价是什么、已知失效方式是什么；哪些适合做"agent 项目的流程账本"，哪些会变成形式主义；给 Trellis 最多 3 条具体建议（带 URL）。

## Answer

调研完成（26 个来源 URL，未证实处已标出）。核心：

1. **Stage-Gate 值得借的是稀疏的 go/kill 门**；Cooper 自认过度官僚化是主挑战，Sethi & Iqbal 的 120 项目调查发现严格 gate 会导致项目僵化、学习失败。
2. **审批疲劳**：Anthropic 自报 Claude Code 权限提示 97% 被批准、计划审批 3% 被拒、1053 人测试中危险命令仅 13.6% 被拦（厂商数据）；与 arXiv 2606.08919 的"审批疲劳反安全"方向一致。所谓 "gate fatigue" 无同行评议统一定义（已标未证实）。
3. **证据要分"自述"与"独立验证"**：SLSA L1 可伪造、L2 平台签名、L3 加固；Trellis 已有 hash/commit/树 stale 绑定，建议补验证等级与 acceptance 子句覆盖。
4. **Trellis 最大治理缺口是 `--by` 是自述身份**（SPEC.md:361-363）。GitHub 的做法可借鉴：批准绑定内容、新提交使旧批准失效、需要他人批准。
5. **waiver 永不 stale（SPEC.md:106-107）在长时程 agent 流程中会变永久旁路**；RFC 2026 variance 是一时、具体、公开审查的例外。建议 waiver 对象化：具体 check、digest、认证人类、到期/续期、可结案。

**3 条建议**：证据验证等级 + 验收覆盖；批准需认证/独立/审查依据（含风险分层）；waiver 有范围/期限/可结案。

证据见 [`../research/02-governance-evidence.md`](../research/02-governance-evidence.md)。
