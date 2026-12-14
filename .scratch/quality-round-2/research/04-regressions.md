# 04 — 27 个版本引入的新问题：回归扫描

Type: research · Status: draft · Researched: 2026-12-14
对象：Trellis `v0.9.61` → `v0.9.73`（**12 个 release / 26 个提交**，`git rev-list --count v0.9.61..v0.9.73`；票据标题里的"27 个版本"沿用了上一轮的计数，与本区间的 tag/commit 数都不吻合，按实测的 12/26 记）
输入：`.scratch/quality-round-2/issues/04-regressions.md`
约束：只读（未改仓库文件）；行号以工作树 `2d06c42` = `v0.9.73` + 1 个文档提交为准（`git diff v0.9.73 -- src scripts test` 为空）。所有结论都用 `git archive` 出来的两个快照跑同一份 fixture 复现，不靠阅读代码推测。

---

## 结论（先给答案）

**这段 diff 没有把任何一条检查从 fail 降成 warn，也没有删掉任何错误码**（两版的具名错误码集合都是 84 个，差集为空）。真正的回归在**新做的三件事**——`next/status` 瘦身、拒绝提示（hints）、结构自检（health）——**的边界上**：它们各自把"保证"说成了一句比实现更宽的话。

**13 条新发现**（2 高 / 6 中 / 5 低；与同期票据去重后**净新增 11 条**），其中 3 条是既有契约的**回归**（R，G1–G3），10 条是新模块自带的**边界缺口**（B）：

| ID | 类型 | 严重度 | 结论 | 关键证据 |
|---|---|---|---|---|
| G1 | R | **高** | `next` 默认只返回 10 个 ready 任务，但 `SPEC.md` 的"循环契约"仍写 `next.tasks` 是运行时的**唯一候选集**，且人类输出不提示被截断 | `project.mjs:513,520,714`；实测 14→10；`SPEC.md:420-428`；`cli.mjs:579-589` |
| G2 | R | **高** | `task list`/`record list` 的非法 `--limit` 从 `USAGE`(exit 2) 降级成 `INTERNAL`(exit 1)，并附了一句误导性 hint | `page.mjs:64-69`；`cli.mjs:1650-1653`；0.9.61 vs 0.9.73 实测 |
| G3 | R | 中 | `status` 人类输出在 >50 条 attention 时报了一个**错的** "+N more"（截断后才做减法），两个渲染器都错 | `project.mjs:694-696`；`cli.mjs:548`；`text.mjs:87-90`；实测 59 条 → "38 more"（真值 47） |
| G4 | B | 中 | hints 覆盖不到 `USAGE`（207 处构造点）与 `UNAVAILABLE`（10 处），另有 7 个具名 code 无 hint → CHANGELOG 0.9.72 的"每一条拒绝都说下一步"不成立 | `hints.mjs`（无 USAGE/UNAVAILABLE 键）；实测 `doc check BOGUS`、坏表头 `task list`、`milestone status M9` |
| G5 | B | 中 | hints 只在 `ProtocolError` 构造器里生效；check 行（`ARTIFACT_UNKNOWN` 等）与被打平成 `UNAVAILABLE` 的板级错误永远拿不到 hint → 表里 8 条 hint **不可达** | `errors.mjs:5`；`tasks.mjs:85,114`；`cli.mjs:1088,1494`；`project.mjs:190` |
| G6 | B | 中 | 判断"消息是否已给动作"用的是裸词正则（`run/use/add/pass`），会被**用户输入**吞掉：`adr accept ADR-add-1` 没有提示，`ADR-999` 有 | `hints.mjs:121,126`；`test/error-hints.test.mjs:28-31`；实测两条命令 |
| G7 | B | 中 | health 的环/分层检测按字符串比路径，**大小写不一致的 import 会静默丢边**；commit `22fb94a` 的路径归一化只修了输出，没修图 | `health.mjs:20,50-52`；实测：控制组检出环，改一个字母大小写后 `cycles: []`，而 Node 仍能加载 |
| G8 | B | 中 | `paginate()` 把任何非正 limit 当作"全量"，MCP 又不校验：`trellis_task_list(limit:-5)` 静默返回整块板，绕过 200 上限 | `page.mjs:18`；`server.mjs:141,145,222,230`；实测 |
| G9 | B | 低 | `parseLimit` 用 `parseInt`：`--limit 12abc` → 12，`--limit 1e2` → 1，静默错值 | `page.mjs:66`；`cli.mjs:734`（next 同病）；实测 |
| G10 | B | 低 | `next --batch N` 之后 `truncated/tasksTotal` 描述的是 ready 池，`tasks` 已被 batch 替换，元数据自相矛盾 | `project.mjs:513-521` vs `428-432`；实测 `--batch 3` → `tasks:3, tasksTotal:14, truncated:true` |
| G11 | B | 低 | coverage gate 的豁免按 **basename**（`server.mjs`）→ 未来任何 `src/core/server.mjs` 自动免检；从未被测试加载的模块根本没有行，因此"没有模块可以更差"只对被加载的文件成立 | `coverage-gate.mjs:33,59-70`；Node 26 实测报告行只有 basename |
| G12 | B | 低 | `taskCard()` 不给 `children` 时输出 `children: [], openChildren: 0`（**假的零**而非省略）；人类 `task list` 从不显示卡片里已有的 `source/effectiveSource` | `page.mjs:27-40`；`cli.mjs:641-647`；实测 `taskCard({id,title,status})` |
| G13 | B | 低 | `health.mjs` 的 `main()` 在基线键缺失时**静默通过**（`n > undefined` 为 false），且用 `process.exit(1)` 可能丢掉管道里的输出；同一判据在测试里写成 `<=`，缺键会失败 → 两个入口不一致 | `health.mjs:119-128,145-148`；`test/health-structure.test.mjs:24`；`bin/trellis.mjs:3-5` |

