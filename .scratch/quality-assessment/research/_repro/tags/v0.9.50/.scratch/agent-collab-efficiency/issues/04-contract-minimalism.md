# 04 — 哪些契约步骤最容易被 Agent 错误执行

Type: research
Status: resolved

## Question

规格驱动/协议驱动工具中，哪些步骤被实践反复证明最容易被 Agent 错误执行（漏做、跳过、顺序颠倒、静默早退）？Trellis 现有的 claim → evidence → report → gate 流程里，哪些步骤应合并、哪些应做成幂等、哪些应改为机器强制而非文档约定？请找有失败数据或事故复盘的一手材料。

## Answer

**决策：按"减少往返轮数"重排契约，而不是按"减少文档步骤"；每处合并必须同时测成功率。**

1. **轮数是主成本的依据（已核原文）**：TurnCost（arXiv:2610.15093）600 条轨迹、观测中位 118–286 tokens、**轮数解释 log 成本方差 84%、观测大小 4%**、98.6% 输入命中 prefix cache（扁平计价高估约 7×）。原文明确 "we do not establish that turns can be removed while holding task success fixed" —— 所以**省轮必须同时测成功率**，否则只是把成本换成失败。
2. **现状 8–9 次往返/任务，合并后约 4 次（−55%）**：
   - **信息分散**：`brief` + `status` + `next` + `claim` + `task show --context` = 5–6 轮。改为 `next --context` 吸收 brief 的 write/prohibitions，`claim` 直接返回工作包（read/acceptance/openRecords/reports/lease）→ **2 轮，省 3–4**。
   - **失败后才告知**：`finish` 缺 `--disposition` 时先 spawn 测试、写 log/evidence，最后才拒绝（`project.mjs:1816-1851`），Agent 必须重跑并重复跑测试 → 参数前置校验，**省 1 轮 + 1 次测试**；`claim` 因 lease/角色/G4 被拒后按 skill 必须重跑 `next` → `next` 预计算 claimable/blockers，**省 0.5/批**。
   - **id 二段式**：`evidence list`→`retract EV-…`、`record list`→`resolve R-…`、`task reports`→`report-show RP-…`，每处一次多余往返 → 响应直接带 id 或 `--latest` 选择器，**省 1/次**。
   - **结束仪式**：`finish` + `report-save` + `worktree remove` 三次 → 合并为 `finish` 一条，**省 2/任务**。
3. **建议顺序**：D5 参数前置校验 → I1 幂等重放 → E2 证据实质 → D2/D3 读路径 → I3/E1 closing + 派生 done → D1 finish 合并 → E4 gate 绑证据 → N1 删 decide。
4. **错误率排序（与成本排序分开）**：done 关闭 > evidence 实质 > 顺序/自批 > 状态写入 > 交接报告 > 选任务。核心判断：**错误会迁移到机器不检查的地方**；gate 已是最硬的一层，失败集中在**gate 之前**（done 可单方面写）与 **gate 之中**（`--by` 自报）。
5. **三个已核实的文档/实现缺陷**：
   - `SPEC.md:297` 与 `README.md:424` 仍写 `task decide --decision accept`，但代码里没有该子命令（`unknown task subcommand 'decide'`），且 `in_progress→done` 已被允许。照 SPEC 走的 Agent 会调到不存在的命令。
   - `evidence add --uri manual` 实测产生 `sha256: null` 且 `verdict: pass` 被接受——证据是形式而非实质；测试自身也这样用（`test/field-defects.test.mjs`）。
   - CLI 自身的子命令清单过期：`task nope` 的报错只列 `list|claim|report`，实际有 14 个子命令。
