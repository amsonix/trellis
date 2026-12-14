# 02 — R2/R5/R6 的实测效果

Type: research
Status: resolved

## Question

三项整改声称解决了性能与一致性问题，请用第一轮原判据实测：(a) R2 覆盖率地板之后，`cli.mjs` 的分支覆盖率现在是多少，与第一轮的 36–44% 相比变化多大，地板是否贴着当前值（随机红风险）；(b) R5 之后 CLI 与 MCP 的卡片字段是否真的相等（实际调用两侧比对，不看测试）；(c) R6 之后在 1,400 任务 + 200 open 记录的执行态下，`status --json` 与 `next --json` 的真实字节数是多少。给出复现命令与数字。

## Answer

**R5 真修好；R2 部分；R6 声称的预算不成立。**

1. **R5 卡片**：真单一实现。1,400 板各取 200 卡，task 11 键 / record 9 键，键集相同且按 id 逐张 JSON 全等 200/200。**仍不等的是信封**：CLI 多 `items`/`projected`，record 的 total/truncated 在 `meta` 下而 MCP 在顶层；且 CLI task list 有 4 个过滤旗标、MCP 只有 `full/limit`——卡片一样，能问的问题不一样。
2. **R2 覆盖率**：`cli.mjs` 分支 47.29%（第一轮 36–44%），地板余量 +9.29 pp；**随机红风险不在 `cli.mjs`**，而在 `examples/spec-kit/sync.mjs` 行 63.30% vs 默认地板 60%（+3.30 pp）。
3. **R6 载荷**：`next --json` 35,597 B（<60 KB 达标）；`status --json` **122,723 B**，超 CHANGELOG 自定的 <100 KB **1.20×**。逐段归因：attention 82,493 B（67%，50 条 × 1,650 B，每条内嵌**未截断的记录正文**）+ next 35,109 B（29%，10 个任务 × 3,455 B，含完整 Acceptance）。**封的是条数，不是字节**：预算方程 = 50 × 记录正文 + 10 × Acceptance。已复核机制：`project.mjs:279` 直接拼 `record.text`；本人用 200 条 1.5 KB 记录 + 1 个任务实测 status 已达 86,725 B。
4. **为什么 `test/payload-bounds.test.mjs` 全绿**：fixture 行宽 193 B（真板 3,213 B，小 16.6×）、记录正文 ~180 B（真板 1,509 B，小 8.4×），同一断言在玩具板上 17,834 B。**测试能红，但只在玩具尺寸下才会红。**
5. 耗时：字节确定性、耗时不；轻载 status 192 ms / next 255 ms（第一轮 455/409，约 2× 快）；`records.jsonl` 读次数从 260 次降到 1/3 次。

完整证据见 [`../research/02-performance-and-parity.md`](../research/02-performance-and-parity.md)。