> 上表是规范编号；正文按模块分组（§1 契约 → §2 错误码 → §3 hints → §4 page → §5 health），所以正文里编号不完全递增。
>
> **与同期票据的重叠**（去重后净新增 **11 条**）：G4 的一部分与 `03-hints-docs-release.md` §a.2（76/84）重叠，本文补的是 `USAGE`（207 处构造点）/`UNAVAILABLE`（10 处）这两个**不是"refusal code"但确实是用户可见拒绝**的 code；G5 与 03 §a.3（8 条死 hint）是同一发现，本文补的是"为什么不可达"（check 行 + 打平 code）。G1–G3、G6–G13 与 03/05/06 无重叠；其中 **G6 是机制级新发现**（提示是否出现取决于用户输入的拼写），03 只评了 hint 文本本身的质量。

**给父票据的一句话**：这 12 个版本把"未声明的破坏性变化"从 JSON 契约挪到了**协议文本和人类界面**——机器可读的那四个面（`task list`/`record list`/`task show`/`brief`/`report`）逐字段与 0.9.61 完全一致，被破坏的是 `next` 的"唯一候选集"承诺和"拒绝一定告诉我下一步"的新承诺。

---

## 0. 方法与固定 fixture（可复现）

```bash
mkdir -p /tmp/t61 /tmp/t73
git archive v0.9.61 | tar -x -C /tmp/t61
git archive v0.9.73 | tar -x -C /tmp/t73

# fixture：0.9.73 init，14 个任务（T-001 + 12 个 ready）、2 条记录、G0–G4 已批
node /tmp/t73/bin/trellis.mjs init /tmp/base
for i in $(seq 1 12); do
  node /tmp/t73/bin/trellis.mjs task add --title "task number $i" --scope "lib/m$i" \
    --acceptance "acc $i" --verification "ver $i" --by executor:me --dir /tmp/base
done
for g in G0 G1 G2 G3 G4; do node /tmp/t73/bin/trellis.mjs gate $g --approve --by human:me --dir /tmp/base; done
node /tmp/t73/bin/trellis.mjs record add --kind gap --text "ci is red on main" --from T-001 --by human:me --dir /tmp/base

cp -r /tmp/base /tmp/a61 && cp -r /tmp/base /tmp/a73     # 同一份状态，各跑一个版本
```

- **读取面**：`status --json`、`next --json`、`task list --json`、`record list --json`、`task list --full --json`、`task show T-001 --json`、`brief --json`、`report --json`，逐字段深度对比（键、类型、数组长度）。
- **规模面**：`/tmp/many` = `/tmp/a73` + 55 条额外 open record（共 59 条 attention 源）。
- **破坏面**：`/tmp/broke` = 把 `TASKS.md` 的 `Milestone` 列改名成 `Ms`。
- **单测面**：`scripts/health.mjs` 的 `analyze(base)` 直接对 `/tmp/healthtry`（`src/` 副本）跑，验证检测器的判定，不改仓库。

---

## 1. 输出契约：0.9.61 vs 0.9.73（实测逐字段）

`node /tmp/kdiff.mjs out_61_X.json out_73_X.json`（脚本见附录 A）：

| 面 | 差异 |
|---|---|
| `task list --json` | **无差异**（含卡片字段 `source`/`effectiveSource`） |
| `task list --full --json` | **无差异** |
| `record list --json` | **无差异**（`textTruncated` 语义等价：旧式 `len>160`，新式 `text !== record.text`，仅在"截断后恰好等于原文"时不同，而那意味着没丢信息） |
| `task show` / `brief` / `report` | **无差异** |
| `next --json` | `tasks[]` **14 → 10**；新增 `tasksTotal`、`truncated` |
| `status --json` | 新增 `attentionTruncated`；`attention[]` 上限 50；内嵌 `next.tasks[]` 同样 14 → 10 |

