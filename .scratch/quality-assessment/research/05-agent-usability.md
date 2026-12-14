# 05 — Agent 可用性

Type: research · Status: done · 评估对象：HEAD `eb0d6d8`（release 0.9.62）+ 工作区
改动（`src/cli.mjs` 有未提交修改，见文末「并发改动」）
方法：只读分析 + 临时目录实测。下文每条结论后标 `[证据]`，可直接复跑。

> **方法说明**：`research` skill 要求「起一个后台 agent 做调研」。本次是子 agent
> 执行，委托深度已为 0，无法再派生，故由本会话直接完成。抽样与分类脚本写在
> `/tmp/qa05/`（`extract.mjs` / `classify2.mjs`），未入库。

---

## 结论

**评分：2 / 5**

Trellis 的**退出码契约**和**少数几条错误文案**是同类工具里做得相当好的；但
**Agent 完成一次 claim→work→finish 的主循环，按 skill 原文照抄会走不通**，
且 82% 的状态类错误不说下一步。扣分点见文末。

一句话：**它知道怎么正确地失败，但没教会 Agent 失败之后怎么办；而它教的那套
操作顺序里，有两步会静默地把自己卡死。**

---

## 1. 错误码抽样（全量，非抽样）

`src/` 下共 **338 处**错误构造、**86 个**不同 code。分布：

| 类别 | 处数 | code 数 |
|---|---|---|
| `UsageError`（`USAGE`） | 216 | 1 |
| `RefusedError`（域错误） | 108 | 84 |
| `UnavailableError`（`UNAVAILABLE`） | 10 | 1 |
| `ProtocolError('INTERNAL')` | 4 | 1 |

`[证据]` 脚本 `/tmp/qa05/extract.mjs` 按括号配对抓取调用点（覆盖多行模板），
输出 `/tmp/qa05/rows.json`；人工通读全部 338 条消息
（`/tmp/qa05/table.txt`）。

### 1.1 判定口径

- **T1「说清缺哪个输入」**：消息点名了缺失的参数或允许取值集合。
- **T2「说了下一步动作」**：消息给出可执行动作 —— 一个 `--flag`、一条
  `trellis …` 命令、一个 `TRELLIS_*` 开关，或明确的动词宾语
  （"release it first" / "re-approve it first"）。

按票据给的例子（`pass --dir` / `run trellis reindex` / `re-run with --force`），
主指标取 **T2**。

### 1.2 结果

| 面 | 消息数 | T2 带下一步 | 占比 |
|---|---|---|---|
| 参数错 `USAGE` | 216 | — （口径应为 T1） | T1 = 174 / 216 = **81%** |
| **状态/角色/策略拒绝** | **122** | **22** | **18%** |
| 合计 | 338 | 22 | 7% |

- **86 个 code 中，64 个的任何一条消息都不带下一步动作。**
- 参数错基本合格（81% 点名缺什么），状态错基本不合格 —— 而 Agent 中途真正
  撞上的恰恰是后者。
