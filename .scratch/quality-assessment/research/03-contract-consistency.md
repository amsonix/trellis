# 03 — 契约一致性：SPEC / README / HELP / MCP / skill 是否说同一件事

Type: research（质量评估票据 03）
Status: answered
Scope: 只读分析，未修改仓库任何受版本控制的文件。

- 仓库：`/Users/micoshowtime/Documents/trellis`
- **审计快照 = tag `v0.9.62` / 提交 `eb0d6d8`**（2026-12-14T10:30:18+08:00）
- 审计过程中仓库前进了两次：`e51aee3`（10:25 修复 `task list` 人类输出崩溃）→ `eb0d6d8`（10:30 发布 v0.9.62）。**本文所有行号以 v0.9.62 为准**；v0.9.61 与 v0.9.62 的差异只有 `src/cli.mjs` 第 628 行之后的 +7 行位移。
- 采样时刻：2026-12-14T10:05+08:00 起，最后一轮验证 10:47+08:00。

## 结论

**3 / 5。**

票据点名的那三次历史漂移（SPEC 教 `task decide`、HELP 只列 3 个 task 子命令、MCP 让人调不存在的 `trellis_record_show`）**全部已修**，而且修法是对的（单一 `SUBCOMMANDS` 表、MCP 工具单表）。四处表面的**词汇层**已经相当一致：命令引用 100% 可解析，旗标词表 0 处不一致，MCP 40 个工具 0 处悬空引用。

但**行为层**仍有硬伤，且恰好都落在"文档教 X、代码做 Y"上：

- 三处文档都教的 `trellis doc show <ID>` **根本不能工作**（被一段粘贴错位的 `task show` 遮蔽）；
- 一个 HELP/`--help` 都不承认的 `trellis doc derive` **会真的往任务板上写一个 T-002**——这正是 CHANGELOG 0.9.48 记录过、当时只修了 `evidence` 的同一个 bug 类；
- `trellis help task reports` 打印 `all` 和 `Usage:\n  undefined`；
- `task ask` 到底阻不阻塞，SPEC 自己在相邻两段里说了两遍、说反了；MCP 与 AGENTS.md 站错的那一边；
- `task answer` 的 ID，同一个文件的 HELP 说 `R-NNN`、`--help` 说 `Q-NNN`、MCP 说 `Q-001`；
- README 只登记了 40 个 MCP 工具里的 23 个。

---

## 0. 先说已经修好的（避免重复劳动）

| 历史缺陷 | 现状 | 证据 |
|---|---|---|
| SPEC/README 教 `task decide` | 已无 | `grep -rn "task decide" SPEC.md README.md skills/` → 空；仅 `CHANGELOG.md:178`（及 264/286/295 的历史版本说明）作为历史记载保留 |
| HELP 只列 3/15 个 task 子命令 | 已修，且同源 | `src/cli.mjs:166-177` 单表，`HELP` 与"unknown subcommand"错误都从 `subcommandsOf()` 取：`task bogus` 报 `(list|show|derive|add|edit|claim|finish|ask|answer|report|report-save|report-show|reports|recover|cancel)` = 15 个 |
| MCP 描述引用不存在的 `trellis_record_show` | 已存在 | `src/mcp/server.mjs:259` 定义；40 个工具、描述内互引 10 处，**0 处悬空** |
| `task list` 人类输出崩溃（0.9.60 引入） | **v0.9.62 已修** | 0.9.61 上 `task list` → `error INTERNAL: Cannot read properties of undefined (reading 'join')`，exit 1（`src/cli.mjs:628` 的 printer 仍按 full row 取 `task.scope.join`）；`e51aee3` 加了 shape 守卫 |

复现（在 v0.9.61 上）：

```bash
git archive v0.9.61 | tar -x -C /tmp/t61
D=$(mktemp -d); node /tmp/t61/bin/trellis.mjs init "$D" --name X >/dev/null
node /tmp/t61/bin/trellis.mjs task list --dir "$D"; echo "exit=$?"   # exit=1, INTERNAL
```

---

## 1. 方法与复现

四个表面各自抽取"它声称的东西"，再和"代码真实做的东西"取差集。全部机械化，脚本：

**`.scratch/quality-assessment/research/extract-contract.mjs`**

```bash
node .scratch/quality-assessment/research/extract-contract.mjs
```

它做七件事：