结论：**机器可读契约的变化只有被 CHANGELOG 0.9.69 声明的那两条**（10 条任务上限、50 条 attention 上限 + 两个新字段），并且 `record list` 的 `total` 语义在 CLI 侧本来就已经是对的。**没有发现"字段被移除而调用方仍在用"**。

### G1（高）`next` 的 10 条上限没有同步进 SPEC，而且人类界面不说被截断

```text
$ node /tmp/t61/bin/trellis.mjs next --dir /tmp/a61   # ... 14 行
  T-014 task number 12 (executor)
$ node /tmp/t73/bin/trellis.mjs next --dir /tmp/a73   # ... 10 行，无任何 footer
  T-010 task number 8 (executor)
```

- 上限来自 `src/core/project.mjs:513`（`ready.slice(0, limit ?? NEXT_TASK_CAP)`）与 `:714`（`NEXT_TASK_CAP = 10`），`active` 分支同款（`:544`）。
- `SPEC.md:420-428` 仍是原文：`next` 是循环契约，`kind:"tasks"` 时 `tasks` 数组是运行时**唯一**候选集（"The `tasks` array is the only candidate set for a runtime"）。`SPEC.md` / `README.md` 里 `truncated`、`tasksTotal` **零出现**（`grep -rn "tasksTotal\|truncated" SPEC.md README.md` 无结果）。
- 人类输出 `printNext`（`src/cli.mjs:579-589`）只遍历 `data.tasks`，没有 `truncated` 分支；对比同一次重构里 `task list` 是**有** footer 的（`cli.mjs:653`：`(N of M; --limit 0 for all, --full for detail)`）。同一批改动，一个说了、一个没说。
- 逃生口是存在的：`next --limit 100` → `tasks:14, tasksTotal:14, truncated:false`（实测）。所以这不是"数据丢了"，是"**契约文本与人类界面都还在按旧的'全量'承诺说话**"。
- 同一个 `slice(0, limit)` 还有一个更硬的洞：`nextAction(…, { limit: 0 })` 返回 `kind:"tasks"`、**`tasks: []`**、`tasksTotal: 14`、`truncated: true`、**`needsUser: false`、`reason: null`**（实测）。按 SPEC 的循环契约，"`kind:"tasks"` + `needsUser:false`"意味着"有一批可以直接跑"，而这里是一个空批且没有任何停止理由。MCP 的 `trellis_next.limit` schema 写的是 `minimum: 1`（`server.mjs:86`），但服务端不校验——把 `0` 传进来的客户端会得到一个"没有工作"的假信号，而板上还有 14 个 ready 任务。

### G3（中，G2 见 §2）`status` 的 "+N more" 在 >50 条 attention 时是错的

```text
$ node /tmp/t73/bin/trellis.mjs status --dir /tmp/many --json | jq '.data|{attention:.attention|length,attentionTotal,attentionTruncated}'
{ "attention": 50, "attentionTotal": 59, "attentionTruncated": true }

$ node /tmp/t73/bin/trellis.mjs status --dir /tmp/many | sed -n '/Attention:/,/Next:/p' | tail -2
  - [GAP_OPEN] R-012 (gap) from project: gap number 10
  ... 38 more                     # ← 真值是 59-12 = 47
$ node /tmp/t73/bin/trellis.mjs status --dir /tmp/many --panel | grep attention | tail -1
│ attention: +47 more             # ← 真值是 59-3 = 56
```

- `project.mjs:694` 先把 `attention` 截到 50，`:695` 才记 `attentionTotal`；两个渲染器都用**截断后的数组长度**做减法：`cli.mjs:548`（`data.attention.length - 12`）与 `text.mjs:90`（`attention.length - 3`）。
- 这不是"没告诉你有多少"（`attentionTotal` 在 JSON 里是对的），是**人类界面主动报了一个错的数**；且误差随规模增长而封顶在 38（数组被截到 50 之后，输出永远是 12 + "38 more"，无论真实剩多少）：200 条时它仍会印 "38 more"，而真实剩余是 188。
- 修法一行级：两处减法改用 `data.attentionTotal ?? data.attention.length`。

### G10（低）`next --batch N` 之后元数据自相矛盾

```text
$ node /tmp/t73/bin/trellis.mjs next --dir /tmp/a73 --batch 3 --json
tasks 3  tasksTotal 14  truncated true
```