- 正则初跑给出 26 条，人工复核剔除 4 条误报（`EVIDENCE_UNKNOWN` 的 "no
  evidence **record**"、`RECORD_RESOLVED` 的 "**record**"、
  `skill source is missing from this Trellis **package**"）后为 22 条。
  `[证据]` `/tmp/qa05/classify2.mjs`；逐 code 表在
  `/tmp/qa05/code-table.tsv`。

### 1.3 真正「可照抄」的只有 6 条

全库仅 6 条消息给出了能原样粘贴的 flag/命令：

| 位置 | code | 文案 |
|---|---|---|
| `src/core/store.mjs:56` | `UNAVAILABLE` | `…pass an absolute --dir or set TRELLIS_DIR, or run "trellis reindex" / "trellis init"` |
| `src/core/tasks.mjs:541,587` | `TASK_SCOPE_PROSE` | `…Re-run with --force to drop it, or edit the cell by hand.` |
| `src/core/backup.mjs:37` | `RESTORE_EXISTS` | `…pass --force to replace it` |
| `src/core/project.mjs:72` | `SKILL_EXISTS` | `skill differs; pass --force to overwrite it` |
| `src/core/records.mjs:134,193` | `RECORD_UNKNOWN` | `…pass --dir <project>` |
| `src/core/project.mjs:1871` | `TASK_DISPOSITION_REQUIRED` | `declare --disposition clear, or record a --gap / --decision before finishing` |

`store.mjs:56` 与 `project.mjs:1871` 是全库仅有的两条**教科书级**错误文案
（区分了「环境问题」与「状态不允许」，并各给两条出路）。

### 1.4 反例：最该说下一步的几条，什么都没说

| code | 实测消息 | 缺的下一步 |
|---|---|---|
| `TASK_UNKNOWN` | `task T-999 is not on the task board` （11 处同文案） | 应给 `trellis task list` |
| `EVIDENCE_REQUIRED` | `task T-001 cannot be marked done: task T-001 has failing evidence EV-…` | 应给 `trellis evidence retract EV-… --by reviewer:<name> --reason …`（见 §4.6，这是唯一出路） |
| `ALREADY_INITIALIZED` | `<dir> already has a non-empty .trellis/ management directory` | 未说明 init 可重入、也不需要 `--force` |
| `GATE_BLOCKED` | `G3 is blocked: <拼接的 check 文案>` | 未给 `trellis check --stage …` |
| `GATE_APPROVER` | `executor:me cannot approve G3; allowed: human` | 未说明「需转人工执行 `trellis gate G3 --approve --by human:<name>`」 |

`[证据]` `trellis task show T-999` 于 `/tmp/qa05/flow`：
`error TASK_UNKNOWN: task T-999 is not on the task board`（exit 3）。

### 1.5 一条「有下一步，但指向错的下一步」

`src/core/records.mjs:136` 的 `RECORD_UNKNOWN` 文案是
`no record 'Q-001' in …; if 'Q-001' is not a project directory, pass --dir <project>`。
前半句来自「id 当成了目录」这个场景，被复制到了所有 record 查不到的路径上。
实测把 help 里写的 `Q-001` 传进去，得到的就是这句 **`pass --dir`** 的错误建议 ——
比不给建议更糟。`[证据]` `/tmp/qa05/flow`: `trellis task answer Q-001 …`
→ 该消息，exit 3。

---

## 2. `skills/trellis/SKILL.md` 逐步对照（320 行，全读）

`skills/trellis/SKILL.md`。下表只列**做不到 / 会误导**的步骤；未列者实测可跑。

### 2.1 致命：skill 指定的任务选择命令会叫停 Agent

| skill | 原文 | 实际 |
|---|---|---|
| L54 | `trellis next --batch <n> --role <your-role> --json` | 只要 `--role` 不是**裸角色名**，就返回 `kind:"waiting"` |
| L155 | `trellis next --batch <n> --role <your-role> --context --json` | 同上，且 `--context` 被 CLI 丢弃 |
| L176-177 | `kind:'gate'/'waiting'` → **stop and surface `reason`** | 于是 Agent 按规矩停机 |

实测（`/tmp/qa05/flow`，6 个 todo 任务，G4 已过）：

```text
next                                       -> kind: tasks  | tasks: 4
next --role executor                       -> kind: tasks  | tasks: 4   ← 唯一可用写法
next --role executor:me                    -> kind: waiting | reason: GATE_PENDING: G6 (Integration) is pending
next --role EXECUTOR                       -> kind: waiting | reason: GATE_PENDING: G6 (Integration) is pending
next --role nonsense                       -> kind: waiting | reason: GATE_PENDING: G6 (Integration) is pending
```

`[证据]` 上述 5 条命令，exit 均为 0，无任何报错。
根因 `src/core/tasks.mjs:443`：`.filter((task) => !role || task.role === role)` ——
严格等值比较，而 skill L301-302 只教了 `--by role:name` 这个**带冒号**的形态，
从没定义 `--role` 该传什么格式。Agent 顺着 L54 + L301 写 `executor:lane-1`
（skill L192 恰好建议 `--by executor:lane-<id>`），必中。

同一选项在另一个命令上却是宽松的：`src/cli.mjs:1110`
`task list --role EXECUTOR` 会 `toLowerCase()` 后匹配，返回 6 条。
**同一个 `--role`，两个命令两套归一化。** `[证据]` 实测两命令。

### 2.2 致命：`--context` 是空操作，而 skill 的批次契约全靠它

| skill | 原文 | 实际 |
|---|---|---|
| L155-158 | `next --batch … --context --json`；「`read` array names the files to inspect」 | `read` 恒为 `undefined` |

`src/cli.mjs:741`：
`nextAction(dirOf(args), options.role || null, { limit, batch, strategy })`
—— **没传 `context`**。而 `nextAction`（`src/core/project.mjs:694`）、
`nextFrom`（`L442-447`，`result.read = read`）都实现了它，`--help` 也列了它，
flag 校验（`src/cli.mjs:152` `next: ['context']`）也放行。
唯一的问题就是这一行没传。

实测 `next --batch 2 --role executor --context --json`：
`kind:"tasks"`、`batch:2/2`、`why` 齐全，**但 `read: undefined`**。
即 skill 的「Running a batch」整节建立在一个永不出现的字段上。

### 2.3 严重：skill 教的 `task add` 会静默把上游 gate 置为 stale

| skill | 原文 | 实际 |
|---|---|---|
| L125-133 | G3 之后每个新需求都 `trellis task add …` 上板 | 每加一条 → G3/G4 同时 stale → 任何 G5 review 被拒 |

实测闭环（`/tmp/qa05/flow`）：

```text
$ trellis gate G3 --approve --by human:alice     -> G3: passed
$ trellis gate G4 --approve --by coordinator:me  -> G4: passed
$ trellis task add --title "new requirement" …   -> added T-006   ← 成功，无任何警告
$ trellis check                                  -> GATE_STALE G3 was approved before TASKS changed; re-approve it
                                                    GATE_STALE G4 was approved before TASKS changed; re-approve it