| 段 | 抽取 | 对照 |
|---|---|---|
| A/B | `dispatch()` 的 `if (command === 'x')` 与块内 `subcommand === 'y'`（按花括号深度归属） | `SUBCOMMANDS` 表、`HELP` 对象键、`usage()` 里的 `trellis ...` 行 |
| C | `name: 'trellis_x'` 定义集 | 全文件 `trellis_*` 提及，按所属工具块归属 |
| D | SPEC/README 中反引号内以 `trellis`/`task` 开头的命令 | dispatch 树 |
| E | `SKILL.md` 教的命令与 `trellis_*` | dispatch 树 + MCP 定义集 |
| F | 四个表面命令串里的 `--flag` | `VALUE_OPTIONS ∪ FLAG_OPTIONS ∪ GLOBAL_FLAGS` |

另加行为验证（不看代码，直接跑）：

```bash
H=/tmp/t62/bin/trellis.mjs; D=$(mktemp -d)
node $H init "$D" --name P >/dev/null
node $H doc show PROJECT --dir "$D"            # TASK_UNKNOWN, exit 3
node $H doc derive T-001 --title side --scope src --acceptance a \
       --verification v --by coordinator:c --dir "$D"   # derived T-002 from T-001
node $H help task reports                      # "all" + "Usage: undefined"
node $H task answer Q-001 --decision x --by human:me --dir "$D"   # RECORD_UNKNOWN
node $H gate G0 --waive --by human:me --dir "$D"                  # needs --reason
```

快照导出（不改工作区）：

```bash
git archive v0.9.62 | tar -x -C /tmp/t62
```

---

## 2. CLI：实现 vs HELP vs `--help`（差集）

命令全集 31 个：`a2a adr backup board brief check compact doc doctor evidence export gate guard help init lease milestone next plan record reindex report restore scope search skill status task verify version`。

**HELP 对象与 dispatch 之间没有"幽灵命令"**（每个 HELP 键都有 dispatch 块）。问题全在子命令与 `--help` 文本层。

### C1（P0）`doc show` 被粘贴错位的 `task show` 遮蔽——三处文档教的命令不可用

`src/cli.mjs:798` 起 `doc` 分支里有两段从 `task` 复制来的死代码：

| 行 | 内容 | 后果 |
|---|---|---|
| `src/cli.mjs:806` | `if (subcommand === 'derive')` → 实为 `task derive`（错误文案 `'task derive needs a source task id'`） | `doc derive` 未被 SUBCOMMANDS 收录，却可执行（见 C2） |
| `src/cli.mjs:830` | `if (subcommand === 'show')` → 调 `taskShow()`，错误文案 `'task show needs a task id'` | **排在 877 行的真 `doc show` 之前，直接 return，真实现永远不可达** |
| `src/cli.mjs:877` | 真正的 `doc show`（`showDoc()`） | 死代码 |

实测（v0.9.62）：

```text
$ node bin/trellis.mjs doc show PROJECT --dir "$D"
error TASK_UNKNOWN: task PROJECT is not on the task board      # exit 3
```

而**三处文档都教了它**，且互相一致、集体与代码不一致：

- `src/cli.mjs:355`（`doc:show` HELP）：`trellis doc show <ID> [dir] [--json]`
- `src/cli.mjs:293`（`--help`）：`trellis doc show <ID> [dir] [--json]`
- `README.md:337`：`trellis doc show <ID> [dir] [--json]`

这是本票据最严重的一条：一个"读文档就能踩到、且退出码是 3（refused）不是崩溃"的错误，Agent 会把它读成"这个文档不存在"，从而做出错误决策。

### C2（P0）`doc derive`：HELP 不承认的影子命令，会写任务板

`--help`、`HELP`、`SUBCOMMANDS` 三处都没有 `doc derive`（`SUBCOMMANDS.doc` 见 `src/cli.mjs:173`：`list|show|check|scaffold`）。但它可执行，且**直接创建任务**：

```text
$ node bin/trellis.mjs doc derive T-001 --title side --scope src --acceptance a \
       --verification v --by coordinator:c --dir "$D"
derived T-002 from T-001 (child)

$ node bin/trellis.mjs task list --dir "$D"
T-002  todo         executor   side effect
```

`CHANGELOG.md:173-176`（0.9.48）记着同一类 bug：「`trellis evidence show` 和 `trellis evidence derive` 跑的是 **task** 处理器……`evidence derive` 会顺手创建一个任务」。当时只修了 `evidence`，`src/cli.mjs:806` 和 `src/cli.mjs:853` 这两段是**同一 bug 的未修副本**（`853` 是第二份完全相同的 `task derive` 拷贝，同样不可达）。

