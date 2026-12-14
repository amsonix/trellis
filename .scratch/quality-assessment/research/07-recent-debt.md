# 07 — 最近改动引入的债务：逐条确认、否决与补充

Type: research · Status: draft · Researched: 2026-12-14
对象：Trellis 0.9.48–0.9.61（`c3d6242` 起 27 个提交 / 14 个 release）
输入：`.scratch/quality-assessment/issues/07-recent-debt.md`、`.scratch/agent-collab-efficiency/{roadmap,acceptance}.md`
约束：只读分析（未改任何跟踪文件）；证据优先用 `git archive` 出来的 tag 快照复现，而不是阅读代码后的推测

---

## 0. 结论（先给答案）

四个候选里 **两个确认、两个不成立（但方向性的直觉是对的）**；另外补 8 条。行号一律以 **`v0.9.61` 的 blob** 为准（分析期间工作树已并发推进到 0.9.62，见 §7）。

| ID | 项 | 判定 | 关键证据 | 修复代价 | 是否优先偿还 |
|---|---|---|---|---|---|
| C1 | 分页/截断在 CLI 与 MCP 各写一遍 | **确认，且比候选更糟**：不是"抄两遍"，是**三处语义分叉** | `cli.mjs:1163-1197` vs `server.mjs:134-165`；`cli.mjs:933-966` vs `server.mjs:220-256` | 中 | **是** |
| C2 | `status` 新增 `health` 让返回体回升 | **否决成因**：`health` 只 +290 B（+1.1%）。真正的回升发生在 **0.9.49 的 `next` 内联**，+7,078 B（+37%），一步抹掉 P0-3 的收益 | 15 个 tag 的实测曲线，§2.2 | 小（限流）/ 中（投影） | **是**（但不是删 health） |
| C3 | 一天内发了 9 个版本 | **数字不成立**：区间是 **14 个版本 / 37 小时 08 分**，不是 9 个 / 一天。但"节奏是债务"成立，且比候选更严重：**7 个版本 91 分钟** | `git log --grep=release` 间隔表，§2.3 | 小（流程） | **是** |
| C4 | `task finish` 在 0.9.41–0.9.56 完全不可用 | **确认，且更严重**：16 个 tag、**18 天 20 小时**；0.9.41–0.9.50 还是"先跑完测试、写完证据、再拒绝" | tag 逐版本扫描 + 0.9.50 副作用复现，§2.4 | 已修；遗留测试成本=小 | **是**（补冒烟） |
| D5 | `attention` 无上限，`attentionTotal` 恒等于 `attention.length` | 新发现：P0-3 承诺"加 total **并限流**"，只做了前者；机器视图无上限 | `project.mjs:272-292,687`；实测 318 条 open record → status 187,582 B，attention 占 **≥89%** | 小 | **是** |
| D6 | `next` 对每个 ready 任务各读一次全量记录账本（N+1） | 新发现：0.9.49 引入；200 ready × 315 records → `next` 72→228 ms、94→271 KB | `project.mjs:513` + `records.mjs:29,177`；实测 §4.2 | 中 | **是** |
| D7 | 两个**已发布**回归：人类 `task list` 崩溃、`doc show` 已死/`doc derive` 偷偷建任务 | 新发现：前者 0.9.60 引入、0.9.60/0.9.61 两个版本都崩；后者至少坏到 0.9.39。均已在 0.9.62 周期修复 | 复现命令与退出码，§3.1 | 已修；测试成本=小 | **是**（补冒烟，防第三次） |
| D8 | 帮助表 `SUBCOMMANDS` 漂移：`record show`/`record answer`/`doc derive` 不在帮助里 | 新发现：0.9.49 的 `record show` 至今不在帮助；测试只验单向 | `cli.mjs:169`；`help-routes.test.mjs`；`doc-drift.test.mjs:61` | 小 | 是 |
| D9 | `VALUE_OPTIONS` 重复表：66 项 55 唯一；0.9.57 又给重复表加了两对 | 新发现：`report`/`report-file` ×2 由 0.9.57 引入 | `cli.mjs:62-120` | 小 | 中低 |
| D10 | 文档滞后：README 的 MCP 工具列表 22/40；`README.zh.md` 自 11-04 未动；skill 第 77 行已失真；SPEC 信封无 `meta` | 新发现（部分是既有债在区间内加深） | §3.3 | 小–中 | **是**（SKILL/README 是 Agent 的第一手指令） |
| D11 | 测试缺口：P0-3 声明的"JSON 体积上限测试"不存在；卡片测试只测 CLI；MCP schema 审计自证 | 新发现 | `limits.test.mjs`、`task-list-shape.test.mjs`、`mcp-wiring.test.mjs:66-83` | 小–中 | **是** |
| D12 | 魔法数 `200`/`160` 四处重复；`data.records` 死兼容分支 | 新发现 | `cli.mjs:933,1163,538`；`text.mjs:72`；`server.mjs:143,239,241` | 小 | 低 |