- `project.mjs:428-432` 用 `selectTaskBatch` **替换**了 `result.tasks`，而 `tasksTotal`/`truncated` 是 `computeNext` 里按 ready 池算好的（`project.mjs:513-521`）。于是 `truncated:true` 同时可能指三件事：列表分页被截、`next` 的 10 条上限、batch 只取了 3 个。消费方无法从字段本身区分。
- 影响低（`--batch` 的语义在 SPEC 里是"candidate set, not a reservation"），但 `truncated` 这个名字在**同一批改动里**被赋予了三种含义（`task list` 分页 / `next` 上限 / `next` 的 batch），是新增的命名债；如果下一轮要给 `next` 加"为什么截断"的提示，先把这个字段拆开。

---

## 2. G2（高）`--limit` 的非法值：`USAGE` → `INTERNAL`，退出码 2 → 1

```text
$ node /tmp/t61/bin/trellis.mjs task list --dir x --limit abc --json
{ "ok": false, "error": { "code": "USAGE", "message": "--limit must be zero or a positive integer" } }   # exit 2
$ node /tmp/t73/bin/trellis.mjs task list --dir x --limit abc --json
{ "ok": false, "error": { "code": "INTERNAL",
  "message": "--limit must be zero or a positive integer — rerun with `--json` for the detail and report the command" } } # exit 1
```

- 0.9.61 在 `cli.mjs` 里 `throw new UsageError(...)`；0.9.68 抽公共分页后改成 `page.mjs:67` 的 `throw new Error(...)`，裸 `Error` 在 CLI 顶层被兜底成 `new ProtocolError('INTERNAL', ...)`（`cli.mjs:1650-1653`），于是：
  1. **错误码不再可达**：这条路径上 `USAGE` 消失了（`record list` 同）；
  2. **退出码变了**：2 → 1（脚本/CI 用退出码区分"我用错"和"工具崩了"会误判）；
  3. **hint 用错地方**：`INTERNAL` 的提示让人"`--json` 重跑并上报命令"，这是内部错误的话术，套在参数错误上会指错方向。
- 同类输入在 `next` 上仍是 `USAGE`（`cli.mjs:734-737` 仍自己校验），所以**同一个 flag 在两个相邻命令上给出两种错误码**。
- 修法：`page.mjs` 导入 `UsageError`（它是 core，允许），或在 cli 调用 `parseLimit` 处包一层。测法：一条负控断言 `--limit abc` 的 `code === 'USAGE'` 且 exit 2。

---

## 3. `src/core/hints.mjs`：新承诺比实现宽

0.9.72 的 CHANGELOG 写："**Every one of the 75 refusal codes** now carries a next step。" 实测（脚本见附录 A）两版都从 `src/` 里抛 **84 个具名 code** + `USAGE`/`UNAVAILABLE` 两个"构造器级"code；`HINTS` 有 84 个键。

### G4（中）覆盖缺口：最常出现的两个 code 没有 hint

```
codes raised with NO hint (9): USAGE, ADR_TERMINAL, ADR_TRANSITION, ADR_STATUS_MISSING,
  BACKUP_EXISTS, RESTORE_EXISTS, MILESTONE_UNKNOWN, MILESTONE_ROLE, MILESTONE_OPEN_TASKS
```

- `USAGE` 有 **207 处** `new UsageError(...)` 构造点（`grep -c` 全 `src/`），`UNAVAILABLE` 有 10 处；`errors.mjs:14,20` 把 code 固定成这两个值，而 `hints.mjs` 里没有它们的键 → 这一大类拒绝永远拿不到下一步。
- 活证据：
  ```text
  $ node /tmp/t73/bin/trellis.mjs doc check BOGUS --dir /tmp/a73
  error USAGE: unknown document 'BOGUS'; known: PROJECT, RESEARCH, ...        # 没有 "run `trellis doc list`"
  $ node /tmp/t73/bin/trellis.mjs task list --dir /tmp/broke      # TASKS.md 缺 milestone 列
  error UNAVAILABLE: docs/TASKS.md is missing columns: milestone             # 没有提示
  $ node /tmp/t73/bin/trellis.mjs milestone status M9 --dir /tmp/a73
  error MILESTONE_UNKNOWN: no milestone 'M9' in .trellis/docs/ROADMAP.md     # 没有提示
  ```
- 测试为什么没拦：`test/error-hints.test.mjs:10-14` 遍历的是 **HINTS 表**（"属于表里的每条都要有反引号命令"），从不遍历 **代码里的 code**，所以"漏一条"这个方向**无法失败**——正是 AGENTS.md 那句"a rule that cannot fail is not a rule"。

### G5（中）hint 只挂在 `ProtocolError` 上，check 行与被打平的 code 拿不到