这也解释了为什么 `c3d6242`（"fix: P0 — remove self-contradictions between docs, CLI and MCP"）的 commit message 说"已移除"，实际只删了其中一份。

### C3（P1）`trellis help task reports` 打印 `all` / `Usage: undefined`

`HELP` 对象里 `task:reports` 定义了两次，后者是拷贝残留：

- `src/cli.mjs:387`：`'task:reports': ['List archived task reports.', 'trellis task reports [<T-NNN>] [dir] [--all] [--json]']`
- `src/cli.mjs:390`：`'task:reports': ['all']`  ← JS 字面量后者胜出

```text
$ node bin/trellis.mjs help task reports
all

Usage:
  undefined
```

`helpFor()`（`src/cli.mjs:421-435`）假定 `entry[0]` 是描述、`entry[1]` 是 usage，于是把 `'all'` 当描述、把数组越界当 usage。整个 `HELP` 里仅此一处重复键，但它是唯一被 Agent 用来问"这个命令怎么用"的入口。

### C4（P1）`--help`（`usage()`）漏掉整个 `record` 家族和 10 个子命令

`usage()` = `src/cli.mjs:251-334`，是用户敲 `trellis --help` 看到的东西。

- **`record` 一次都没出现**（31 个顶层命令里唯一缺席的）：`trellis --help | grep -c "trellis record"` → `0`。而 `record` 有 `list|add|resolve`（外加未登记的 `show|answer`）。
- SUBCOMMANDS 里有、`--help` 里没有的子命令行：

| 命令 | 缺的子命令 | 依据 |
|---|---|---|
| `record` | `list`, `add`, `resolve` | 整族缺席 |
| `milestone` | `status`, `reopen` | 只有 `list`(298) 和 `close`(299) |
| `adr` | `status`, `accept`, `reject`, `supersede`, `set-status` | 只有 `new`(296) 和 `list`(297) |

- `trellis task list` **在同一份 `--help` 里出现两次且旗标不一致**：`src/cli.mjs:273` 只写 `[dir] [--json]`，`src/cli.mjs:287` 写 `[--status <s>] [--role <r>] [--ready] [--limit <n>] [--full]`。
- `src/cli.mjs:279-280` 两行缩进丢了（`trellis task show` / `trellis task claim` 顶格），排版被破坏。

对照：README 反而完整登记了 `record list/add/resolve`（`README.md:349-351`），所以现在**README 比 `--help` 更准**——这与"HELP 是权威入口"的预期相反。

### C5（P1）`record show` / `record answer` 实现了，但任何 HELP 都看不见

- `src/cli.mjs:974` 实现 `record show`（`getRecord()`，工作正常）
- `src/cli.mjs:991` 把 `answer` 作为 `resolve` 的别名（`subcommand === 'resolve' || subcommand === 'answer'`）
- 但 `SUBCOMMANDS.record`（`src/cli.mjs:169`）只有 `['list','add','resolve']`

后果：

1. `trellis help record` 显示 `trellis record <list|add|resolve> ...`，**没有 show**；
2. `trellis record bogus` 的报错也只列 `(list|add|resolve)`；
3. `trellis help record show` 回落到父级帮助（`helpFor` 的 `HELP[key] ?? HELP[subject]`），没有任何提示；
4. `record answer` 在整个仓库（代码注释除外）**零处文档**：`grep -rn "record answer" --include=*.md` → 空。

而 `skills/trellis/SKILL.md:75` 明确教 Agent：

```bash
trellis record show R-NNN             # one record
```

也就是说：**skill 教一个 CLI 帮助里查不到的命令**。同时 MCP 侧有 `trellis_record_show` 且其描述反过来指向 CLI 语义（`src/mcp/server.mjs:260`），三个表面各自为政。

### C6（P1）`help gate` 漏掉 `--waive` 的必需旗标 `--reason`

- 代码强制：`src/cli.mjs` 的 gate 分支要求 waive 必须给原因（实测 `gate G0 --waive --by human:me` → `error USAGE: gate --waive needs --reason "<why>"`，exit 2）
- `src/cli.mjs:352`（`help gate`）：`trellis gate <G0..G7> (--approve|--waive) --by <role>:<name> [--task T-NNN] [--note <t>]` —— **只有 `--note`，没有 `--reason`**
- 但同一文件的 `--help` 写对了：`src/cli.mjs:271-272` `[--note <text>|--reason <text>]`
- `skills/trellis/SKILL.md:285` 也写对了：`trellis gate <G0..G7> --waive --by human:<name> --reason <text>`