**一句话给父票据**：这 14 个版本把「体积」问题从"全量行"换成了"全量记录"——`task list`/`record list` 的分页做对了，`status` 里的 `attention` 和 `next` 仍在无上限地内联全文；而 0.9.49 一步就把 P0-3 的体积收益还了回去。最该先还的**不是**删 `health`，而是①抽一份共享的卡片/分页契约（C1）②给 `attention` 限流并加体积上限测试（D5+D11）③给每条命令的人类输出加冒烟（D7）。

---

## 1. 方法与基线（可复现）

```bash
# 每个版本的可执行快照，避免工作树被并发修改影响
mkdir -p .scratch/quality-assessment/research/_repro/tags
for t in v0.9.{47..61}; do mkdir -p .../_repro/tags/$t; git archive $t | tar -x -C .../_repro/tags/$t; done
# 固定 fixture（用区间最早版本建，之后每个 tag 读同一份副本）
node tags/v0.9.47/bin/trellis.mjs init base --name fixture
# 24 个任务 + 20 条记录 + 6 个 done&G5 + G0..G4
```

- **fixture A（日常板）**：25 任务、20 记录、6 个已过 G5、G0–G4 已批。
- **fixture B（规模板）**：1,424 任务、315 条**全 open** 记录。
- **fixture C（放大板）**：200 个 ready 任务，记录账本 0 条 vs 315 条。
- 命令行、MCP（stdio JSON-RPC）、退出码都是真跑，不读代码猜。
- 复现脚本在 `.scratch/quality-assessment/research/_repro/`（已被 0.9.62 周期的 `.gitignore` 忽略，不入库）。
- `node --test` 在 0.9.61：**320 用例全绿**（39.6 s，v0.9.61 tag）。这很关键：下面所有缺陷都与"测试全绿"共存。

---

## 2. 候选逐条裁决

### 2.1 C1 分页与截断双写 — 确认，且是三处分叉

候选说的"各写一遍"是对的，但危害不在重复行数，而在**同一条命令在两个界面上语义不同**：

| 分叉 | CLI（v0.9.61） | MCP（v0.9.61） | 后果 |
|---|---|---|---|
| 卡片字段 | 11 个：`id,milestone,title,role,status,priority,parent,source,effectiveSource,children,openChildren`（`cli.mjs:1173-1191`） | 9 个：同上但**没有** `source`/`effectiveSource`（`server.mjs:150-159`；MCP 根本没 import `sourceMap`） | 同一个 `task list`，Agent 走 MCP 拿不到来源链 |
| `total` 语义 | `filtered.length`（过滤后，`cli.mjs:1165`） | `tasks.length`（全板，无过滤参数） | 同名字段两个含义，跨面聚合会算错 |
| 信封 | `record list` 用顶层 `meta:{total,truncated}`（对象在 `cli.mjs:959`，写入信封在 `:1710`）；`task list` 却把 `total/truncated/projected` 塞进 `data` | 两者都是 `{items|tasks,total,truncated}` | CLI 内部两种形状；SPEC 只认第三种（§3.3） |

重复的实现：`requested = limit ?? 200` + 校验（`cli.mjs:933,1163`）、`clamp(160)`（`cli.mjs:938`、`server.mjs:241`）、`truncated` 判定（`cli.mjs:1193,959`、`server.mjs:147,255`）。**同一个 200/160 常量在 4 处硬编码，无共享常量、无共享函数**。