- `errors.mjs:5` 是唯一的注入点。而板级/文档级的拒绝大多**不是**抛异常，而是 check 行或错误对象：`tasks.mjs:85`（`TASKS_MISSING`）、`tasks.mjs:114`（`TASKS_HEADER_INVALID`）、`project.mjs:190`（`TASKS_PARSE`）、`artifacts.mjs:135`（`ARTIFACT_UNKNOWN`）、`tasks.mjs:271`（`TASK_PARENT_CYCLE`）、`evidence.mjs:357`（`EVIDENCE_FAIL`）。
- CLI 把文档/板错误再包成 `UnavailableError(error.message, error)`（`cli.mjs:1088,1494`），**code 变成 `UNAVAILABLE`**，具体 code 只留在 `details.code` 里。于是 `hints.mjs:27,39,57,60,62,63,68,69` 那 8 条（`TASK_PARENT_CYCLE`、`EVIDENCE_FAIL`、`GATE_UNKNOWN`、`TASKS_MISSING`、`TASKS_HEADER_INVALID`、`ARTIFACT_UNKNOWN`、`NOT_INITIALIZED`、`LOCK_HELD`）**在用户可见面上不可达**——表里加了，界面上永远不会出现。
- 建议（给下一轮）：把 hint 放到"呈现层"——`printChecks`/envelope 输出前按 `result.code` 补一行 `hint:`，或者在 check 行结构里加 `hint` 字段；否则这张表只对"抛出的协议错误"有效，而协议错误是少数。

### G6（中）裸词正则让用户输入决定是否给提示

```text
$ node /tmp/t73/bin/trellis.mjs adr accept ADR-999 --by human:me --dir /tmp/a73
error ADR_UNKNOWN: no ADR 'ADR-999' under .trellis/docs/adr — run `trellis adr list` to see the adr files
$ node /tmp/t73/bin/trellis.mjs adr accept ADR-add-1 --by human:me --dir /tmp/a73
error ADR_UNKNOWN: no ADR 'ADR-add-1' under .trellis/docs/adr          # ← 提示被 id 里的 "add" 吞掉
$ node /tmp/t73/bin/trellis.mjs adr accept ADR-pass-1 --by human:me --dir /tmp/a73
error ADR_UNKNOWN: no ADR 'ADR-pass-1' under .trellis/docs/adr          # ← 被 "pass" 吞掉
```

- `hints.mjs:121`：`const ACTIONABLE = /`[^`]+`|\brun\b|\buse\b|\badd\b|\bpass\b/;`，`:126` 对**消息**做判定。`\b` 在 `-` 两侧有效，所以 `R-run-1`、`ADR-add-1` 都会命中。
- 这不是假想：`RECORD_UNKNOWN` 的两处字面消息都含 `pass --dir`（`records.mjs:134,196`），所以 **`RECORD_UNKNOWN` 的提示在 100% 的调用上都不会出现**；`TASK_SCOPE_PROSE` 的 "Re-run with `--force`" 也命中 `\brun\b`。审计脚本给出 **6 处字面消息吞掉自己的 hint**。
- 测试把这种行为**固化**了：`test/error-hints.test.mjs:28-31` 断言"消息里已经有动作就不再追加"，用的样例正是含 `pass` 的句子。要修的不只是正则（`/`[^`]+`/` 就够，因为表里每条 hint 都强制带反引号命令），**更重要的是那条测试的判据要改成"真实消息 + 真实 code"**。

---

## 4. `src/core/page.mjs`：分页语义三分叉

`paginate()`（`page.mjs:16-20`）与 `parseLimit()`（`page.mjs:64-69`）被 4 个面共用，但"limit=0"在 4 个地方有 3 种含义：

| 入口 | `--limit 0` | `--limit -5` | 依据 |
|---|---|---|---|
| `task list` / `record list`（CLI） | 全部（有 footer 说明） | `INTERNAL` exit 1（见 G2） | `page.mjs:67`；`cli.mjs:1108-1129,906` |
| `task list` / `record list`（MCP） | 全部 | **全部**（不校验） | `server.mjs:141,145,222,230` + `page.mjs:18` |
| `next`（CLI） | `USAGE` | `USAGE` | `cli.mjs:734-737` |
| `next`（MCP/直调） | `tasks: []` + `truncated:true` + **`needsUser:false`** | `slice(0,-5)` → 14 中的**前 9 个**，`truncated:true` | `project.mjs:513,520`（`slice(0, limit)`）；实测见附录 B |

### G8（中）负 limit 在 MCP 上静默变"全量"，绕过 200 上限

```js
paginate([1,2,3,4,5], { limit: -5 }) // => { items: [1,2,3,4,5], total: 5, truncated: false }
```

`server.mjs:141` 的 JSON Schema 写着 `minimum: 0`，但**服务端不做任何校验**：一个手写 JSON-RPC 的客户端（或把 `limit` 传成 `-1` 的模型）会让 `trellis_task_list` / `trellis_record_list` 返回整块板，而 `truncated:false` 还会告诉调用方"这就是全部"。这是把 0.9.69 想解决的体积问题从后门放回来。修法：`paginate` 对 `limit < 0` 抛错，或在 `parseLimit` 之外再加一个 `assertLimit` 给 MCP 用。