$ trellis gate G5 --task T-001 --approve --by reviewer:r1
  -> error GATE_STALE: G5 cannot be approved while G3 is stale; re-approve it first
```

`[证据]` 上述 5 条命令。重跑一次即复现：每次 `task add` 都需要**两次人工
重批**（G3 的 approver 只有 `human`：`src/core/constants.mjs:49`）。
skill 在 L250-252 有「stale gate 要重新审批」的通则，但**从未把它和「加任务」
连起来**；`task add` 的成功输出（`added T-006: …`，`src/cli.mjs:1064`）
也不提一句。

### 2.4 严重：`doc check` 在 init 自己写的空模板上判 PASS

| skill | 原文 | 实际 |
|---|---|---|
| L30-32 | 每写完一层跑 `trellis doc check <ARTIFACT>` 然后 **stop** | 一个字没写也 PASS |

init 后立即逐个 `doc check`（`/tmp/qa05/flow`，无人写过任何文件）：

```text
PROJECT PASS · RESEARCH PASS · ARCHITECTURE PASS · ROADMAP PASS
TASKS FAIL（空表 0 行）· VERIFICATION PASS · OPERATIONS PASS
GLOSSARY PASS · INVARIANTS PASS            →  9 个里 8 个 PASS
```

`[证据]` 上述循环；判定逻辑 `src/core/artifacts.mjs:289-331`：
只有 TASKS 检查行数（`TASKS_EMPTY`），其余只查小节/表格是否存在。
**PASS 的含义是「模板没被破坏」，不是「作者写过了」。** 而 skill 把它当作
自身的完成信号，并要求「**stop**，然后请人批 gate」。

雪上加霜：gate 审批**完全不跑** `doc check`。我在**未改动的** ARCHITECTURE.md 上
直接 `gate G2 --approve --by architect:me` → `G2: passed`，exit 0。
`[证据]` `src/core/gates.mjs:365-408` `approveGate` 只校验角色、顺序、stale，
不调用 `runChecks`。

> 判断（非缺陷）：协议设计上是「人读文本、人负责」，所以 gate 不跑检查可以
> 辩护。**真正的问题是 skill L30 把 `doc check` 当成了 Agent 的验收信号**，
> 而这个信号对 9 个产物中的 8 个是空的。推翻条件：若 `doc check` 加入
> 「模板占位符未删除」判定，本节降级为文档问题。

### 2.5 中等：`task finish` 的失败会留下 Agent 自己解不开的锁

| skill | 原文 | 实际 |
|---|---|---|
| L272（Commands 节） | `trellis task finish <T-NNN> --run <command> --by <role>:<name>` | 缺 `--disposition`，直接 `USAGE`/`TASK_DISPOSITION_REQUIRED` |
| L61-62（正文） | 需要 `--disposition clear` 或 `--gap`/`--decision` | 正文对，Commands 节错 |
| L148-151 | 失败证据要 reviewer/verifier 撤回 | 正文对，但**错误消息不告诉你** |

实测：

```text
$ trellis task finish T-001 --run "npm test" --by executor:me
  -> error TASK_DISPOSITION_REQUIRED: declare --disposition clear, or record a --gap / --decision before finishing   ← 优秀