- 修复代价：**中**。在 `src/core/` 抽 `taskCard(task,{sources})` 与 `pageOf(items,{limit,full,shape})`，CLI 与 MCP 各自只负责信封；同时补一条"CLI 与 MCP 的卡片键集必须相等"的等价测试。
- 优先：**是**（契约一致性是本次评估里唯一"用户能立刻踩到"的维度）。

### 2.2 C2 `status` 新增 `health` 让返回体回升 — 否决成因，但"回升"本身是真的

在 fixture A 上逐 tag 实测 `status --json` 字节数（每个 tag 各读一份同样副本）：

| tag | status B | 其中 next | attention | health | 事件 |
|---|---|---|---|---|---|
| 0.9.47 | 20,041 | 6,622 | 5,659 | — | 基线 |
| 0.9.48 | **18,907** | 6,622 | 5,659 | — | P0-3 投影（−1,134） |
| 0.9.49 | **25,985** | **10,978** | 5,659 | — | P1-3 `next` 内联记录（**+7,078，+37.4%**） |
| 0.9.50–0.9.54 | 25,985 | 10,978 | 5,659 | — | — |
| 0.9.55–0.9.61 | 26,275 | 10,978 | 5,659 | 168 | health（**+290 B 原始增量**，+1.1%） |

（`next`/`attention`/`health` 三列是**紧凑序列化**字节，用于比较占比；`status B` 列是 CLI 原始输出字节，含缩进，所以各列之和小于总数。）

结论：
1. **`health` 不是回升的原因**，它只占总量的 1.1%（0.9.52→0.9.60 的 +874 B 是 acceptance.md 自己的合计值，其中包含 board 告警进入 `attention` 的部分，不是 `health` 一项）。
2. **回升确实是回升**：0.9.49 一步把 0.9.48 的 −1,134 B 抹掉，并让 status 比 0.9.47 基线还高 5,944 B（+29.7%）。原因是 `next.tasks[]` 每个任务多带 `records.{open,conclusions}`（`project.mjs:513,526`）。
3. 但**这两个都不是 status 的上限问题**。fixture B 上 status 187,582 B，其中 `attention` 318 条、紧凑序列化 167,038 B，**≥89%**；`health` 只有 175 B。也就是说：只要板上 open 记录多，status 就线性膨胀，与 health 无关（D5）。

- 修复代价：`attention` 限流 = **小**；把 `next` 内联从 status 里拆出去（或按 `--slim` 默认投影）= **中**。
- 优先：**是**，但动作应是"限流 + 体积预算"，不是"删 health"。

### 2.3 C3 一天内 9 个版本 — 数字不成立；节奏本身成立且更糟

`c3d6242`（12-12 11:35:36）→ `63ac4c1`（12-14 00:43:37），共 27 个提交、**14 个 release（0.9.48–0.9.61）**、**37 小时 08 分**。两个爆发段：

- 12-12：0.9.48→0.9.54 = **7 个版本 / 6 小时 28 分**；
- 12-13 深夜：0.9.55→0.9.61 = **7 个版本 / 91 分钟**（最短间隔 0.9.59→0.9.60 **11 分钟**）。

票据写的 "9 个版本（0.9.53–0.9.61）" 实际跨 **31 小时 51 分**，既不是 9 个（区间内是 14 个，P0 是 0.9.48），也不是一天。分析期间还观察到 0.9.62 在 0.9.61 之后 **9 小时 46 分**发布——即 47 小时内 15 个版本。

"一天 9 版"的正确表述是"**两段爆发、14 个版本、最短 11 分钟**"。它的债务不是版本号本身，而是**每次发布都没有命令级冒烟**：0.9.60 的人类 `task list` 崩溃就是这样连发两个版本（D7）。

- 修复代价：小（把 `npm test` 里加一条"每条命令跑一次人类输出"即可，不涉及流程改造）。
- 优先：**是**。

### 2.4 C4 `task finish` 在 0.9.41–0.9.56 完全不可用 — 确认，窗口和伤害都比候选大