### G9（低）`parseInt` 静默接受垃圾

```js
parseLimit('12abc') // => 12
parseLimit('1e2')   // => 1     （顶层 `next` 同病：`parseInt` 后只看 Number.isInteger）
```

影响小，但和 `--limit abc` 的 `INTERNAL` 放在一起看，说明"参数校验"这件事在 CLI 里没有单一入口。

### G12（低）卡片默认值是"假的零"

```js
taskCard({ id: 'T-1', title: 'x', status: 'todo' })
// => { ..., children: [], openChildren: 0 }
```

现在两个调用方都传了 `children`（`cli.mjs:1109-1113`、`server.mjs:146-150`），所以**当前没有线上错误**；但默认值让"没传"看起来像"没有子任务"，下一个调用方会继承这个错误。同一个卡片里 `source/effectiveSource` 有值，而人类 `task list` 只在 `Array.isArray(task.scope)` 分支里才打印 source（`cli.mjs:641-647`），所以**默认投影下人类看不到 source**，JSON 里有。

---

## 5. `scripts/health.mjs`：路径归一化只修了一半

与 `.scratch/quality-round-2/research/05-structural-honesty.md` 的交叉说明：那份研究覆盖了"计数不认身份 / 注释算活 / `export {}` 不可见 / 基线不修剪 / 传递可达"，**本节只补它没覆盖的两条**（大小写盲区、`main()` 的 fail-open），另加一条 coverage gate 的豁免边界（G11，不属 health 本体但同批引入）。

### G7（中）环与分层检测按字符串比路径，大小写不一致的 import 静默丢边

```js
// health.mjs:50-52
const resolved = path.resolve(path.dirname(file), spec);
if (contents.has(resolved)) targets.push(resolved);     // ← 精确字符串，大小写敏感
```

实测（`analyze('/tmp/healthtry')`，`src/` 的副本）：

```text
CONTROL cycles: [["src/core/cyca.mjs","src/core/cycb.mjs","src/core/cyca.mjs"]]   # 控制组：检出
layering: ["src/core/layerfault.mjs -> src/mcp/server.mjs"]                        # 分层：检出
# 把 cycb.mjs 里的 import 改成 './CycA.mjs'（Node 在大小写不敏感文件系统上仍解析成功）
AFTER CASE MISMATCH cycles: []                                                     # ← 环消失
node still loads the cycle: yes                                                    # ← 但运行时确实有环
```

- 这正是 `22fb94a`（"normalize health paths so the Windows baseline matches"）的边界：它只把**输出**的路径 `split(path.sep).join('/')`（`health.mjs:20`），没有把**图**的键规范化（`realpath` / 大小写归一）。Map 的键是精确字符串，所以两个平台都有这条盲区；只是 macOS/Windows 的大小写不敏感文件系统让"能跑通的 import"更容易与磁盘上的真实拼写不一致，而健康检查在这里给出的是"没有环"这一**假阴性**（假阴性比假阳性危险：假阳性会被人修掉，假阴性会被写进报告）。
- 同类未覆盖：`importsOf`（`health.mjs:33`）只匹配 `^import` 的**静态**导入，`await import()` 完全不进图。core 里已有两处动态导入（`evidence.mjs:366`、`project.mjs:1710`），今天都是 core→core 所以无害，但"core 不得依赖 adapter"这条规则因此可以被 `await import('../mcp/server.mjs')` 一步绕过。

### G13（低）`main()` 的 fail-open 与 `process.exit(1)`

- `health.mjs:119-128`：`report.fsImporters.length > baseline.coreFsImporters` —— 基线键缺失/拼错时右侧是 `undefined`，比较结果为 `false`，检查**静默通过**（`node -e "console.log(15 > undefined)"` → `false`）。同一条判据在测试里写成 `<=`（`test/health-structure.test.mjs:24`），缺键会**失败**，所以两个入口对同一个基线不一致；`npm run health` 这条路径没有 CI 覆盖（`ci.yml` 与 `release.yml` 都没有它，只有 `npm test` 里的测试在跑 `analyze()`）。
- `health.mjs:145-148` 在 `console.error` 之后立刻 `process.exit(1)`；仓库自己在 `bin/trellis.mjs:3-5` 写着"用 `process.exitCode`，`exit()` 会丢掉还在管道里的输出"。同一个坑，新脚本又踩了一次（`--json` 输出到管道时尤其危险）。

### G11（低）coverage gate：按 basename 豁免 + 未加载模块没有底线

```js
// coverage-gate.mjs:33
export const COVERAGE_EXEMPT = new Set(['server.mjs', 'coverage-gate.mjs']);
```