$ trellis task finish T-001 --run "npm test" --disposition clear --by executor:me
  -> error TASK_FINISH_FAILED: command exited 254; log .trellis/logs/T-001-….log
     （同时自动写入一条 verdict=fail 的 evidence，task 仍是 in_progress）

$ trellis evidence add --task T-001 --kind test --uri … --verdict pass --by executor:me
  -> added …（成功）

$ trellis task finish T-001 --run true --disposition clear --by executor:me
  -> error EVIDENCE_REQUIRED: … task T-001 has failing evidence EV-…

$ trellis evidence retract EV-… --by executor:me --reason fixed
  -> error EVIDENCE_RETRACT_ROLE: executor:me cannot retract evidence; allowed: human, reviewer, verifier
$ trellis evidence retract EV-… --by reviewer:rev --reason "…"   -> 成功
$ trellis task finish T-001 --run true --disposition clear --by executor:me -> finished T-001
```

`[证据]` 上述全序列（`/tmp/qa05/flow`）。
**`task finish --run` 一旦失败就自动写 fail 证据，此后该任务对 executor 永久
不可 finish**，必须换角色撤回。这个连锁反应 skill 只在 L148「捕获新工作」一节
一笔带过，**finish 路径和两条错误消息里都没有**。一个照 L272 操作的 Agent
会把自己锁死，且不知道锁在哪。

### 2.6 中等：`plan coverage --strict` 与 G3 结论不一致

| skill | 原文 | 实际 |
|---|---|---|
| L35 | `trellis plan coverage --strict`，「Only then ask for G3」 | `--strict` exit 3，G3 仍可批 |

实测：`plan coverage --strict` → exit 3（M0 0/3 covered，`orphans: T-001`），
紧接着 `gate G3 --approve --by human:alice` → **`G3: passed`，exit 0**。
`[证据]` `src/core/gates.mjs:252-266`：G3 的 `PLAN_UNCOVERED` 只在
`report.declared === 'active'` 时才是 `fail`，否则 `warn`；模板里 M0 是
`planned`。skill 让 Agent 用 `--strict` 预判 gate 会不会挡，**两者口径不同**，
Agent 会误以为 G3 必被拒（或反之）。

### 2.7 轻：`--help` 与 skill 互相矛盾

| 项 | skill | `trellis --help` | 实际 |
|---|---|---|---|
| `task answer` 的 id | `R-NNN`（L246, L267） | `<Q-NNN>` | **R-NNN**（`task ask` 产出 R-001） |
| `task answer --follow-up` | 正文 L63-64 有，Commands L267 无 | 无 | **必填**（缺则 `USAGE: resolving a decision needs --follow-up required\|none`） |
| `task finish --disposition` | 正文有，Commands L272 无 | 有 | 必填 |
| `next --context` | L155 用 | 有 | 空操作（§2.2） |
| `scope suggest --apply` | L48 用 | 短 help 无，`help scope` 有 | 有效 |
| `evidence add --proves` | L275 用 | 无 | 有效 |
| `init --empty-tasks` | L24 用 | 无 | 有效 |
| `help search` | — | — | `no help for 'search'; run trellis --help`，**exit 2** |

`[证据]` 逐条实测；`src/cli.mjs:1222` 称 "question id"、
`src/core/project.mjs:1691` 称 "record id"、help 称 `Q-NNN`、实际产出 `R-NNN`：
**同一个 id 四个名字。**

### 2.8 轻：成功输出里出现 `undefined`

```text
$ trellis task answer R-001 --decision postgres --follow-up none --by human:alice
answered R-001; T-001 is undefined          ← exit 0
```

`[证据]` `src/cli.mjs:1229` 打印 `${data.task.status}`，而
`answerTask`（`src/core/project.mjs:1698`）返回的 `task` 只有 `{ id: record.fromTask }`，
**没有 `status`**。

### 2.9 skill 未覆盖但存在的命令

`trellis --help` 有、SKILL.md 的 Commands 节（L256-293）没有：
`skill sync`、`board stats`、`board strip`、`search`（正文 L78 提了）、
`adr new/list`、`adr status`、`milestone status/reopen`、`backup`、`restore`、
`export --a2a`、`a2a serve`、`task edit`、`lease reap`、`plan coverage`、
`doc scaffold`。
不算错（Commands 节是子集），但 `skill sync`（把自己的 skill 更新到项目）
没有出现在 skill 里，是个循环依赖式的遗漏。

---

## 3. 返回体的分页 / 截断标记

结论：**逐一实测 16 个集合型返回面，只有 2 个 CLI 面 + 2 个 MCP 面带截断信号，
且两者把信号放在不同的位置。**

| 返回面 | 信号 | 位置 |
|---|---|---|
| CLI `task list` | `data.total` + `data.truncated` | **`data` 内**（`src/cli.mjs:1145-1154`） |
| CLI `record list` | `meta.total` + `meta.truncated` + 人读 `(N of M; …)` | **`meta` 内**（`src/cli.mjs:916,920`） |
| CLI `search` | **无** | 裸数组；默认 `--limit 10`（`src/cli.mjs:767`） |
| CLI `next --limit` | **无** | `src/core/project.mjs:439-441` 直接 `slice` |
| CLI `status` → `gaps` | **无** | 硬截 20（`src/core/project.mjs:898`） |
| CLI `ALREADY_INITIALIZED` 的 `entries` | **无** | 硬截 10（`src/core/project.mjs:103`） |
| CLI `evidence list` / `doc list` / `adr list` / `milestone list` / `task reports` / `board stats` / `plan coverage` | 无上限，故不需要 | — |
| MCP `trellis_task_list` | `total` + `truncated` | 顶层（`src/mcp/server.mjs:146`） |
| MCP `trellis_record_list` | `items` + `total` + `truncated`，且逐条 `textTruncated` | 顶层（`src/mcp/server.mjs:255`） |
| MCP `trellis_search` | **无** | `searchProject` 原样返回数组 |

关键问题：

1. **同一份 CLI 里两种约定**：`task list` 放 `data`，`record list` 放 `meta`。
   Agent 得先知道是哪个命令才知道去哪看。
2. **`search` 是静默截断**：默认只回 10 条、无 `total`，实测
   `trellis search "trellis" --json` → `{"data": []}`，无法区分「没有」和
   「前 10 条里没有」。
3. **`status` 的 `gaps` 截 20 且不标记** —— 而 skill L53 把 `status` 列为
   开工前必读。人读模式无影响（`trellis report` 有全量），但机器读会被骗。
4. CLI 与 MCP 各写一遍的判据在源码里都能看到
   （`src/cli.mjs:1146-1154` 与 `src/mcp/server.mjs:139-147` 是同一段逻辑的
   两份实现，注释都写了「不要让人把一页当全量」）。

---

## 4. 失败是否区分「用法错 / 状态不允许 / 环境问题」

**CLI：区分，且区分得很好。MCP：不区分。**

CLI 四级退出码实测：

| 场景 | exit | code |
|---|---|---|
| 未知 flag `status --bogus` | **2** | `USAGE` |
| 缺 state `status --dir /tmp/qa05/nope` | **4** | `UNAVAILABLE` |
| 状态不允许 `task finish` 无 disposition | **3** | `TASK_DISPOSITION_REQUIRED` |
| 非 git 目录 `guard commit --staged` | **4** | `UNAVAILABLE` |

`[证据]` 四条命令；`src/cli.mjs:1654,1690`；`src/core/errors.mjs:11-30`
（`UsageError`→2、`RefusedError`→3、`UnavailableError`→4）。
skill L295-296 的退出码表与实测**完全一致** —— 这是全篇最扎实的一处。

MCP 侧全部塌缩成 `isError: true`。`src/mcp/server.mjs:684-687`：

```js
const message = error instanceof ProtocolError ? `${error.code}: ${error.message}` : `INTERNAL: …`;
return ok(id, { content: [{ type: 'text', text: message }], isError: true });
```

- 没有结构化 `code` 字段，只能靠字符串前缀切；
- **`details` 整个丢弃** —— 而 CLI 把唯一有价值的结构化信息都放在 `details`
  里（`GATE_STALE.details.stale[].changed`、`CONFLICT` 的 `conflicts`、
  `GATE_APPROVER` 的 `allowed`、`TASK_INVALID` 的 `checks`）。
- 没有 exit code，2/3/4 的三分消失。

实测 MCP：`trellis_task_show {task:"T-999"}` →
`"TASK_UNKNOWN: task T-999 is not on the task board"`，`isError: true`，
无 code 字段、无 details。
`[证据]` `/tmp/qa05/mcp-probe.mjs`（21 个工具，stdio JSON-RPC 实测）。
顺带确认 skill L105-107 的说法成立：MCP 没有 gate 审批工具，符合设计。

`[证据]` 另有 `src/cli.mjs:1691-1693`：人读模式下，只有 `details.checks`
会被打印；其余 `details` 一律不显示。所以随便在 `details` 里塞 `fix:` 字段
是**不会**被看到的 —— 想加下一步指引，必须改 `errors.mjs` 的渲染。

---

## 5. 扣分点 → 证据 → 修复代价

| # | 扣分点 | 证据 | 修复代价 |
|---|---|---|---|
| 1 | **`next --role <任意带冒号/大小写/拼错的值>` 静默返回 `waiting`，skill 因此叫停 Agent** | `src/core/tasks.mjs:443`；实测 5 条命令 | **S**：`--role` 走 `parseActor` 或白名单校验，非法值抛 `USAGE`；顺手 `toLowerCase` 对齐 `task list` |
| 2 | **`next --context` 被 CLI 丢弃** | `src/cli.mjs:741` 少传 `context` | **XS**：加 `context: Boolean(options.context)` |
| 3 | **`task add` 静默把 G3/G4 置 stale，每次加任务要两次人工重批** | 实测闭环；`task add` 输出 `src/cli.mjs:1064` | **S**：`task add` 成功后若 stale，输出一行 `warn: G3/G4 are now stale; re-approve before review` |
| 4 | **`doc check` 对 8/9 个空模板判 PASS，而 skill 把它当验收信号** | 实测 9 条；`src/core/artifacts.mjs:289-331` | **M**：加「模板占位符未替换」检测；或 skill L30 改成「人读」，别给 Agent 假信号 |
| 5 | **82% 的状态类错误不给下一步；可照抄的仅 6 条** | 338 处全量统计（§1） | **M**：`errors.mjs` 加 `hint` 字段 + 渲染；先补 `TASK_UNKNOWN`/`EVIDENCE_REQUIRED`/`GATE_APPROVER`/`ALREADY_INITIALIZED` 四条 |
| 6 | **`task finish --run` 失败后，executor 永久无法 finish 且不知原因** | 实测全序列；文案在 `src/core/evidence.mjs:395` | **S**：`EVIDENCE_REQUIRED` 文案补 `trellis evidence retract <id> --by reviewer:<name> --reason …` |
| 7 | **`search` 默认截 10 且无 `total`** | `src/cli.mjs:767`；实测 `{"data":[]}` | **XS**：`data` 改 `{hits,total,truncated}`（会破坏兼容，需 changelog） |
| 8 | **分页信号两套位置（`data` vs `meta`）** | `src/cli.mjs:916` vs `1145-1154` | **XS**：统一到 `meta` |
| 9 | **`status.gaps` 静默截 20** | `src/core/project.mjs:898` | **XS**：加 `gapsTotal` |
| 10 | **`task answer` 成功输出打印 `undefined`** | `src/cli.mjs:1229` + `src/core/project.mjs:1698` | **XS**：返回补 `status` 或改打印 |
| 11 | **MCP 丢掉 `code` 结构与 `details`，退出码三分消失** | `src/mcp/server.mjs:684-687` | **S**：`content` 里同时回结构化 `{code,details}`；保留 `isError` |
| 12 | **同一个 id 四种叫法（`Q-NNN`/`R-NNN`/question id/record id）** | help 实测 vs `src/cli.mjs:1222` vs `src/core/project.mjs:1691` | **XS**：统一 `R-NNN` |
| 13 | **`plan coverage --strict` 与 G3 判定口径不一致** | 实测 exit 3 后 G3 通过；`src/core/gates.mjs:252-266` | **S**：`--strict` 按 gate 同一口径输出，或注明「strict 比 gate 严」 |
| 14 | **`help search` 不存在（exit 2）** | 实测；`src/cli.mjs` HELP 表缺 `search` | **XS**：补一行 |

**合计**：13 项为 XS/S（半天内可清完），2 项为 M。**没有一项需要改架构。**

---

## 6. 做对的地方（避免只看扣分项而误判）

- 退出码 2/3/4 语义清晰、全程一致，与 skill 文档**完全吻合**（§4）。
- `task claim` 的输出带完整下一步（`src/cli.mjs` claim 分支）：
  `finish: trellis task finish T-001 --run "<verification>" --disposition clear --report "<what you did>" --by executor:me`
  —— 全库最好的 Agent 输出。
- `TASK_DISPOSITION_REQUIRED`、`store.mjs:56` 的 `UNAVAILABLE`、
  `GATE_STALE` 的 `details.stale[].changed`：三条示范级设计。
- `doctor` 会把环境问题单独报出来（`WARN GIT_MISSING not a git repository;
  scope suggest is unavailable`），而不是伪装成失败。
- MCP 的 `trellis_task_list` / `trellis_record_list` 带 `total`/`truncated`，
  逐条还有 `textTruncated`，比 CLI 做得好。
- 失败证据不可自我撤回（`EVIDENCE_RETRACT_ROLE`）、gate 不可自我审批
  （`GATE_APPROVER`）：拦得对，问题只在文案没说「去找谁」。

---

## 7. 方法论与局限

1. 全量 338 处错误按**第一处消息模板**静态取样，运行时拼接的消息
   （`TASK_INVALID`、`EVIDENCE_REQUIRED`、`GATE_BLOCKED` 拼接 check 文案）
   静态读不到内容，按「无动作」计 —— 对它们略苛刻，故单列 §1.5 说明。
2. 评分是判断，不是测量。推翻条件：若 §2.1 / §2.2 修掉（两处合计约 20 行），
   此项应升到 3.5–4。
3. 我只按 skill 原文与 `--help` 两条路径操作，**没有**读 README 与 examples
   补偿 —— 因为一个 Agent 拿到 skill 时也只有这两条路径。
4. 未评估：并发多 Agent 下的 lease 行为、A2A 面、性能（另有票据）。

---

## 附录 A：最小复现（全部实测于 `/tmp`，不改仓库）

```bash
T="node /Users/micoshowtime/Documents/trellis/bin/trellis.mjs"
rm -rf /tmp/v && $T init /tmp/v --name v --empty-tasks && cd /tmp/v

