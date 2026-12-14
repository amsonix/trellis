# 03 — G/H/I 复核（文档、身份棘轮、evidence 分页）

Type: research
Status: resolved

## Question

复核 G/H/I：(a) 重跑 `.scratch/quality-assessment/research/extract-contract.mjs` 并做语义层抽查，第二轮列出的 10 处文档矛盾还剩几处（SPEC 的 `next` 上限与 `tasksTotal`/`truncated`、README 的 pending 教学、`task answer <Q-NNN>`、HELP 重复键、`record show` 缺 SUBCOMMANDS）；(b) health 棘轮是否已按身份：往一个不在基线的 core 模块加 `node:fs` import，`npm run health` 必须失败；删掉一个基线文件再加一个应通过（即不能只比数量）。另确认 33 个死导出口径（test/scripts 计入使用者）；(c) `evidence list` 默认是否 200 条带 total/truncated、`--limit 0` 是否返回全部、MCP 工具是否接受 limit。给命令与数字。

## Answer

**G 大部分完成（第二轮 10 条中 8 条已消），H 与 I 通过。**

- **G**：SPEC 已写 `next` 10 上限与 `tasksTotal`/`truncated`；README 无 `pending` 教学、`task answer` 已是 `<R-NNN>`；HELP `task:reports` 仅 1 处；`record show` 在 SUBCOMMANDS 且有独立 help。**残留 4 处**：`src/cli.mjs:283` usage 仍写 `<Q-NNN>`；`docs-consistency.test.mjs` 仍只查词汇层（语义矛盾查不出）；CHANGELOG 把"9 个测试契约"写成 10（33 与 42 之差为 9）；外加本轮新发现——`task answer` 人类输出打印 `answered R-001; T-001 is undefined`（已复现：`cli.mjs:1204` 读 `data.task.status`，`project.mjs:1721` 只返回 `task.id`）。
- **H**：身份棘轮成立。基线为文件集合（fs 15 / store 11 / dead 33，与 analyze 集合相等）；副本实验：给非基线 `hints.mjs` 加 `node:fs` → exit 1；删 `adr.mjs` 再新增 → 数量仍 15 但 exit 1。33 个死导出口径正确（test/scripts 计入使用者）。
- **I**：`evidence list` 默认 200 / total 205 / truncated true；`--limit 0` 全量；MCP schema 接受 `limit` 且行为一致。

完整证据见 [`../research/03-verify-ghi.md`](../research/03-verify-ghi.md)。