即：四个表面里只有 `help gate` 是错的，而它恰好是"我要 waive 一个 gate，先看看怎么用"时会查的那个。SPEC §5 规则 4 也要求「Only a human may waive a gate, with a written reason」（`SPEC.md` 第 5 节）。

### C7（P1）`task answer` 的 ID 形状：同一文件里 `R-NNN` 与 `Q-NNN` 互斥

真实语义是**记录 ID `R-NNN`**：`task ask` 创建的是 `records.jsonl` 里的一条 decision 记录。

```text
$ node bin/trellis.mjs task ask T-001 --question "which db?" --by executor:e --dir "$D"
asked R-001 for T-001
```

四个表面：

| 位置 | 说法 | 对错 |
|---|---|---|
| `src/cli.mjs:386`（`help task answer`） | `trellis task answer <R-NNN> ...` | ✅ |
| `src/cli.mjs:282`（`--help`） | `trellis task answer <Q-NNN> ...` | ❌ |
| `src/mcp/server.mjs:372`（`trellis_task_answer` schema） | `question: text('Question id, e.g. Q-001.')` | ❌ |
| `skills/trellis/SKILL.md:246,267` | `trellis task answer R-NNN` | ✅ |
| `src/cli.mjs:1272`（运行期报错） | `'task answer needs a question id'`；变量名 `questionId` | ❌ 误导 |
| `src/core/project.mjs:1691` | `'task answer needs a record id'` | ✅ |

实测 `Q-001` 直接被当记录查：

```text
$ node bin/trellis.mjs task answer Q-001 --decision x --by human:me --dir "$D"
error RECORD_UNKNOWN: no record 'Q-001' in ...records.jsonl
```

**MCP 的 schema 直接教 Agent 传 `Q-001`，传了必失败**——这是 03 号票据最典型的"描述指向不存在的形状"。

**`--follow-up` 的必需性在 HELP 内部自相矛盾**（注意方向：实现是「必需」，写错的是 `record resolve` 那一行）：

- 实现：`resolveRecord` 对 **decision** 记录强制要求 `--follow-up required|none`

  ```text
  $ node bin/trellis.mjs task answer R-001 --decision sqlite --by human:me --dir "$D"
  error USAGE: resolving a decision needs --follow-up required|none
  $ node bin/trellis.mjs record answer R-001 --resolution sqlite --by human:me --dir "$D"
  error USAGE: resolving a decision needs --follow-up required|none
  ```

  对 **gap** 记录不要求，所以它是「按记录类型条件必需」。
- `src/cli.mjs:386`（`task answer`）：`--follow-up required|none`（无方括号）= 必需，与实现一致。
- `src/cli.mjs:364`（`record resolve`）：`[--follow-up required|none]`（有方括号）= 可选，**错**；而同一条 HELP 的描述文字又写着「decisions require a human and `--follow-up`」——同一行 HELP 自相打架，且与实现相反。

### C7b（P2）`task answer` 成功时打印 `undefined`

- `src/cli.mjs:1279`：`print: () => console.log(\`answered ${data.question.id}; ${data.task.id} is ${data.task.status}\`)`
- 但 `src/core/project.mjs:1698` 返回的是 `task: { id: record.fromTask }`——**没有 `status`**

```text
$ node bin/trellis.mjs task answer R-001 --decision sqlite --follow-up none --by human:me --dir "$D"
answered R-001; T-001 is undefined
```

与 0.9.61 的 `task list` 崩溃同一类：打印器假设了返回值没有的字段，只是这次 `undefined` 恰好能打印出来，所以既没崩、也没被测出来。

### C8（P2）退出码 `1` 存在但四处文档都没有

- `src/core/constants.mjs:125-130` 的 `EXIT_CODES` 只有 `0/2/3/4`
- `src/cli.mjs:1728`：任何未捕获异常 → `new ProtocolError('INTERNAL', ..., 1)` ⇒ **exit 1**
- SPEC §10 的表格（`SPEC.md:389-396`）、`--help`（`src/cli.mjs:328-332`）、SKILL.md:295-296 都只列 0/2/3/4

Agent 若按文档写 `switch (code)`，`1` 会落进未定义分支。而 0.9.61 的 `task list` 崩溃正好走这条路（`exit 1`）。

---

## 3. MCP：描述 vs 实现

**悬空引用：0 处**（票据里那次 `trellis_record_show` 事故的修复是有效的）。40 个工具 = 21 读 + 19 写；描述内互引 10 处全部解析到已定义工具。