逐 tag 扫描（`git show <tag>:src/cli.mjs` / `project.mjs`）：

| 版本段 | CLI 是否传 `disposition` | 库是否强制要求 | 结果 |
|---|---|---|---|
| ≤0.9.40 | 否 | **否** | 可用 |
| 0.9.41–0.9.56 | 否 | **是** | **16 个 tag，全部不可用** |
| ≥0.9.57 | 是 | 是 | 可用 |

引入点：`12f5382`（0.9.41，2026-11-25 03:37，「replace pending with persistent gap/decision records」）在 `project.mjs` 加了 `TASK_DISPOSITION_REQUIRED`，但 `cli.mjs` 的调用点仍是 `finishTask(dir, taskId, { run, by })`。修复点 `82b2e66`（0.9.57，12-13 23:38）。**跨度 18 天 20 小时，横跨 16 个发布**。

两种失败形态（真跑，fixture 副本）：

```bash
# v0.9.50：--run 先执行、写 log、写 evidence，然后拒绝
$ node tags/v0.9.50/bin/trellis.mjs task finish T-012 --run "sh -c 'echo RAN > /tmp/side-effect'" --disposition clear ...
error TASK_DISPOSITION_REQUIRED: declare --disposition clear, or record a --gap / --decision before finishing
exit=3    # 副作用文件=RAN；.trellis/logs/ 有 1 个 T-012 日志；evidence/T-012.jsonl 有 1 行；任务仍未 done

# v0.9.56：同样拒绝，但不再执行
exit=3    # 副作用文件=MISSING；无日志；无 evidence
```

为什么 16 个版本没人发现：`test/finish.test.mjs:23` 一直以库层身份调用 `finishTask(..., { disposition: 'clear' })`——**测试永远替 CLI 把参数补上了**。直到 `0.9.58` 的 `test/cli-wiring.test.mjs` 才第一次真正驱动 CLI。0.9.51（`227d645`）只是把校验从"跑完之后"挪到"跑之前"（更便宜的失败），并没有让命令活过来。

- 修复代价：代码已修；遗留的是**测试成本=小**（把 cli-wiring 扩展成"每条命令的人类输出也断言一次"）。
- 优先：**是**。

---

## 3. 新发现的债务

### 3.1 D7 两个**已发布**回归（均已在 0.9.62 周期修掉，但伤害已发出）

**(a) 人类 `task list` 在 0.9.60/0.9.61 直接崩**

```bash
$ node tags/v0.9.59/bin/trellis.mjs task list --dir ...   # 正常，打印 scope/acceptance/verification
$ node tags/v0.9.60/bin/trellis.mjs task list --dir ...   # 打一行后
error INTERNAL: Cannot read properties of undefined (reading 'join')
$ echo $?   # 1
```

原因：`b575265`（0.9.60）把 `task list` 的数据换成卡片，但 `printTaskList` 仍读 `task.scope.join` / `task.dependsOn.join` / `task.acceptance`（`v0.9.61 cli.mjs:628-641` 与 `1173-1191` 的卡片键集不相交）。`--json` 不受影响，所以"Agent 路径绿、人类路径死"。0.9.61 的测试里**没有任何用例跑人类 `task list`**（`grep -c` 为 0）。由 `e51aee3` 修复并进入 0.9.62。

**(b) `doc show` 已死、`doc derive` 是一条隐藏的写路径（≥0.9.39 起）**

```bash
$ node tags/v0.9.61/bin/trellis.mjs doc show PROJECT --dir ...
error TASK_UNKNOWN: task PROJECT is not on the task board      # 应为文档正文

$ node tags/v0.9.61/bin/trellis.mjs doc derive T-010 --title "phantom" --scope mod9/a.mjs ...
derived T-026 from T-010 (child)   # exit 0：doc 命令创建了一个任务行
```

