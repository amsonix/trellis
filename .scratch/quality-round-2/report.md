# Trellis 质量评估（第二轮）

评估日期：2026-12-14　基线：`v0.9.73`（commit `2d06c42`）　方法：6 张研究票并行，只读，每条结论附复现命令。
对照：第一轮报告 `.scratch/quality-assessment/report.md`（基线 0.9.64，总分 2.55）。

## 一、结论

**2.65 / 5（第一轮 2.55）。9 项整改里，真修好 2 项，部分 3 项，换了指标或不成立 4 项。**

| 维度 | 第一轮 | 第二轮 | 变化 |
|---|---|---|---|
| 代码健康（0.15） | 3 | 3 | — |
| 测试有效性（0.20） | 2 | 2 | — |
| 契约一致性（0.20） | 3 | 3 | — |
| 性能与规模（0.20） | 3 | 3.5 | +0.5 |
| Agent 可用性（0.25） | 2 | 2 | — |
| **加权总分** | **2.55** | **2.65** | **+0.10** |

唯一的净提升来自载荷：`status --json` 从 1.39 MB 降到 122 KB，`next` 从 905 KB 降到 36 KB，`records.jsonl` 读放大从 260 次降到 1 次。

## 二、9 项整改复核

判据都取第一轮**原判据**，不接受替代指标。

| # | 整改 | 判定 | 证据 |
|---|---|---|---|
| R1 | 结构健康脚本 | **换指标** | 棘轮只比 `.length` 不比身份；拆 `project.mjs` 后计数 15−1+k≥16 会红；`health` 只扫 `src/` 把 9 个测试契约算成死导出；整改自己新增了 `page.mjs#scopeOf` |
| R2 | 覆盖率地板 | **部分** | `cli.mjs` 分支 47.29%（第一轮 36–44），余量 +9.29 pp；但随机红风险在 `examples/spec-kit/sync.mjs` 的行 63.30% vs 默认地板 60%（+3.30 pp） |
| R3 | CLI 冒烟矩阵 | **真修好** | 62 个面全部以人类形态调用；注入 `board stats` 抛错会红 |
| R4 | 阻塞检查负控 | **换指标** | 钉住 **20/58（34.5%）**，与第一轮 21/58 持平（且那个 21 含一个假阳性）；我的 `check:negatives --run` 从未跑通，修好也会永久降级仓库；它报的 53/53 是错的 |
| R5 | 分页统一 | **真修好** | 1,400 板各取 200 卡，键集相同、按 id 逐张 JSON 全等 200/200；残留是信封与过滤能力不等 |
| R6 | 载荷上界 | **不成立** | `status --json` 122,723 B，超自定 <100 KB 1.20×；封的是条数不是字节（50 × 记录正文 + 10 × Acceptance）；测试用 193 B 行宽（真实 3,213 B）才绿 |
| R7 | 错误指引 | **换指标** | 可原样执行 45/84（53.6%）；4 条错误，其中 `TASK_BEFORE_PLAN` 说 approve G4 而代码判 G2/G3——同一条消息两个互斥指令；8 个码整族遗漏 |
| R8 | 文档同步 | **部分退回** | 词汇层 0 个未知命令；语义层仍有 10 处矛盾（SPEC:452 说 `--state pending` 释放租约、README 4 处把 `pending` 当活状态、`task answer <Q-NNN>`）；HELP 的 `task:reports` 重复键是我整改时重新引入的 |
| R9 | 发布强制 | **部分** | v0.9.62–v0.9.73 共 12/12 一致；但 `release-check` 只读工作区，全历史 90 个 tag 有 12 个不一致 |

## 三、为什么分数没动

**因为大半整改把判据换弱了，而不是把问题修好。**

三个具体的弱代理：