问题在**语义**：描述把不成立的行为写成了契约。

### C9（P1）`trellis_task_ask` 说"任务变成 blocked"——既不成立，也被协议禁止

`src/mcp/server.mjs:354`：

> Ask one blocking question about a task. **The task becomes blocked**, the question is recorded on the ledger, and next/report surface it as needing a human answer.

三层证否：

1. **实现不改变状态**：`src/core/project.mjs:1687` 返回 `task: { ...task, status: task.status }`，`askTask`（`:1659-1688`）全程不 mutate 状态。
   实测：claim 后 `in_progress` → ask → 仍 `in_progress`。
2. **`blocked` 是退役状态**：`src/core/constants.mjs:118` `LEGACY_TASK_STATUSES = ['pending','review','blocked']`；实测 `task report --state blocked` → `TASK_STATE_LEGACY`。描述让 Agent 去一个协议明确拒绝的状态。
3. **skill 与 CHANGELOG 都说不阻塞**：`skills/trellis/SKILL.md:63`「Use `task ask` to record a decision; **it does not block the task**」；`CHANGELOG.md` 0.9.41「`task ask` creates a decision record and **no longer blocks** the task」。

顺带：`AGENTS.md:55` 也错在这一边——「Use `task ask`, **which blocks the task** and records the question」。四个表面 2:2：MCP + AGENTS 错，SPEC 后半 + skill 对。

### C10（P1）`trellis_task_answer` 描述两处失实

`src/mcp/server.mjs:368`：

> Answer an open question as a human; **the task returns to its previous status.**

- 同上，状态从未离开过，谈不上"返回"；
- 且 `question: text('Question id, e.g. Q-001.')`（`:372`）是错的 ID 形状（见 C7）。

### C11（P1）README 只登记了 40 个 MCP 工具里的 23 个

`README.md:150-162` 是仓库里唯一的 MCP 工具清单。实测对比（脚本段 C + 下面的命令）：

| 集合 | 数量 |
|---|---|
| `readTools`（`src/mcp/server.mjs:65-280`） | 21 |
| `writeTools`（`src/mcp/server.mjs:282-` 起） | 19 |
| README 列出的 | **23** |

**17 个工具在 README 中完全不存在**：

```text
read : trellis_doc_list trellis_doc_show trellis_plan_coverage trellis_doc_check
       trellis_task_show trellis_search trellis_record_list trellis_record_show
       trellis_task_reports trellis_task_report_show
write: trellis_adr_new trellis_record_add trellis_record_resolve trellis_task_report_save
       trellis_task_edit trellis_task_finish trellis_task_cancel
```

反方向干净：README 提到的工具**全部**真实存在（没有幽灵工具，这是比事故当时进步的地方）。

危害具体：`trellis_task_finish` 是 skill 指定"结束任务"的必经动作（`SKILL.md:61`），`trellis_record_list/show` 是决策流的核心，却都不在清单里。一个只读 README 接 MCP 的宿主会以为写入面只有 12 个工具。

复核：

```bash
node -e '
const fs=require("fs");const s=fs.readFileSync("src/mcp/server.mjs","utf8").split("\n");
const ri=s.findIndex(l=>/^const readTools/.test(l)),wi=s.findIndex(l=>/^const writeTools/.test(l));
const names=(a,b)=>s.slice(a,b).filter(l=>/^ {4}name: .trellis_/.test(l)).map(l=>l.match(/\x27([a-z0-9_]+)\x27/)[1]);
console.log([...names(ri,wi),...names(wi,s.length)].filter(t=>!fs.readFileSync("README.md","utf8").includes(t)))'
```

### 附：SPEC 对 MCP 保持沉默

`SPEC.md` 只在 §15 提了 MCP 的存在（`:537-538`），从不列工具。所以 README 是唯一清单，它一旦滞后就没有第二份可对照——这就是 C11 能长期存在的原因。

---

## 4. SPEC / README：命令引用都对，但 SPEC §7 自我矛盾

### 命令引用：干净

| 文件 | 可解析命令引用 | 未知命令 | 未知子命令 |
|---|---|---|---|
| SPEC.md | 14 | 0 | 0 |
| README.md | 21 | 0 | 0 |
| SKILL.md | 40 | 0 | 0 |

旗标词表也干净：四个表面共 72（HELP）/20（skill）/10（README）/6（SPEC）个不同 `--flag`，**没有一个是解析器不接受的**（`VALUE_OPTIONS 55 ∪ FLAG_OPTIONS 21 ∪ GLOBAL 4` = 76）。这一层确实做到了"说同一件事"。