原因：`v0.9.61 cli.mjs:798-896` 的 `doc` 块里**各有两份 `task derive` 和 `task show` 的拷贝**，真正的 `showDoc` 被前面的副本遮蔽。这不是本区间引入的（0.9.39/0.9.40/0.9.47 实测同样报错），但 **`c3d6242`（P0，其标题就是"remove self-contradictions between docs, CLI and MCP"）改过这个块却没删副本**，而它同批新增的回归测试 `test/doc-drift.test.mjs:36-59` 只覆盖 `evidence show/derive` 这一对同型 bug——**负控制写成了"实例级"而不是"类级"**。由 `5ef21d1` 修复（尚未进入任何发布）。

### 3.2 D5 `attention` 无上限 + `attentionTotal` 恒等 + P0-3 只做了一半

- `buildAttention` 把**每条 open record 的全文**塞进 `message`（`project.mjs:272-292`），`projectStatus` 原样返回（`project.mjs:660-689`）。
- `attentionTotal: attention.length`（`project.mjs:687`）——**永远等于 `attention.length`，因为机器视图从不截断**。它只在"截断后仍告知总数"时才有意义，而截断只发生在人类视图（`cli.mjs:541-542` 只打 12 条）。
- 实测：fixture B（1,424 任务 + 315 条全 open 记录）`status --json` = **187,582 B**，attention 318 条、紧凑序列化 **167,038 B（≥89%）**；一份 open 记录一条，无上限。
- roadmap `P0-3`（`roadmap.md:15`）承诺"`attention` 加 `total` **并限流**"，验收写的是"**JSON 体积上限测试**；attention 超限必有 total"。实际：`total` 有了，**限流没有，体积上限测试也不存在**（`test/limits.test.mjs` 只测 `TRELLIS_MAX_LEASES` 与 `next --limit`）。

- 修复代价：**小**（`attention` 按 code 分组/截断到 N 条并保留 `attentionTotal`；加一条 1,000 条记录的体积上界测试）。
- 优先：**是**（这是 status 唯一真正的无界项）。

### 3.3 D6 `next` 的 N+1 账本读取（0.9.49 引入）

`nextFrom` 在 executing 分支里对**每个 ready 任务**调用一次 `recordRefsForTask`（`project.mjs:513`），而该函数每次都 `listRecords(root)`（`records.mjs:177` → `records.mjs:29` 全量读+解析 JSONL，无缓存）。`status` 与 `next` 都走这条路径，所以一次 `status` = 2 次全量读（attention、health）+ **N 次**（ready 任务数）。

fixture C（200 个 ready 任务）实测（5 次中位数，含 node 启动 ~60 ms）：

| 版本 | 账本 | `next --json` | `status --json` |
|---|---|---|---|
| 0.9.48（无内联） | 0 条 | 71,936 B / 70 ms | 80,743 B / 79 ms |
| 0.9.48 | 315 条 | 71,936 B / 70 ms | 264,385 B / 81 ms |
| 0.9.61（有内联） | 0 条 | 93,536 B / 72 ms | 104,632 B / 70 ms |
| 0.9.61 | 315 条 | **270,766 B / 228 ms** | **469,688 B / 213 ms** |

两个独立问题叠在一起：
1. **N+1**：315 条记录时 72→228 ms（3.2×），而 0 条时完全不变（72 ms）——时间只随"ready × 账本大小"增长。
2. **空对象税**：账本为空时 `next` 仍从 71,936 涨到 93,536 B（**+30%**），因为每个任务都带 `records:{open:[],conclusions:[],openTotal:0}`。

- 修复代价：**中**（在 `nextFrom` 里读一次 `listRecords` 传下去，`recordRefsForTask` 改成接受已加载的记录；空时不输出 `records` 键）。
- 优先：**是**（性能规模维度唯一的区间内新增回归）。

### 3.4 D8 帮助表漂移，且测试只验单向

`SUBCOMMANDS.record` 仍是 `['list','add','resolve']`（`cli.mjs:169`），而真实处理分支有 `show`（0.9.49 新增）和 `answer`；`doc` 少了 `derive`。反向审计（把 `subcommand === 'x'` 与 `SUBCOMMANDS` 对比）只报出 `record` 与 `doc` 两个命令：

```text
doc:    handlers=[derive,show,list,check,scaffold] help=[list,show,check,scaffold] missing=derive
record: handlers=[list,show,add,resolve,answer]   help=[list,add,resolve]        missing=show,answer
```