- 豁免键是 **basename**：`src/mcp/server.mjs` 与 `src/a2a/server.mjs` 同时被豁免，未来任何叫 `server.mjs` 的新模块（包括 `src/core/server.mjs`）也会自动免检——无法失败的豁免。
- `evaluateFileFloors` 只遍历**报告里出现的行**；一个新增但从未被测试 import 的模块在 Node 26 的报告里**没有行**，因此不受 `MODULE_FLOORS` 约束（"No module may be worse than this" 对"没被加载的模块"不成立）。Node 26 的表格只打 basename（实测 `ℹ   errors.mjs | 81.25 | ...`），所以 `parseFileRows` 的 basename 化本身是对的，问题在覆盖范围而不是解析。
- 另：`FILE_FLOORS['cli.mjs'].branches = 38`，注释自己说"cli 的区间是 36–44%"——这条底线钉在区间下沿，是"不许更差"而不是"棘轮"。

---

## 6. 这一段里**没有**问题的部分（避免把已修的算成回归）

| 项 | 结论 | 证据 |
|---|---|---|
| 检查被降级 fail→warn | **没有**。`checks.mjs` 不在本段 diff 里；`git diff v0.9.61..v0.9.73 -- src \| grep "'warn'"` 无结果；唯一的方向性改动是 `scripts/release-tarball.mjs` 从 `console.warn` 改成 `process.exit(1)`（**加强**） | `c126a2e`；`release-tarball.mjs:40-48` |
| 错误码不再可达（整体） | **没有删除**。两版具名 code 集合均 84 个，差集为空（唯一"消失"的是用法错误路径上的 `USAGE`，见 G2） | 附录 A 的 `codes.mjs` |
| 字段被移除而调用方仍用 | **没有发现**。四个读取面逐字段一致；MCP 卡片是**新增** `source/effectiveSource`（CHANGELOG 0.9.68 声明的收敛） | §1 表 |
| 0.9.61 的 `task list` 人类输出崩溃 | **是旧 bug，已在本段修复**（不是回归）：0.9.61 `task list` 打印卡片时读 `task.scope.join` 崩溃 `INTERNAL: Cannot read properties of undefined (reading 'join')`；0.9.62 `e51aee3` 修 | 实测两版人类输出 |
| `doc derive` / `doc show` 死路径 | **已删**：0.9.61 有两个重复的 `doc derive` 块，且 `doc show` 调的是 `taskShow`（打印任务却叫 doc show）；`5ef21d1` 删掉隐藏写路径 | `git diff v0.9.61..v0.9.73 -- src/cli.mjs` |
| `next` 的 N+1（每任务 `git rev-parse` / 每任务读 records） | **已修**：`verifyTaskEvidence` 接受 `head`（`evidence.mjs:320-323`、`project.mjs:871-874`），`recordRefsForTask` 接受共享账本（`records.mjs:177-180`、`project.mjs:515-517`） | `68721ab` |
| `next --context` | **从死 flag 变成可用**（`cli.mjs:750-752` 转发；`project.mjs:443` 使用） | `68721ab` |
| `--limit 0` 的"全量"语义 | CLI 的两个列表面**有 footer 明说**（`cli.mjs:653,910`），是声明过的 | 实测 |

---

## 7. 建议优先级（给父票据 07）

| 优先级 | 动作 | 对应 | 代价 |
|---|---|---|---|
| **P0** | `page.mjs` 改抛 `UsageError`，并加一条负控：`--limit abc` → `USAGE`、exit 2 | G2 | S |
| **P0** | `SPEC.md` §10 补 `tasksTotal`/`truncated` 与"`next.tasks` 是一页"；`printNext`/`printStatus` 加 `(10 of 14; --limit 0…)` footer | G1 | S |
| **P1** | 两个渲染器的 "+N more" 改用 `attentionTotal` | G3 | S |
| **P1** | 给 `USAGE`/`UNAVAILABLE` 与 7 个无 hint code 补条目；把 `error-hints` 测试的判据改成"遍历 `src/` 里实际抛出的 code" | G4（与 03 §a.2 重叠） | S |
| **P1** | hint 的判定收窄成"消息里有反引号命令"，或改成结构化 `{message, hint}` 两段；同时把 `ACTIONABLE` 的裸词从测试样例里去掉 | G6 | S |
| **P1** | 在呈现层补 hint（check 行/`details.code`），不要只挂在 `ProtocolError` 上 | G5（与 03 §a.3 重叠） | S–M |
| **P2** | health：图键用 `realpath`（或大小写归一）+ 覆盖 `await import()`；`main()` 与测试共用同一份 baseline 校验函数 | G7,G13 | S |
| **P2** | `paginate` 拒绝负 limit；MCP 侧统一走 `parseLimit` | G8 | S |
| **P2** | coverage gate 豁免改全路径；未加载模块用 `--test-coverage-include` 兜住 | G11 | S |

---

## 附录 A — 复现命令