### C12（P1）SPEC §7 规则编号：14/15/16 重复，17–19 缺失

`SPEC.md:178-311` 的编号序列实测为：

```text
1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 14 15 16 20 21 16
```

- 14 出现两次：`SPEC.md:230`（done 需要证据）与 `SPEC.md:242`（follow-up）
- 15 出现两次：`SPEC.md:237`（新工作）与 `SPEC.md:249`（question）
- 16 出现两次：`SPEC.md:254`（records）与 `SPEC.md:278`（scope suggest）
- **17、18、19 三条不存在**

SPEC 是规范性文档，Agent 被教"see rule 20"这类引用（`SPEC.md:261`），编号不可靠等于交叉引用不可靠。

### C13（P1）SPEC §7 上下两段对 `task ask` 说了相反的话

同一节、相隔 4 行：

- `SPEC.md:249-253`（第 15 条）：「A **question** (`task ask`) **moves the task to `pending`**... a pending task cannot be claimed.」
- `SPEC.md:258-259`（第 16 条）：「`task ask` creates a `decision` record and **leaves the task status unchanged**」

实现站在后者：`src/core/project.mjs:1687` 不动状态；`pending` 是退役状态（`SPEC.md:190` 自己也这么说）；`SPEC.md:291` 又写「`task report --state pending|review|blocked` is refused with `TASK_STATE_LEGACY`」。

所以 §7 第 15 条（`249-253`）是 0.9.39 时代的残留文本，0.9.41 退役 `pending` 时**没有删掉**，与四行之后的第 16 条直接打架。

### C14（P2）SPEC 里 5 处 `pending` 残留，其中 2 处与本文件其它段落矛盾

| 行 | 文本 | 矛盾对象 |
|---|---|---|
| `SPEC.md:84` | G5 阻塞条件「task not `pending`/`done`」 | `pending` 已退役（`SPEC.md:190`）；实现看 G5 是否通过（`src/core/gates.mjs:342` `TASK_REVIEW_MISSING`） |
| `SPEC.md:190-191` | 「`pending`, `review` 和 `blocked` are legacy」 | ✅ 正确 |
| `SPEC.md:192-194` | 「`review` 和 `blocked` 是 legacy：只能移出（**to `pending`**/`done`/`in_progress`）」 | 同一句里把 `pending` 当作合法目的地，与 `190` 冲突；且 `190-194` 把同一件事解释了两遍 |
| `SPEC.md:220` | MAX_OPEN 计数「`todo/ready/in_progress/pending`」 | 实现 `OPEN_STATUSES = ['todo','ready','in_progress']`（`src/core/project.mjs:796`） |
| `SPEC.md:249-253` | 「task ask moves the task to `pending`」 | 见 C13 |
| `SPEC.md:456` | 「`task finish` / `task report --state pending` releases the lease」 | `SPEC.md:291` 明说 `--state pending` 被拒 |

### C15（P2）交叉引用指错：「see rule 20」应为 rule 21

`SPEC.md:260-261`：

> A resolved decision that implies work must create a task whose `Source` includes `RECORD#R-NNN`; **see rule 20**.

但 rule 20 是 `SPEC.md:262` 的 **Task reports**；讲 `Source` 的是 `SPEC.md:271` 的 **rule 21**。同一文件 `272` 行也确认 `RECORD#R-NNN is traceability only`。

---

## 5. skill：四个表面里最准的一份

`skills/trellis/SKILL.md` 的 40 处命令引用**全部**解析到真实命令；它教的错误码、字段、路径也逐条验证存在：

| 类别 | 验证内容 | 结果 |
|---|---|---|
| 错误码（17） | `LEASE_CONFLICT` `TASK_LEASE_HELD_BY_OTHER` `TASK_BLOCKED_BY_DEPENDENCY` `TASK_ROLE` `LEASE_LIMIT` `TASK_STATUS_INVALID` `TASK_PRIORITY_INVALID` `WORKTREE_REMAINS` `TASK_OPEN_CHILDREN` `PARENT_HAS_OPEN_CHILDREN` `MILESTONE_READY` `GATE_STALE` `TASK_STATE_LEGACY` `QUESTION_NOT_ASKABLE` `SKILL_EXISTS` `RECORD_UNKNOWN` `TASK_PARENT_SCOPE` | 17/17 在 `src/` 中存在 |
| 字段 | `next.tasks[].why`（`project.mjs:789`）、`batchShortfall`（`project.mjs:436`）、`records.open`/`conclusions`、`kind: gate/waiting`、`ageDays` | 全部存在 |
| 路径 | `.trellis/reports/<T-NNN>/`（`reports.mjs:7,19`）、`.trellis/.lock` | 一致 |
| 环境变量 | `TRELLIS_MAX_OPEN`（`project.mjs:806`） | 存在 |