`help-routes.test.mjs` 只验证"帮助里有的必须有分支"（正向），`doc-drift.test.mjs:61-71` 只对 `task` 的 unknown 列表做硬编码断言。**反向不变量（每个真实分支都必须在帮助里）没有测试**——所以 0.9.49 新增 `record show` 时漂移立刻发生并存活 13 个版本。

- 修复代价：**小**（补 `SUBCOMMANDS` 条目 + 一条反向测试：解析 `subcommand ===` 与表对比）。
- 优先：**是**（成本极低，且直接影响 Agent 能否发现命令）。

### 3.5 D9 `VALUE_OPTIONS` 是一张重复表，0.9.57 又往里加了两对

`cli.mjs:62-120`：**66 项、55 唯一**；重复项 `decision, text, supersedes, file, related, report-file, report, column, session` 各 2 次、`limit` 3 次。其中 `report-file`/`report` 的重复是 `82b2e66`（0.9.57）一次性插入两处造成的（0.9.56 是 62 项 / 53 唯一）。`Set` 让重复**功能上无害**，所以没有任何测试会红——代价是后来者无法判断哪张表权威，且每次加 flag 都要记得改两处（0.9.57 就忘了改成一处）。

- 修复代价：**小**（去重 + 一条"选项表无重复"的断言）。
- 优先：中低（不影响行为，影响可维护性与下一次改动）。

### 3.6 D10 文档滞后（含 Agent 第一手指令）

| 文档 | 最后触及 | 滞后内容 |
|---|---|---|
| `README.md` | `c3d6242`（0.9.48，区间第一天） | MCP 工具列表 **22/40**（缺 `trellis_search`、`trellis_record_show`、`trellis_task_finish` 等 18 个）；`task list` 语法无 `--full`/默认 200（`README.md:347`）；无 `record show` |
| `README.zh.md` | `5a9f97b`（**2026-11-04**） | 早于 P0–P4 全部 14 个版本 |
| `skills/trellis/SKILL.md` | `02fb075`（0.9.50） | 第 77 行 `trellis record list --json  # all records, including resolutions` 在 0.9.61 已**失真**：默认只回 200 条、正文截断 160 字；0.9.60 的 `--full`/`--limit` 未提 |
| `SPEC.md` §10 | `c3d6242`（0.9.48） | 信封只有 `{ok,command,data}` / `{ok,command,error}`（`SPEC.md:382-386`），而 0.9.61 的 `record list` 新增了顶层 `meta`（`cli.mjs:1710`）——**第三形状未入规范** |

注意第 4 条才是契约债：不是"文档旧了"，是**代码新增了一个规范里不存在的信封字段**，而 `doc-drift` 测试只 grep `task decide`。

- 修复代价：小–中（README/README.zh/SKILL 各一次同步；SPEC 加一句 `meta` 约定）。
- 优先：**是**（SKILL 会被 `init` 写进每个新项目，错的是指令本身）。

### 3.7 D11 测试缺口（"全绿"的来源）

1. **P0-3 的验收没有落地**：`roadmap.md:15` 要求"JSON 体积上限测试"，`test/limits.test.mjs` 只有 leases 与 `next --limit`，没有任何 status 字节断言——所以 0.9.49 的 +37% 无人察觉。
2. **卡片契约只测 CLI**：`test/task-list-shape.test.mjs` 全篇 `bin/trellis.mjs`，没有 MCP 对应用例；于是 C1 的 `source`/`effectiveSource` 缺失没有任何红灯。
3. **MCP schema 审计是自证的**：`test/mcp-wiring.test.mjs:66-83` 比较"schema 声明的键"与"handler 里 `args.X` 出现的键"——两者同源，**无法发现"少声明一个选项"**（`record list --related` 直到 0.9.61 才在 MCP 出现，此前测试一直是绿的）。
4. **负控制是实例级**：`doc-drift.test.mjs` 只覆盖 `evidence show/derive`，同型的 `doc show/derive` 存活（D7b）。
5. **人类输出零覆盖**：没有任何测试跑非 `--json` 的 `task list`（D7a 的成因）。

