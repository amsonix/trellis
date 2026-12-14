# 04 — 27 个版本引入的新问题

Type: research
Status: resolved

## Question

0.9.62–0.9.73 共 12 个发布、涉及 CLI/MCP/core/测试的大量改动。请做回归扫描：这段 diff 里有没有引入新的缺陷、未使用的代码、重复实现、被削弱的既有保证（例如某条原本 fail 的检查被降级、某个字段被移除而调用方仍在用、某个错误码不再可达）？重点检查 recent 改动对 `task list`/`record list`/`next`/`status` 输出契约的破坏性变化，以及 `src/core/page.mjs`、`src/core/hints.mjs`、`scripts/health.mjs` 三个新模块的边界问题。给出证据（文件行号或 commit）。

## Answer

**13 条新问题（2 高 / 6 中 / 5 低），去重后净新增 11 条；无检查降级、无错误码删除、无 JSON 契约破坏。**

两条高：
1. **G1（高）** `next` 默认只返回 10 个 ready 任务，但 `SPEC.md:420–428` 仍写 `next.tasks` 是"唯一候选集"，`tasksTotal`/`truncated` 在 SPEC/README 零出现；人类输出无截断 footer。API 级更硬：`nextAction(limit: 0)` 返回 `tasks: []` + `needsUser: false` + `reason: null`——**空批却报"可跑"**。
2. **G2（高）** 非法 `--limit` 从 `USAGE`(exit 2) 退化成 `INTERNAL`(exit 1)：`page.mjs:67` 抛裸 `Error`，被 CLI 兜底成 INTERNAL 并附加**误导性 hint**（"rerun with `--json`"），而真实修法是传数字。已亲测复现：`task list --limit nope` → `exit=1`、`error INTERNAL: --limit must be zero or a positive integer — rerun with --json`。
3. **G3** `status` 人类输出超过 50 条 attention 时 "+N more" 计数错（59 条印 "38 more"，真值 47）。
4. **G6** hint 的裸词正则会被用户输入吞掉（`adr accept ADR-add-1` 无提示、`ADR-999` 有提示）。
5. **G7** health 环检测对大小写不一致的 import 假阴性（实测 `cycles: []` 但 Node 仍加载该环）。

**无回归**：无 `fail→warn` 降级；两版均 84 个具名拒绝码，差集为空；`task list`/`record list`/`task show`/`brief`/`report` 的 JSON 逐字段与 0.9.61 一致；MCP 卡片只是新增 `source`/`effectiveSource`。

完整证据见 [`../research/04-regressions.md`](../research/04-regressions.md)。
