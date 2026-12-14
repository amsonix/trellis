# 03 — R7/R8/R9 的质量复核

Type: research
Status: resolved

## Question

三项整改声称提升了可行动性与一致性，请用"能否原样执行"的标准复核：(a) R7 的 75 条 hint 里，有多少条给出的命令**真的能跑通**（逐条在临时项目里执行其反引号命令，或判断其是否指向合法子命令/旗标），有多少条是指向错误方向或无法执行的；(b) R8 之后 SPEC/README/HELP/MCP/skill 是否仍有矛盾（重跑抽取脚本并人工核对语义层，不只词汇层）；(c) R9 的发布检查是否覆盖 `v0.9.62`–`v0.9.73` 历史 tag 的真实一致性（抽查 5 个 tag：版本号、CHANGELOG 条目、tag 是否三处一致）。给出逐条结果。

## Answer

**R7 命中率 53.6%，R8 未修复，R9 只覆盖 HEAD。**

1. **R7**：可执行 hint **45/84**（方向可疑 35、错误 4）。分母不是 CHANGELOG 写的 75 而是 **84**；84 个真实拒绝码中只有 76 个有 hint，adr/backup/milestone 三族共 8 个整族遗漏；另有 8 条 hint 永不触发（`LOCK_HELD`、`TASKS_MISSING` 等只是 check 码）。四条硬错误：`TASK_BEFORE_PLAN` 说 approve G4 而代码判 G2/G3（实测 G2 PASS + G4 PENDING 时 `task add` 成功）、`ALREADY_INITIALIZED` 让 `init --force`（该命令拒收）、`LOCK_HELD` 让删 `.trellis/lock`（实为 `.trellis/.lock`）、`TASKS_HEADER_INVALID` 让 `doc scaffold`（文件存在时必返 ARTIFACT_EXISTS）。根因：hint 是手写映射表，没有从 refusal 的 `details` 派生。
2. **R8**：词汇层干净（未知命令 0），语义层仍有 **10 处**矛盾：`SPEC.md:452` 说 `task report --state pending` 释放租约（被 TASK_STATE_LEGACY 拒绝、租约实测仍在）、README 4 处把 `pending` 当活状态、README:335 写 `task answer <Q-NNN>`、HELP `task:reports` 仍重复定义——而 CHANGELOG 0.9.70 声称已修。已核实：重复键确实仍在 `cli.mjs:393/396`，是整改中重新引入的。
3. **R9**：v0.9.62–v0.9.73 共 12/12 一致；但 `release-check.mjs` 只读工作区，对历史零覆盖，全历史 90 个 tag 有 12 个不一致（v0.6.2–v0.9.8）。
4. **测试为什么没红**：`error-hints.test.mjs` 的 ACTION 只验"有反引号"，却命名为 executable；`docs-consistency.test.mjs` 只验名字集合与无 `undefined`，10 处矛盾全部存活。两者都是 map 点名的弱代理。

完整证据见 [`../research/03-hints-docs-release.md`](../research/03-hints-docs-release.md)（460 行，含 84 条逐条表）。