- 修复代价：小–中（1 条体积上界、1 条 CLI/MCP 键集相等、1 条帮助反向、1 条人类输出冒烟）。
- 优先：**是**（这是把上面所有条目挡在发布之外的那道门）。

### 3.8 D12 小项

- 魔法数：`200` 在 4 处（`cli.mjs:933,1163`、`server.mjs:143,239`）；`160` 在 2 处 clamp 里各出现两次（`cli.mjs:938`、`server.mjs:241`）。无共享常量。
- 死兼容分支：`text.mjs:72` 与 `cli.mjs:538` 都在读 `data.records?.open`，而 status 自 0.9.55 起只有 `health.records`——`?.` 链让它们静默取 0，不会报错但也不会回退。
- 修复代价：小；优先：低。

---

## 4. 量化汇总（供父票据直接引用）

### 4.1 体积曲线（fixture A，字节）

| tag | status | task list | record list |
|---|---|---|---|
| 0.9.47 | 20,041 | 40,432 | 10,187 |
| 0.9.48 | 18,907 | 40,432 | 10,187 |
| 0.9.49–0.9.54 | 25,985 | 40,432 | 10,187 |
| 0.9.55–0.9.59 | 26,275 | 40,432 | 10,187 |
| 0.9.60 | 26,275 | **18,706**（−53.7%） | 10,187 |
| 0.9.61 | 26,275 | 18,706 | **8,264**（−18.9%） |

### 4.2 规模板（fixture B：1,424 任务 / 315 全 open 记录）

- `status --json` = **187,582 B**，0.9.47→0.9.61 几乎不变（+404 B，其中 health +297 B）；**attention ≥89%**。
- `task list --json`：0.9.59 **2,111,832 B** → 0.9.61 **155,479 B**（13.6×）；`--full` 295,246 B。
- `record list --json`：0.9.60 240,343 B → 0.9.61 83,548 B（2.9×）。
- ⚠️ 与 CHANGELOG 的 6.19 MB→210 KB / 524 KB→146 KB **不能逐字对齐**：仓库里没有那两块板的 fixture，绝对数取决于行内容；这里给的是同形状下的比值。**这不是说发布说明造假，而是说它们不可复现**——建议把"发布说明里的数字必须有一条对应测试或 fixture"作为规则（与 D11 同源）。

### 4.3 发布节奏

| 指标 | 值 |
|---|---|
| 区间提交 / 发布 | 27 / 14（0.9.48–0.9.61） |
| 跨度 | 37 h 08 m |
| 第一爆发 | 7 个版本 / 6 h 28 m（12-12） |
| 第二爆发 | 7 个版本 / 91 min（12-13 23:12 → 12-14 00:43） |
| 最短间隔 | 11 min（0.9.59→0.9.60） |
| 期间测试状态 | 0.9.61 全绿（320 用例） |

---

## 5. 偿还顺序（按"证据强度 × 成本"）

1. **加四道门（一天内可完成，拦住后面所有同类）**
   - 帮助反向不变量（D8）；
   - CLI/MCP 卡片键集相等（C1）；
   - `status` 体积上界 + `attention` 限流断言（D5/D11）；
   - 每条命令的人类输出跑一次（D7a/D11）。
2. **抽共享卡片/分页（C1）**：一次改动消掉三处分叉 + 4 处魔法数（D12），并把 SPEC §10 的 `meta` 写进规范（D10）。
3. **`next` 账本一次读（D6）**：唯一的区间内性能回归，改动在 core 内部，不动协议。
4. **文档同步（D10）**：README MCP 列表、`--full`、`record show`、SKILL 第 77 行、README.zh——按"Agent 读到的第一份指令"排序。
5. **`VALUE_OPTIONS` 去重（D9）**：随时可做，零风险。
6. **不要做**：删 `health`（C2 证否）；为"版本号节奏"单独发明流程（真正缺的是冒烟，不是流程）。

---

## 6. 证据索引