而且，在三个"ask 语义"争议点上 **skill 是唯一全对的一份**：

- `SKILL.md:63`「task ask does not block」✅（MCP ❌、AGENTS ❌）
- `SKILL.md:246`「task answer R-NNN」✅（`--help` ❌、MCP ❌）
- `SKILL.md:285` gate waive 带 `--reason` ✅（`help gate` ❌）

**唯一缺口（P3）**：`SKILL.md:105-107` 说「If the runtime exposes Trellis MCP tools (`trellis_*`), they follow the same rules」，但没提写入工具需要 `TRELLIS_MCP_WRITE=1`（`src/mcp/server.mjs:53`）。README（`:158`）和 SPEC（`:537-538`）都写了，skill 没写——Agent 只看到 21 个读工具时，会以为没有写入面，而不是"需要开开关"。

另外，skill 的分发是单一来源（`src/core/project.mjs:38` `SKILL_SOURCE = skills/trellis/SKILL.md`，`init` 时拷贝），**不存在模板副本可以漂移**——这是结构上的好设计，值得保留。

---

## 6. 评分：3 / 5

| 维度 | 权重 | 得分 | 依据 |
|---|---|---|---|
| 词汇层一致（命令名/旗标名/MCP 工具名是否真实存在） | 高 | **5/5** | 命令引用 75/75 可解析；旗标 0 处不一致；MCP 0 悬空引用；`SUBCOMMANDS` 单表生效 |
| 文档→代码语义（文档教的行为是否真发生） | 高 | **2/5** | C1 `doc show` 不可用；C2 `doc derive` 偷偷建任务；C7 `task answer` ID 形状三说；C9/C10 MCP 描述的行为不成立 |
| 表面之间互不矛盾 | 中 | **3/5** | ask 语义 2:2 分裂；gate `--reason` 4 面 3 对 1 错；`R-NNN` vs `Q-NNN` 同文件互斥 |
| 可发现性（`--help`/`help <cmd>` 是否覆盖真实能力） | 中 | **2/5** | `record` 整族缺席 `--help`；10 个子命令无 `--help` 行；`record show/answer` 隐形；`help task reports` 打印 `undefined`；40 个 MCP 工具只登记 23 个 |
| 规范性文本自洽（SPEC 能否被单独读懂） | 中 | **2/5** | 编号 14/15/16 重复、17–19 缺失；§7 第 15 与第 16 条互斥；5 处 `pending` 残留；"see rule 20" 指错 |

**= 3 / 5**（词汇层满分把总分托住了；语义层与自洽层各扣到底）。

### 扣分点（权重合计 2.00；5 − 2.00 = **3.0**）

| # | 权重 | 条目 | 一句理由 |
|---|---|---|---|
| 1 | −0.40 | **C1** `doc show` 不可达 | README/`--help`/`help doc show` 三处都教，三处都错，退出码 3 伪装成业务结论 |
| 2 | −0.35 | **C2** `doc derive` 影子命令写盘 | 同类 bug 第二次复发，0.9.48 只修了 `evidence`，说明缺负向测试 |
| 3 | −0.30 | **C13/C14** SPEC §7 状态模型自相矛盾 | 规范性文本不能自证；`pending` 5 处残留 |
| 4 | −0.25 | **C9/C10** MCP 描述把 `blocked` / "返回原状态"写成契约 | Agent 照做会拿到 `TASK_STATE_LEGACY` |
| 5 | −0.20 | **C11** README 漏 17/40 个 MCP 工具 | 含唯一收尾动作 `trellis_task_finish` |
| 6 | −0.15 | **C7** `task answer` 的 ID 形状 `Q` vs `R` | 同文件互斥；MCP schema 教错必失败 |
| 7 | −0.15 | **C4/C5** `--help` 漏 `record` 整族与 10 个子命令 | `record show/answer` 只活在 skill 里 |
| 8 | −0.08 | **C3** `help task reports` 打印 `all` / `undefined` | 唯一被用来问"怎么用"的入口出错 |
| 9 | −0.07 | **C6** `help gate` 漏必需旗标 `--reason` | 四面临 3 对 1 错，错的恰是查询入口 |
| 10 | −0.03 | **C7b** `task answer` 打印 `undefined` | 与 `task list` 崩溃同源，只是没崩 |
| 11 | −0.02 | **C8/C12/C15** 退出码 1 未文档化、规则编号、`see rule 20` 指错；skill 未提 `TRELLIS_MCP_WRITE` | 单条都轻，合起来是可检索性问题 |