```bash
# 两个快照
mkdir -p /tmp/t61 /tmp/t73 && git archive v0.9.61 | tar -x -C /tmp/t61 && git archive v0.9.73 | tar -x -C /tmp/t73

# 契约逐字段 diff（只读 JSON 输出）
for cmd in status next "task list" "record list" "task list --full" "task show T-001" brief report; do
  for v in 61 73; do node /tmp/t$v/bin/trellis.mjs $cmd --dir /tmp/a$v --json > /tmp/o_${v}.json; done
  node /tmp/kdiff.mjs /tmp/o_61.json /tmp/o_73.json
done

# 错误码集合（0.9.61 vs 0.9.73）
node /tmp/codes.mjs /tmp/t61 > /tmp/c61.txt; node /tmp/codes.mjs /tmp/t73 > /tmp/c73.txt
comm -3 /tmp/c61.txt /tmp/c73.txt          # 空 = 没有增删

# hint 覆盖 / 吞提示审计
node /tmp/hints-audit.mjs

# health 盲区（不写仓库：把 src 复制到 /tmp/healthtry）
node --input-type=module -e "
import { analyze } from '/Users/micoshowtime/Documents/trellis/scripts/health.mjs';
console.log(await analyze('/tmp/healthtry'));"

# attention 截断与 "+N more"（需要 51+ open record）
node /tmp/t73/bin/trellis.mjs status --dir /tmp/many --json | jq '.data|{n:(.attention|length),attentionTotal,attentionTruncated}'
node /tmp/t73/bin/trellis.mjs status --dir /tmp/many | tail -4
```

`/tmp/kdiff.mjs`：把两份 JSON 摊平成 `path -> type/值`，输出"只在一侧出现的键、数组长度变化、值变化"。

## 附录 B — 关键实测输出（原文）

```text
# next：14 → 10
data.next.tasks[]: array(14) -> array(10)      （status 内嵌的 next 同样）
data.tasks[]:      array(14) -> array(10)
only in 0.9.73: tasksTotal, truncated, attentionTruncated

# next 逃生口与 batch 元数据
next --limit 100  => tasks 14 tasksTotal 14 truncated false
next --batch 3    => tasks 3  tasksTotal 14 truncated true
nextAction(limit:0)  => kind tasks, tasks 0, tasksTotal 14, truncated true, needsUser false, reason null
nextAction(limit:-5) => kind tasks, tasks 9, tasksTotal 14, truncated true   # slice(0,-5)

# 非法 limit
0.9.61 task list --limit abc --json => code USAGE      exit 2
0.9.73 task list --limit abc --json => code INTERNAL   exit 1
0.9.61 record list --limit abc      => USAGE / 2       （0.9.73 同 task list）

# attention
attention len 50 attentionTotal 59 attentionTruncated true
status        => "... 38 more"（真值 47）
status --panel => "attention: +47 more"（真值 56）

# hints 覆盖
sites: 329 | distinct codes raised: 85 | HINTS entries: 84
codes raised with NO hint (9): USAGE, ADR_TERMINAL, ADR_TRANSITION, ADR_STATUS_MISSING,
  BACKUP_EXISTS, RESTORE_EXISTS, MILESTONE_UNKNOWN, MILESTONE_ROLE, MILESTONE_OPEN_TASKS
HINTS entries never raised in src (8): TASK_PARENT_CYCLE, EVIDENCE_FAIL, GATE_UNKNOWN, TASKS_MISSING,
  TASKS_HEADER_INVALID, ARTIFACT_UNKNOWN, NOT_INITIALIZED, LOCK_HELD
literal messages that suppress their own hint (6): project.mjs:73, project.mjs:1742,
  records.mjs:134, records.mjs:196, tasks.mjs:541, tasks.mjs:587

# page 边界
paginate limit 0   => 全部, truncated false
paginate limit -5  => 全部, truncated false
paginate limit 1.5 => 1
parseLimit("12abc") => 12
parseLimit("1e2")   => 1

# health 盲区
CONTROL cycles: [["src/core/cyca.mjs","src/core/cycb.mjs","src/core/cyca.mjs"]]
AFTER CASE MISMATCH cycles: []        node still loads the cycle: yes
deadExports: src/core/zzz.mjs#totallyUnusedThing 未报（名字只出现在注释里）；
             src/core/yyy.mjs#neverMentionedAnywhere 已报（对照组）
             ^ 这条盲区与本轮 05-structural-honesty §3.3 盲区 2 相同，此处只作附录佐证，不重复计分

# 人类输出
0.9.61 task list（human）: 打印 T-001 后 "error INTERNAL: Cannot read properties of undefined (reading 'join')"
0.9.73 task list（human）: 逐个列出，无 scope/depends/source 行（卡片无 scope；source 只在 --full 打印）
```