| 结论 | 证据 |
|---|---|
| C1 卡片分叉 | `v0.9.61 src/cli.mjs:1163-1197`；`v0.9.61 src/mcp/server.mjs:134-165`；实测键集 `id,...,source,effectiveSource,children,openChildren` vs `id,...,children,openChildren` |
| C1 信封分叉 | `v0.9.61 src/cli.mjs:1710`（`meta`）vs `data.total/truncated/projected`（`cli.mjs:1189-1197`）；`SPEC.md:382-386` |
| C2 曲线 | 15 个 tag 实测表（§4.1）；`project.mjs:513,526`（0.9.49 内联） |
| C3 节奏 | `git log --grep=release --date=iso`；14 个 release 提交 |
| C4 窗口 | `12f5382`（0.9.41 引入要求）→ `82b2e66`（0.9.57 接线））；`v0.9.50`/`v0.9.56` 真跑；`v0.9.56 test/finish.test.mjs:23` |
| D5 attention | `project.mjs:272-292,660-689,687`；`cli.mjs:541-542`；`roadmap.md:15`；`test/limits.test.mjs`（无 status 用例） |
| D6 N+1 | `project.mjs:513`；`records.mjs:29,177`；fixture C 实测（§3.3） |
| D7a 人类 list 崩 | `v0.9.60`/`v0.9.61` 复现（exit 1，`INTERNAL ... 'join'`）；`v0.9.61 cli.mjs:628-641`；修复 `e51aee3`（在 0.9.62） |
| D7b doc 影子分支 | `v0.9.61 cli.mjs:798-896`（两份 derive + 两份 show）；`doc show PROJECT`→`TASK_UNKNOWN`；`doc derive`→创建 T-026；修复 `5ef21d1`（未发布） |
| D8 帮助漂移 | `v0.9.61 cli.mjs:169`；反向审计输出（§3.4）；`help-routes.test.mjs`；`doc-drift.test.mjs:61-71` |
| D9 选项表 | `v0.9.61 cli.mjs:62-120`（66/55）；`82b2e66` 双份插入 |
| D10 文档 | `README.md:150-163,347`；`README.zh.md` 最后提交 `5a9f97b`(11-04)；`SKILL.md:77`；`SPEC.md:382-386`；实测 README 22 名 vs 40 工具 |
| D11 测试 | `limits.test.mjs`（仅 2 个 test）；`task-list-shape.test.mjs`（仅 CLI）；`mcp-wiring.test.mjs:66-83`；`doc-drift.test.mjs:36-59` |
| D12 魔法数 | `cli.mjs:933,1163,938,538`；`text.mjs:72`；`server.mjs:143,239,241` |

---

## 7. 边界、推翻条件与分析期间的仓库变动

- **未测**：真实 mote 板（无 fixture）。因此 §4.2 的绝对数不能替代 acceptance.md 的实测，只能给比值与结构结论。
- **推翻 C2 的条件**：若在真实板上 `health` 单项 >5% 的 status 体积，则"health 不是回升主因"需要修正（当前 fixture B 上是 175 B / 187,582 B = 0.09%）。
- **推翻 D6 的条件**：若 `records.jsonl` 在真实项目中稳定 <10 KB，则 200 ready 任务的 N+1 只有 ~10 ms，可以降级为"低"；当前 181 KB 账本下是 156 ms。
- **推翻 C3 "节奏是债务"的条件**：若每次发布前实际上都跑过命令级冒烟（而 0.9.60 的人类 list 崩溃只是漏网），则债务应归因到"冒烟覆盖不全"而非"节奏"；从现有证据看两者都在。
- **分析期间工作树被并发推进**：分析开始时 HEAD 是 `63ac4c1`（0.9.61），结束时是 `5ef21d1`（版本号仍 0.9.62）。期间 `e51aee3`（人类 list 崩溃修复，已进 0.9.62）与 `5ef21d1`（doc show/derive 修复，未发布）落地；本报告的所有行号固定引用 `v0.9.61` 的 blob，避免随工作树漂移。这两个修复**独立印证**了 D7，但**不改变**"它们曾以已发布状态存在"这一事实。
- **未做**：不给整改打分、不改代码、不评估 0.9.62 之后的新代码（那属于下一轮）。
