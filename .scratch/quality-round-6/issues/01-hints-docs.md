# 01 — 复核 0.9.83 的 hint 严格口径与文档

Type: research
Status: resolved

## Question

复核 0.9.83：(a) 用第五轮的严格口径（错误 = 在触发状态下命令不能消除触发错误）重测那 5 条（TASK_BLOCKED_BY_DEPENDENCY、TASK_STATE_LEGACY、TASK_STATUS_INVALID、TASK_FINISH_FAILED、EVIDENCE_REQUIRED），各构造触发状态验证 hint 的命令是否真能修好；并抽查 5 条其他 hint 无回归。(b) 验证 `--depends-on -` 确实清空依赖（用真实项目跑），确认新增测试在。(c) 三份文档：AGENTS.md、README.md、README.zh.md 是否还教 `task ask` 阻塞任务；README.zh 是否还有 `<Q-NNN>`；docs 测试是否覆盖这三份。(d) 跑 `node --test`（应 395 pass）。

## Answer

**5/5 严格口径通过；`--depends-on -` 真清空；三份文档改口；395 测试通过。**

- TASK_BLOCKED_BY_DEPENDENCY：`task edit T-001 --depends-on -` → dependsOn=[] → claim 成功。
- TASK_STATE_LEGACY / TASK_STATUS_INVALID：改 Status 格 + check 后 report/claim 成功。
- TASK_FINISH_FAILED：finish --run false → retract fail 证据 → finish --run true → done。
- EVIDENCE_REQUIRED：无证据 add pass → done；fail+pass → retract fail → done。
- 另抽查 5 条（ADR_STATUS_MISSING、TASK_SCOPE_INVALID、TASK_PARENT_SCOPE、LEASE_OUT_OF_SCOPE、FOLLOWUP_SCOPE）无回归。
- 文档：AGENTS.md、README.md、README.zh.md 都不再说 `task ask` 阻塞；README.zh 改为 `<R-NNN> --follow-up required|none`；三份均无 `<Q-NNN>`；docs 测试覆盖三份（7/7 通过，仍是字面断言）。
- `node --test` 395 pass / 0 fail；`git status` 仅 .scratch。

证据见 [`../research/01-hints-docs.md`](../research/01-hints-docs.md)。