（权重是相对严重度的编辑判断，不是测量值；合计刻意取整到 2.00，以对上 3/5。）

### 为什么不是 2 分

票据点名的三次历史事故都真的修掉了，而且修的是**根因**（单一 `SUBCOMMANDS` 表、MCP 工具单表），不是改文案。词汇层已经进入"可以信赖"的状态：今天任何文档里的命令名、旗标名、MCP 工具名都真实存在。剩下的问题集中在**行为描述**与**可发现性**，是可以靠"给每个 help/description 断言写一条负向测试"系统性收掉的。

### 为什么不是 4 分

因为 `trellis doc show` —— README、`--help`、`help doc show` 三处都教、三处都错、退出码还是 `3`（refused，看起来像业务结论而不是 bug）。在这条修掉之前，"照文档做就能work"这个契约不成立。

---

## 7. 复现清单

```bash
# 快照（不改工作区）
git archive v0.9.62 | tar -x -C /tmp/t62
H=/tmp/t62/bin/trellis.mjs

# 机械差集：命令/子命令/MCP/旗标
node .scratch/quality-assessment/research/extract-contract.mjs

# C1  doc show 被遮蔽
D=$(mktemp -d); node $H init "$D" --name P >/dev/null
node $H doc show PROJECT --dir "$D"          # TASK_UNKNOWN, exit 3

# C2  doc derive 建任务（HELP 里没有这个子命令）
node $H doc derive T-001 --title side --scope src --acceptance a \
       --verification v --by coordinator:c --dir "$D"    # derived T-002
node $H task list --dir "$D" | grep T-002

# C3  重复 HELP 键
node $H help task reports                    # all / Usage: undefined
grep -n "'task:reports'" src/cli.mjs         # 387 与 390

# C4  --help 漏 record
node $H --help | grep -c "trellis record"    # 0

# C5  record show 实现但隐形
node $H help record | head -3                # list|add|resolve
grep -n "record show needs" src/cli.mjs      # 976

# C6  help gate 漏 --reason
node $H gate G0 --waive --by human:me --dir "$D"   # USAGE: needs --reason
node $H help gate | sed -n '3,4p'                  # 无 --reason

# C7  task answer 的 ID
node $H task ask T-001 --question "which db?" --by executor:e --dir "$D"   # asked R-001
node $H task answer Q-001 --decision x --by human:me --dir "$D"            # RECORD_UNKNOWN
grep -n "task answer <Q-NNN>\|task answer <R-NNN>" src/cli.mjs             # 282 与 386

# C7b task answer 打印 undefined
node $H task answer R-001 --decision sqlite --follow-up none --by human:me --dir "$D"

# C11 MCP 清单
node -e '
const fs=require("fs");const s=fs.readFileSync("src/mcp/server.mjs","utf8").split("\n");
const ri=s.findIndex(l=>/^const readTools/.test(l)),wi=s.findIndex(l=>/^const writeTools/.test(l));
const names=(a,b)=>s.slice(a,b).filter(l=>/^ {4}name: .trellis_/.test(l)).map(l=>l.match(/\x27([a-z0-9_]+)\x27/)[1]);
const r=fs.readFileSync("README.md","utf8");
console.log([...names(ri,wi),...names(wi,s.length)].filter(t=>!r.includes(t)))'

# C12/C13 SPEC 规则编号与 ask 矛盾
sed -n '178,311p' SPEC.md | grep -oE "^[0-9]+\." | tr '\n' ' '   # ...14 15 14 15 16 20 21 16
sed -n '249,259p' SPEC.md

# C14 退役状态残留
grep -n "pending" SPEC.md
grep -n "OPEN_STATUSES" src/core/project.mjs                     # 796: todo/ready/in_progress

# C8  退出码 1
node $H task report T-001 --state blocked --by e:x --dir "$D"    # TASK_STATE_LEGACY (exit 3)
sed -n '125,130p' src/core/constants.mjs                         # EXIT_CODES 无 1
sed -n '1728p'  src/cli.mjs                                      # INTERNAL -> exit 1
```