# §2.4 doc check 对空模板判 PASS（8/9）
for id in PROJECT RESEARCH ARCHITECTURE ROADMAP TASKS VERIFICATION \
          OPERATIONS GLOSSARY INVARIANTS; do $T doc check $id; done

# §2.1 / §2.2 role 格式与 --context（注意：必须在下面的 stale 测试之前跑，
# 否则 stale 会先一步把 kind 变成 "gate" 而掩盖本现象）
$T gate G0 --approve --by human:a
$T gate G1 --waive   --by human:a --reason x
$T gate G2 --approve --by architect:a
$T task add --title t1 --scope src/a --acceptance a --verification v --by coordinator:a
$T gate G3 --approve --by human:a
$T gate G4 --approve --by coordinator:a
$T next --batch 2 --role executor --context --json | grep '"read"'   # 无输出：字段不存在
$T next --role executor    --json | grep -o '"kind": "[a-z]*"' | head -1   # "tasks"
$T next --role executor:me --json | grep -o '"kind": "[a-z]*"' | head -1   # "waiting"，无报错
$T next --role nonsense    --json | grep -o '"kind": "[a-z]*"' | head -1   # "waiting"，无报错

# §2.3 再各加一条任务 → 两个 gate 变 stale（每次加都复现）
$T check --json | grep -c GATE_STALE         # 0
$T task add --title t2 --scope src/b --acceptance a --verification v --by coordinator:a
$T check --json | grep -c GATE_STALE         # 2
$T gate G5 --task T-001 --approve --by reviewer:r1   # 被 stale 拦住
```

## 附录 B：错误码全表

`/tmp/qa05/code-table.tsv`（86 行，列 `T2 / T1 / 出现次数 / code / 首条消息`）。
生成：`node /tmp/qa05/extract.mjs && node /tmp/qa05/classify2.mjs`。

## 附录 C：并发改动（重要）

评估期间仓库被**并发修改**：HEAD 从 `0.9.61` 变为 `eb0d6d8 chore: release
0.9.62`（10:30），随后 `src/cli.mjs` 在 10:41 被继续编辑
（`git status` 显示 `M src/cli.mjs`，-56/+6 行，删除了重复的
`task derive` 代码块）。

因此：

- 本报告的**行号已于 10:45 重新对齐到当前工作区**（上一版行号整体偏大
  43–50 行，已全部更正）。
- §2.1 / §2.2 / §2.3 / §2.4 / §3 / §5 的**行为结论已在当前工作区重跑确认**
  （复现见附录 A），不是旧版本结论。
- 任何后续对 `cli.mjs` 的编辑都会让行号再漂。**引用时请以 code + 消息文本
  为准，行号只作定位辅助。**

这不是本票据的评价对象，但会直接影响其他票据：若两份评估基于不同 commit，
结论会不可比。建议 `map.md` 里固定一个 `baseline commit` 字段。