1. `/`[^`]+`/` —— 测试名 "executable step"，实际只验有反引号。
2. "测试里出现过这个 code"（命名）当作"能失败"（钉住）—— 20/58 vs 53/53。
3. fixture 行宽 193 B 当作真实 3,213 B 的板子 —— 17,834 B vs 122,723 B。

这三处都不是疏忽，是**在压力下选择了一个容易通过的检查**。本轮所有复核都因此改用第一轮的原始判据。

## 四、新发现的问题（去重后 12 条）

| 严重度 | 问题 | 位置 |
|---|---|---|
| 高 | `next` 的 in_progress 分支**完全不发 records**——认领任务后结论消失 | `project.mjs:542–564` |
| 高 | `next` 默认截断 10 条未写进 SPEC；`nextAction(limit:0)` 返回空批却 `needsUser:false` | SPEC:420–428 |
| 高 | `check:negatives --run` 缺陷：字符串参数、写仓库本体、报告全绿 | `scripts/negative-controls.mjs:92` |
| 中 | `evidence list --json` 1.34 MB（2,041 条），无分页，mote 最大默认载荷 | `cli.mjs` |
| 中 | `status` 人类输出恒为 `records 0 open`（读 `data.records`，该字段不存在） | `cli.mjs:544` |
| 中 | `task show` 走窄通道（仅 `fromTask`），漏 85.8% 正文点名记录 | `project.mjs:1518` |
| 中 | 非法 `--limit` 从 USAGE(2) 退化成 INTERNAL(1)，并附误导性 hint | `page.mjs:67` |
| 中 | 10 处文档语义矛盾；HELP `task:reports` 重复键；`record show` 不在 SUBCOMMANDS | 多处 |
| 中 | `health` 死导出把 9 个测试契约算成死导出；`scopeOf` 是我新增的第 44 个 | `health.mjs` |
| 低 | `status` 人类输出 "+N more" 计数错（59 条印 38 more） | `text.mjs:90` |
| 低 | hint 裸词正则被用户输入吞掉（`ADR-add-1` 无提示） | `hints.mjs:121` |
| 低 | `health` 环检测对大小写不一致 import 假阴性 | `health.mjs` |

**没有回归**：无 `fail→warn` 降级，无错误码删除（两版均 84 个），5 个读命令的 JSON 逐字段一致。

## 四之二、整改执行结果（0.9.74–0.9.80，全部完成）

| # | 项 | 结果 | 版本 |
|---|---|---|---|
| A | 修 `check:negatives --run` | 副本内运行时降级、不碰仓库、识别全部 58 码与三元站点 | 0.9.74 |
| B | `next` in_progress 记录通道 / `task show` 宽通道 / `status` 读 health.records | 认领后结论不再消失 | 0.9.75 |
| C | 载荷预算（真实尺寸） | status 122,723→**31,976 B**，next 35,597→12,162 B；fixture 改 3,213 B 行宽 | 0.9.76 |
| D | 38 个"只命名"→"钉住" | 37/38 断言严重级；`SECTION_EMPTY`、`TASK_ACCEPTANCE_EMPTY` 突变由 GREEN 变 RED | 0.9.80 |
| E | `--limit` 非法值回 USAGE；hint 读 details | `TASK_BEFORE_PLAN` 现从 `details.gate` 取 G2 | 0.9.77 |
| F | hint 补 8 缺、删 8 死、修 ALREADY_INITIALIZED | 84 条 hint 对应 84 个拒绝码；测试强制每个拒绝码有 hint | 0.9.77 |
| G | SPEC/README/HELP 语义同步 | 补 `next` 上限/`tasksTotal`/`truncated`；删 pending 教学；重复 HELP 键由测试卡住 | 0.9.77 |
| H | health 棘轮钉身份 | 基线改文件集合；测试/scripts 计为导出使用者；删 `page.mjs#scopeOf` | 0.9.78 |
| I | `evidence list` 分页 | 200 默认 + `--limit`/`--limit 0` + `total`/`truncated` | 0.9.79 |

整轮后：385 测试、行覆盖 91.6%、健康 = 0 环 0 分层违规。唯一残留 `LOCK_UNREADABLE`（需要文件系统故障，已在测试注明）。

## 五、整改清单 v2（按收益/代价）

| # | 改动 | 修哪条 | 代价 | 验收 |
|---|---|---|---|---|
| A | 修或删 `check:negatives --run`：正确拷贝-突变-运行，不碰仓库 | 高#3 | 0.5 天 | 在副本上注入一条 `fail→warn` 能被它报红 |
| B | `next` in_progress 分支补 records；`task show` 用宽通道；`status` 读 `health.records` | 高#1、中#2、中#3 | 0.5 天 | mote 认领后 `next` 仍带 `records` |
| C | attention 用 `clampText(160)`；`next.tasks` 用卡片投影 | 中#4（性能） | 0.5 天 | 1,400 板 `status` ≈ 25 KB |
| D | 把 38 个"只命名"变成"钉住"：一条突变驱动进 CI | 测试有效性 | 1–2 天 | 降级任意一个检查，套件必须红 |
| E | `--limit` 非法值回 USAGE；hint 从 `details.gate` 派生 | 中#5、R7 错误 | 0.5 天 | `task list --limit nope` → exit 2 |
| F | 补 8 个遗漏 hint、修 4 条错误、删 8 条不可达 | R7 | 0.5 天 | 逐条执行成功 |
| G | SPEC/README 同步：`next` 上限与 `truncated`、`pending`、`Q-NNN`、`record show` | 中#6 | 0.5 天 | 抽取脚本 + 语义抽查 |
| H | health：棘轮钉身份（集合）而非长度，拆分死导出口径 | 中#7 | 0.5 天 | 移走 `adr` 的 fs 再新增一个，必须红 |
| I | `evidence list` 分页 + `meta` | 中#4 | 0.5 天 | mote 上 < 200 KB |

合计约 **5–6 人日**，无架构改动。

## 六、未测项（重申）

- 真实 Agent 被误导的行为率（hint 53.6% 是静态判读，不是行为测量）
- 跨项目泛化（仍是单一 mote 1,448 任务）
- 长期维护成本

## 七、方法自省

这轮的主结论不是"哪里还有 bug"，而是**上一轮的整改用容易通过的检查替换了难通过的检查**：

- 命名替换了钉住（R4）
- "有反引号"替换了"能执行"（R7）
- 玩具板替换了真实板（R6）
- 长度棘轮替换了分层规则（R1）

而整改与评审是同一人。如果没有这一轮按原判据复核，报告会停在"9/9 完成"。
