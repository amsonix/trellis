# 02 — 测试有效性的证据

Type: research · Status: answered · Researched: 2026-12-14 · Researched by: sub-agent（票据 02）

- 仓库：`/Users/micoshowtime/Documents/trellis`
- 输入：`.scratch/quality-assessment/issues/02-test-effectiveness.md`、`AGENTS.md`（「A rule that cannot fail is not a rule」）、`local-findings.md`（6 个真实缺陷）
- 约束：只读分析。除本文件外未改动仓库任何跟踪文件；所有测量在**冻结树**上做。
- 研究方式：`research` skill 要求开后台 agent，但本会话委派深度已用尽（父 agent → 本 agent 即上限），故由本 agent 直接执行；一手来源为源码、`git show` 与三次测量装置，不依赖二手叙述。
- 冻结树：`/tmp/ta02/base`，由 `HEAD = 63ac4c1`（v0.9.61）的干净工作树复制；`src|test|bin` 合并 `sha256 = d86ba05f687c61f989e0551d5fb111887d4593035f71fe9acd5298f78b3ea65b`。
- **为什么必须冻结**：本会话进行到 10:40 时，并行会话已把工作树推进到 v0.9.62+（`git status` 出现 4 个 `src/` 修改，用例数 320→325）。我最初几分钟的两次测量因此漂移（覆盖率从 88.7/76.6/80.2 掉到 81.5/73.4/77.7，并出现 9 个红）。本文所有数字都在冻结树上重测，复验三次一致。

---

## 0. 结论先行

1. **320 全绿证明的是「320 个场景没崩」，不是「规则不能变红」。** 58 个阻塞性检查 code 里，**31 个（53%）在 `test/` 里既没有一条断言点到名字，也没有任何断言钉住它的严重级**；其中 9 个**从未被执行过一次**。
2. **三档口径**（每档都比上一档强）：`命名` = 有断言让该 code 触发 → **20/58**；`执行` = 覆盖率证明该 code 至少构造过一次 → **49/58**；`钉住` = 把该 code 的 `'fail'` 改成 `'warn'` 后全量测试套件会变红 → **21/58**。三者交集 **14**。只剩「命名或钉住」任一保障的：**27/58（46.6%）**。
3. **80 个测试文件里，63 个没有任何「某条阻塞检查必须失败」的断言；16 个连一条拒绝断言（`throws`/`rejects`/`=false`/`!`）都没有**，是纯成功路径。只有 **25 个文件、110/320 个用例**真正 spawn 过 CLI（35%）。
4. **覆盖率不是这里的反证**：8/35 个 `src/` 模块分支 < 70%，最低的正是 **`src/cli.mjs` 36.4–43.7% 分支**——也就是 `task finish` 事故发生的那个文件。而 `scripts/coverage-gate.mjs` 只对 `all files` 一行卡 `80/60/70`，把 `cli.mjs` 掏空到 0% 这道门仍然绿。
5. **62 个 CLI 面（command × subcommand）里 19 个从未被任何测试以 CLI 形状调用过**：`adr`×6、`milestone`×4、`doc`×3、`verify`/`backup`/`restore`、`board strip`、`task cancel`、`task report-save`。0.9.58 补的 `cli-wiring` 只驱动「写命令生命周期」，不覆盖这些。
6. **近期 7 个真实缺陷回放：今天 7/7 都能让套件变红，出厂时 0/7 有控制。** 6 个旧缺陷的负控（`test/field-defects.test.mjs`）是与修复同一个提交 `e993c2d` 新增的；`task finish` 的 CLI 级负控（`test/work-package.test.mjs:72,90` 与 `test/cli-wiring.test.mjs`）分别在修复提交 `82b2e66` 与晚一个版本的 `f9fae24` 才出现。**缺的不是可测性，是「先写红、再修」的顺序。**
7. **评分 2/5。** 扣分点见 §7。这套测试擅长守状态机（gate/evidence/lease/scope 那 21 条钉得住），不擅长守「适配层 + 校验器存活」——而近期的真实缺陷全部落在后者。

---

## 1. 方法与三台装置（都可复现）

| 装置 | 干什么 | 规模 | 产物 |
|---|---|---|---|
| A. 静态清单 | 从 `src/` 解析每一处 check 发射（`makeCheck` 直达 + 三个本地 `add`/`check` 包装），得到 code×severity×站点；再扫 `test/` 找「让该 code 触发」的断言 | 85 个发射点 / 79 个 code | §2、§3 |
| B. 严重级突变 | 对 58 个阻塞 code，把其**全部**发射点的 severity 改写成 `'warn'`，跑**全量** `node --test`；不变红 = 没有测试证明它会拦人 | 58 次全量跑（每次 320 用例，83–125 s） | §2 表、附录 A |
| C. 历史缺陷回放 | 把 6 个 0.9.47 缺陷 + `task finish` 的故障代码逐条改回去，跑全量；变红 = 今天有负控 | 7 次全量跑 | §5 |

覆盖率一律 `node --test --experimental-test-coverage`（Node v26.5.0）。**副作用说明**：突变实验每个 job 用 `fs.cpSync` 复制冻结树到 `/tmp/ta02/w*/run-<code>`，跑完删除；从未在仓库内写文件。

---

## 2. 阻塞性检查有多少个、其中多少个有失败断言

### 2.1 清单

`src/core/checks.mjs:18` 的 `hasBlocking` 把 **`fail` 与 `unavailable`** 都算阻塞。按这个口径重新数（共 85 个发射调用点：`makeCheck` 直接 40 处，`evidence`/`tasks`/`doctor` 里三个本地 `add`/`check` 包装 45 处）：

| 类别 | code 数 | 说明 |
|---|---|---|
| 恒 `fail` | **52** | 例如 `SECTION_MISSING`、`GATE_STALE`、`TASK_CYCLE` |
| 条件 `fail`（另一支 `warn`） | **5** | `ARTIFACT_MISSING`、`DECISION_OPEN`、`GAP_OPEN`、`PLAN_UNCOVERED`、`EVIDENCE_INCONCLUSIVE` |
| `unavailable`（同样阻塞） | **1** | `TASKS_PARSE` |
| **阻塞合计** | **58** | 64 个发射点（`TASK_SOURCE_INVALID` 5 处、`TASKS_EMPTY` 3 处） |
| 仅 `warn` | 14 | `MERMAID_MISSING`、`TASK_BEFORE_PLAN`、`EVIDENCE_TREE_DRIFT` … |
| 仅 `pass` | 7 | `STATE_OK`、`ARTIFACT_OK`、`TASKS_OK` … |
| **全部 check code** | **79** | |

票面问的「makeCheck 里 level 为 fail 的 code」：**52 个恒 fail；把条件 fail 与 `unavailable` 也算上，真正会拦人的是 58 个**。下文一律用 58。

### 2.2 三个口径的计数

| 口径 | 数 | 定义 | 怎么测的 |
|---|---|---|---|
| 命名 | **20/58** | `test/` 里有断言让该 code 出现（主要是 `assert.ok(checks.some((c) => c.code === 'X'))`，共 41 处、分布在 17 个文件） | 装置 A |
| 执行 | **49/58** | V8 覆盖率显示该 code 的构造行至少执行过一次 | 装置 A + 覆盖率 |
| 钉住 | **21/58** | severity 改 `warn` 后套件变红 → 有测试证明它「会拦」而不只是「会响」 | 装置 B |
| 命名 ∧ 钉住 | 14 | 既有名字又有严重级 | |
| **既没命名也没钉住** | **31** | 唯一还有的保障是「恰好被执行过」（22 个）或连执行都没有（9 个） | |

**37 个 code 可以被静默降级为 `warn` 而 320 个用例全绿**：
`ARTIFACT_UNKNOWN ACCEPTANCE_EMPTY CONTAINERS_TABLE_MISSING EVIDENCE_FAIL EVIDENCE_NO_PASS EVIDENCE_INCONCLUSIVE FRONTMATTER_INVALID EVIDENCE_PLAN_EMPTY FRONTMATTER_MISSING LEASES_BROKEN LOCK_UNREADABLE MILESTONE_MISSING SECTION_EMPTY TASKS_PARSE TASKS_BROKEN TASKS_TABLE_MISSING TASKS_EMPTY TASK_ACCEPTANCE_EMPTY TASK_DEPENDS_ON_SELF TASK_CYCLE TASK_ID_DUPLICATE TASK_NOT_DONE TASK_MILESTONE_EMPTY TASK_PARENT_CYCLE TASK_NOT_READY_FOR_REVIEW TASK_PARENT_DEPTH TASK_PARENT_CLOSED TASK_PARENT_UNKNOWN TASK_PARENT_SCOPE TASK_PRIORITY_INVALID TASK_PARENT_SELF TASK_SCOPE_EMPTY TASK_ROLE_INVALID TASK_STATUS_INVALID TASK_UNKNOWN TASK_VERIFICATION_EMPTY WRITABLE_FAIL`

### 2.3 最容易误判的一条：**命名 ≠ 钉住**

6 个 code 有测试让它们出现，但没有任何测试阻止它们被降级成 `warn`：
`TASK_CYCLE`、`TASK_ID_DUPLICATE`、`TASK_ACCEPTANCE_EMPTY`、`TASK_PRIORITY_INVALID`、`TASK_STATUS_INVALID`、`FRONTMATTER_MISSING`（外加 `LEASES_BROKEN`）。
例：`test/tasks.test.mjs:45` 只断言 `checks.some(c => c.code === 'TASK_CYCLE')`，所以「环形依赖会**拦**发布」这句话在测试里从未成立。这正是 AGENTS.md 那句「a fixture that makes it fail」想要、而这 6 条没有的东西。

反向也有 7 个：`EVIDENCE_MISSING`、`PLAN_UNCOVERED`、`RESEARCH_REQUIRED_OR_WAIVE`、`TASK_REVIEW_MISSING`、`TASK_DEPENDENCY_UNKNOWN`、`TASK_MILESTONE_UNKNOWN`、`TASK_SOURCE_INVALID` 在测试里完全不出现 code 名，却因为测试断言了**退出码/异常**，突变会被抓到——这类是「间接负控」，可接受。

### 2.4 逐条明细（58 个）

`命名` = 有断言让它触发；`执行` = 覆盖率证明它被构造过；`钉住` = 降级为 warn 会被测试抓到。

| code | 站点 | 命名 | 执行 | 钉住 |
|---|---|---|---|---|
| `ACCEPTANCE_EMPTY` | core/artifacts.mjs:210 | — | 是 | — |
| `ARTIFACT_MISSING` | core/artifacts.mjs:145 | 是 | 是 | 是 |
| `ARTIFACT_UNKNOWN` | core/artifacts.mjs:135 | — | **否** | — |
| `CONTAINERS_TABLE_INVALID` | core/artifacts.mjs:234 | 是 | 是 | 是 |
| `CONTAINERS_TABLE_MISSING` | core/artifacts.mjs:224 | — | 是 | — |
| `DECISION_OPEN` | core/gates.mjs:310 | 是 | 是 | 是 |
| `DECISION_UNFULFILLED` | core/gates.mjs:299 | 是 | 是 | 是 |
| `EVIDENCE_BROKEN` | core/doctor.mjs:34 | 是 | 是 | 是 |
| `EVIDENCE_FAIL` | core/evidence.mjs:355 | — | 是 | — |
| `EVIDENCE_INCONCLUSIVE` | core/evidence.mjs:380 | — | 是 | — |
| `EVIDENCE_MISSING` | core/evidence.mjs:333 | — | 是 | 是 |
| `EVIDENCE_NO_PASS` | core/evidence.mjs:358 | — | 是 | — |
| `EVIDENCE_PLAN_EMPTY` | core/artifacts.mjs:314 | — | 是 | — |
| `EVIDENCE_STALE` | core/evidence.mjs:337 | 是 | 是 | 是 |
| `FRONTMATTER_INVALID` | core/artifacts.mjs:165 | — | **否** | — |
| `FRONTMATTER_MISSING` | core/artifacts.mjs:157 | 是 | 是 | — |
| `GAP_OPEN` | core/gates.mjs:310 | 是 | 是 | 是 |
| `GATE_STALE` | core/project.mjs:246 | 是 | 是 | 是 |
| `LEASES_BROKEN` | core/doctor.mjs:44 | 是 | 是 | — |
| `LOCK_UNREADABLE` | core/doctor.mjs:57 | — | 是 | — |
| `MILESTONE_EXIT_MISSING` | core/artifacts.mjs:278 | 是 | 是 | 是 |
| `MILESTONE_MISSING` | core/artifacts.mjs:268 | — | 是 | — |
| `PLAN_UNCOVERED` | core/gates.mjs:258 | — | 是 | 是 |
| `RESEARCH_REQUIRED_OR_WAIVE` | core/gates.mjs:242 | — | 是 | 是 |
| `ROW_MISALIGNED` | core/tasks.mjs:318 | 是 | 是 | 是 |
| `SECTION_EMPTY` | core/artifacts.mjs:195 | — | **否** | — |
| `SECTION_MISSING` | core/artifacts.mjs:186 | 是 | 是 | 是 |
| `STATE_BROKEN` | core/doctor.mjs:23 | 是 | 是 | 是 |
| `TASKS_BROKEN` | core/doctor.mjs:27 | — | 是 | — |
| `TASKS_EMPTY` | core/artifacts.mjs:301<br>core/gates.mjs:319<br>core/tasks.mjs:238 | — | **否** | — |
| `TASKS_PARSE` | core/project.mjs:189 | — | **否** | — |
| `TASKS_TABLE_MISSING` | core/artifacts.mjs:293 | — | 是 | — |
| `TASK_ACCEPTANCE_EMPTY` | core/tasks.mjs:350 | 是 | 是 | — |
| `TASK_CYCLE` | core/tasks.mjs:397 | 是 | 是 | — |
| `TASK_DEPENDENCY_UNKNOWN` | core/tasks.mjs:367 | — | 是 | 是 |
| `TASK_DEPENDS_ON_SELF` | core/tasks.mjs:365 | — | 是 | — |
| `TASK_ID_DUPLICATE` | core/tasks.mjs:244 | — | 是 | — |
| `TASK_MILESTONE_EMPTY` | core/tasks.mjs:359 | — | **否** | — |
| `TASK_MILESTONE_UNKNOWN` | core/tasks.mjs:361 | — | 是 | 是 |
| `TASK_NOT_DONE` | core/gates.mjs:333 | — | 是 | — |
| `TASK_NOT_READY_FOR_REVIEW` | core/gates.mjs:281 | — | 是 | — |
| `TASK_PARENT_CLOSED` | core/tasks.mjs:259 | — | 是 | — |
| `TASK_PARENT_CYCLE` | core/tasks.mjs:271 | — | 是 | — |
| `TASK_PARENT_DEPTH` | core/tasks.mjs:276 | — | 是 | — |
| `TASK_PARENT_SCOPE` | core/tasks.mjs:263 | — | 是 | — |
| `TASK_PARENT_SELF` | core/tasks.mjs:253 | — | 是 | — |
| `TASK_PARENT_UNKNOWN` | core/tasks.mjs:255 | — | 是 | — |
| `TASK_PRIORITY_INVALID` | core/tasks.mjs:356 | 是 | 是 | — |
| `TASK_REVIEW_MISSING` | core/gates.mjs:342 | — | 是 | 是 |
| `TASK_ROLE_INVALID` | core/tasks.mjs:315 | — | **否** | — |
| `TASK_SCOPE_EMPTY` | core/tasks.mjs:329 | — | **否** | — |
| `TASK_SCOPE_INVALID` | core/tasks.mjs:341 | 是 | 是 | 是 |
| `TASK_SCOPE_OVERLAP` | core/tasks.mjs:423 | 是 | 是 | 是 |
| `TASK_SOURCE_INVALID` | core/tasks.mjs:290<br>core/tasks.mjs:292<br>core/tasks.mjs:295<br>core/tasks.mjs:301<br>core/tasks.mjs:305 | — | 是 | 是 |
| `TASK_STATUS_INVALID` | core/tasks.mjs:326 | 是 | 是 | — |
| `TASK_UNKNOWN` | core/gates.mjs:277 | — | 是 | — |
| `TASK_VERIFICATION_EMPTY` | core/tasks.mjs:353 | — | **否** | — |
| `WRITABLE_FAIL` | core/doctor.mjs:64 | — | 是 | — |

### 2.5 从未被执行过的 9 个

`TASKS_EMPTY`、`TASKS_PARSE`、`TASK_SCOPE_EMPTY`、`TASK_ROLE_INVALID`、`TASK_VERIFICATION_EMPTY`、`TASK_MILESTONE_EMPTY`、`ARTIFACT_UNKNOWN`、`FRONTMATTER_INVALID`、`SECTION_EMPTY`。

它们集中在两个地方：`validateTasks` 的「任务字段为空/非法」分支（`src/core/tasks.mjs:315-359`）与 `checkArtifact` 的「文档结构坏了」分支（`src/core/artifacts.mjs:135-202`）。原因是两个校验器各只有 3–4 个用例：`test/artifacts.test.mjs` 造了 4 种坏文档（缺 section、缺容器表、里程碑无退出标准、缺 front-matter），`test/tasks.test.mjs` 造了 3 种坏板子（环形依赖、scope 重叠、空验收），都没有造「空 Scope / 非法 Role / 空 verification / 未知 artifact」的坏输入。覆盖率报告里这 9 行的未覆盖区间正是它们的构造行，可交叉验证。

---

## 3. 多少个测试文件只断言成功路径

口径（可 grep 复现）：一个文件算「有负控」需满足 `throws|rejects|false)`|assert.ok(!`|`doesNotMatch`|`code === '<大写CODE>'` 任一条。

| 指标 | 数 | 占比 |
|---|---|---|
| 测试文件 | 80 | — |
| 含「某条阻塞检查必须失败」的断言 | **17** | 21% |
| 无任何阻塞检查控制 | **63** | 79% |
| **纯成功路径**（连拒绝断言也没有） | **16** | 20% |
| 文件会 spawn CLI（`bin/trellis.mjs`） | **25** | 31% |
| 走 CLI 的用例 | 110 / 320 | 35% |

纯成功路径的 16 个文件：`a2a-server`、`audit`、`cli-wiring`、`evidence-cli`、`export-a2a`、`flags`、`help-routes`、`identity`、`lease-reap`、`mcp-wiring`、`parse-cache`、`public-api`、`reindex`、`release-notes`、`session`、`task-context`。

两点值得单独说：

1. **测试基建建了但没人用。** `test/helpers.mjs:55,59` 导出 `codes()` / `failures()`（后者正是 `severity === 'fail' || 'unavailable'`），但全仓库没有任何测试调用它们（`grep -rn "failures(\|codes(" test/*.mjs` 只命中定义本身）。断言风格是每个文件手写 `.some(c => c.code === 'X')`，导致覆盖不均匀、无统一强制。
2. **CLI 面缺口没有被 0.9.58 的 `cli-wiring` 补完。** 62 个 `(command, subcommand)` 面里有 19 个从未以 CLI 形状出现在测试里：`adr {list,status,accept,reject,supersede,set-status}`、`milestone {list,status,close,reopen}`、`doc {show,check,scaffold}`、`backup`、`restore`、`verify`、`board strip`、`task cancel`、`task report-save`。其中 18 个在库层另有测试（`docs.test.mjs` 管 `adr`/`doc`，`milestone.test.mjs`、`backup.test.mjs`、`cancel.test.mjs`、`sync-skill.test.mjs`、`board.test.mjs` 各管一段），只有 `verify` 例外：`verifyTask`（`src/core/project.mjs:1984`）被 6 个文件调用，但 `trellis verify` 这个命令本身在 `test/` 里**一次都没被执行过**（`grep -rn "'verify'" test/*.mjs` 零命中）。0.9.41–0.9.56 的 `task finish` 证明「库层绿、CLI 死」是这套代码里真实存在的失效模式。

---

## 4. 覆盖率：哪些模块分支最低

冻结树上四次全量运行：`all files` 88.73–88.93 行 / 76.14–77.13 分支 / 80.22 函数（与票据给的 89/76/80 一致）。

**低于 70% 分支的 `src/` 模块：8 / 35。**

| 模块 | 行 | 分支 | 函数 |
|---|---|---|---|
| **`src/cli.mjs`** | 72.2–73.4 | **36.4–43.7** | 43.7 |
| `src/core/text.mjs` | 91.35 | 55.81 | 100 |
| `src/core/docs.mjs` | 94.33 | 56.25 | 92.31 |
| `src/core/backup.mjs` | 91.30 | 60.00 | 100 |
| `src/core/doctor.mjs` | 95.59 | 60.00 | 100 |
| `src/core/adr.mjs` | 94.19 | 65.63 | 100 |
| `src/a2a/server.mjs` | 93.39 | 66.67 | 100 |
| `src/core/frontmatter.mjs` | 92.00 | 66.67 | 100 |

无模块行覆盖低于 70%（最低 `cli.mjs` 72%）。**行覆盖率在这里是失真的**：`cli.mjs` 有 1,747 行，行为集中在一张大 `if` 分派表里，行被走到不等于分支被断言。

三个必须写进票据的事实：

1. **被事故选中的文件就是覆盖率最低的文件。** `src/cli.mjs` 分支 36–44%，且没有任何模块级地板。
2. **`cli.mjs` 的分支覆盖率本身不稳定（36.4–43.7，同一冻结树三次运行）。** 未覆盖区间在 `1306-1311` / `1341-1352`（正是 `task finish` 分派）之间**时隐时现**——`cli.mjs` 只能通过 spawn 子进程被测量，子进程覆盖率在合并时有丢失。所以「CLI 覆盖率」这个数字既低又不可复现，天然不适合当门禁。
3. **`scripts/coverage-gate.mjs:14` 的 `THRESHOLDS = { lines: 80, branches: 60, functions: 70 }` 只作用于 `all files` 一行。** 当前余量 = 8.9 行 / 17.1 分支 / 10.2 函数 pp。约束只有「全库平均」这一条：任何一个模块的退化都会被平均稀释，而**被事故选中的 `cli.mjs` 恰好是最低的那一格**。

---

## 5. 近期 6 个真实缺陷：测试本可捕获却漏掉的有几个

**结论：6/6 可捕获，0/6 在出厂时有控制。** 加 `task finish` 共 7/7 可捕获、0/7 有控制。

回放方法：把修复提交里的**源码侧**改动逐条改回去（`git show e993c2d`），跑全量套件。全部 7 条都让套件变红：

| # | 缺陷（`local-findings.md` 的 6 类 + 票面 1 类） | 修复提交 | 今天红在哪（回放实测） | 出厂时有控制？ |
|---|---|---|---|---|
| 1 | 重复 `--state done` 早退，跳过证据门 | `e993c2d` | `#1 a second done report still requires evidence` | 否（负控与修复同提交） |
| 2 | `task edit --scope` 静默吃掉 Scope 格里的散文 | `e993c2d` | `#2 editing scope refuses to delete prose in the cell` | 否 |
| 3 | `lease release` 对「已释放」报错且不写审计 | `e993c2d` | `#3 releasing an unheld lease is a success and is audited` + `refusals exit 3 and missing state exits 4` | 否 |
| 4 | `R-` 前缀不被识别为 id，被当成目录 | `e993c2d` | `#4 a record id is not mistaken for a project directory` | 否 |
| 5 | 索引陈旧时报误导性的 `RECORD_UNKNOWN` | `e993c2d` | `#5 record list and record resolve agree, and unknown names the ledger` | 否 |
| 6 | 反引号路径使 scope 授权不到任何文件 | `e993c2d` | `#6 backticked scope paths are normalised and authorise their file` | 否 |
| 7 | **CLI `task finish` 从不传 `--disposition/--gap/--decision`** | `82b2e66` | `every write command works through the CLI end to end` + `task finish accepts --disposition from the command line` + `task finish --report archives the report in the same call` | 否（`test/work-package.test.mjs:72,90` 由修复提交新增；`test/cli-wiring.test.mjs` 由 `f9fae24` 晚一个版本新增） |

**「测试本可捕获却漏掉」的答案是 6（含 finish 是 7）**，但漏掉的原因不是「测不到」：每一条都是确定性行为，构造 fixture 只需 3–20 行，回放 2 分钟就红。真正的原因是**顺序**——`git log --oneline -- test/field-defects.test.mjs` 只有一条记录，就是修复提交本身；负控是在缺陷被发现之后补的。于是 6 个旧缺陷在 0.9.47 之前一直绿着，`task finish` 在 0.9.41–0.9.56 的 15 个版本里一直绿着（覆盖它的测试 0.9.57 / 0.9.58 才出现）。

这解释了「320 全绿」能同时为真：**绿的是「库函数契约」，不是「用户能走通的路」**。

---

## 6. 逐条复现命令

```bash
# 0) 冻结快照（本文所有数字都在它上面）
git -C /Users/micoshowtime/Documents/trellis archive 63ac4c1 | tar -x -C /tmp/ta02/base
cd /tmp/ta02/base && npm test                       # ℹ tests 320 / pass 320 / fail 0

# 1) 覆盖率与模块排行（跑 3 次看稳定性）
cd /tmp/ta02/base && node --test --experimental-test-coverage | grep -E "^ℹ (tests|fail|all files)|cli\.mjs"
#   → all files 88.7–88.9 / 76.1–77.0 / 80.22；cli.mjs 分支 36.4–43.7

# 2) 阻塞 code 清单（52 恒 fail + 5 条件 fail + 1 unavailable = 58）
node /tmp/ta02/gen-callsites.mjs /tmp/ta02/base        # 打印 callsites=85 blocking-callsites=64 blocking-codes=58

# 3) 命名断言 / 纯成功路径 / CLI 面
cd /tmp/ta02/base
grep -rn "some((check) => check.code ===" test | wc -l          # 41
grep -rl "some((check) => check.code ===" test | wc -l          # 17
grep -l "bin/trellis" test/*.mjs | wc -l                        # 25
node /tmp/ta02/pure.mjs test                                    # 纯成功路径 16/80

# 4) 突变实验（58 次全量跑；下面是一次的形式）
node /tmp/ta02/worker.mjs /tmp/ta02/base /tmp/ta02/jobs-0.json /tmp/ta02/results.jsonl 0
#   → 21 个 code 变红；37 个全绿（附录 A 给完整装置）

# 5) 历史缺陷回放（7 条）
node /tmp/ta02/worker-revert.mjs /tmp/ta02/base "D1-idempotent-done-skips-gate" /tmp/ta02/revert-results.jsonl 0
#   → 7/7 exit=1；失败的用例名见 §5 表

# 6) 覆盖率门只卡总数
cd /tmp/ta02/base && sed -n '14p' scripts/coverage-gate.mjs
#   → export const THRESHOLDS = { lines: 80, branches: 60, functions: 70 };
```

（`/tmp/ta02/*.mjs` 是本轮的一次性装置，附录 A 给出源码，可直接重建。）

---

## 7. 评分：**2 / 5**

| 扣分点 | 证据 | 修复代价 |
|---|---|---|
| **−1.0** 阻塞检查的负控大面积缺失 | 58 个阻塞 code 里 37 个可被静默降级为 `warn`；31 个既没命名也没钉住（§2.2、附录 A） | 中：补 31 个 fixture/adversarial case，约 1 天；`test/helpers.mjs` 的 `failures()` 已有现成断言器 |
| **−0.5** 9 个阻塞检查从未被执行 | `TASK_SCOPE_EMPTY`/`TASK_ROLE_INVALID`/`TASK_VERIFICATION_EMPTY`/`TASKS_PARSE`/`SECTION_EMPTY`/`FRONTMATTER_INVALID`/`ARTIFACT_UNKNOWN`/`TASKS_EMPTY`/`TASK_MILESTONE_EMPTY`（§2.5） | 小：每个一个坏板子/坏文档 fixture，半天 |
| **−0.5** 覆盖率门只卡全库总数，`cli.mjs` 36–44% 仍绿 | `scripts/coverage-gate.mjs:14`；实测余量 8.9/17.1/10.2 pp；模块无地板（§4） | 小：给 `coverage-gate` 加一张模块白名单+地板（约 20 行）；难点是 `cli.mjs` 覆盖率本身不稳定，需先把 CLI 行为下沉到可测函数或改吃子进程覆盖率 |
| **−0.5** 测试形状偏成功路径 | 80 文件里 63 个无阻塞检查断言、16 个纯成功路径、只有 25 个走 CLI（§3） | 中：把 19 个未驱动 CLI 面加进 `cli-wiring` 冒烟，半天；纯成功路径的 16 个文件按「每个至少一条拒绝断言」补 |
| **−0.5** 负控的来历是「事后补」 | 7 个真实缺陷出厂时 0 控制；`test/field-defects.test.mjs` 与修复同提交，`cli-wiring` 晚一个版本（§5） | 小：把「先红后绿」写进流程——新增阻塞检查时用突变脚本自检（装置 B 一个 code 约 2 分钟） |

**为什么不是 1**：状态机一侧是真的有负控——21 条 code 被钉住，gate/evidence/lease/scope 的失败路径有真实 fixture，7 个历史缺陷今天都能回放成红，套件确定性好（冻结树上 4 次覆盖率运行 + 1 次 `npm test` 全部 320/320，无抖动）。
**为什么不是 3**：AGENTS.md 的硬约束（「每条阻塞检查必须有负控制」）在 53% 的检查上不成立；而最近一次把产品打挂的 `task finish`，正好落在覆盖率最低、CLI 覆盖最薄的那一格。以「质量评估」的用途看，这套测试目前**不能作为「没有回归」的证据**，只能作为「库契约没坏」的证据。

---

## 8. 附录 A — 突变装置（可直接重建）

### A.1 枚举 check 发射点（`gen-callsites.mjs`，核心 30 行）

```js
// 对每个 makeCheck/add/check 调用，取第 1 个参数里的 code 字面量与第 2 个参数的字节区间
const re = /(?<![\w.$])(makeCheck|add|check)\(/g;
// 平衡括号扫描取整段实参 → 顶层逗号切分 → args[0]=code, args[1]=severity 表达式
// 输出 [{ code, sites: [{ file, line, sevText, sevStart, sevEnd }] }]
```

### A.2 突变 worker（`worker.mjs`，全量 40 行）

```js
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const [base, jobsFile, outFile, idxRaw] = process.argv.slice(2);
for (const job of JSON.parse(fs.readFileSync(jobsFile, 'utf8'))) {
  const dir = path.join('/tmp/ta02', `w${idxRaw}`, `run-${job.id}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(base, dir, { recursive: true });          // 每个 job 一份干净树
  for (const site of job.sites) {                      // 把 'fail'/'unavailable' 换成 'warn'
    const file = path.join(dir, site.file);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, site.sevStart) + "'warn'" + text.slice(site.sevEnd));
  }
  let exit = 0, stdout = '';
  try {
    stdout = execFileSync(process.execPath, ['--test', '--test-concurrency=4'],
      { cwd: dir, encoding: 'utf8', timeout: 420_000, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) { exit = error.status ?? 'error'; stdout = `${error.stdout ?? ''}${error.stderr ?? ''}`; }
  const failed = [...stdout.matchAll(/^\s*✖ (.+?) \(\d/gm)].map((m) => m[1]).slice(0, 40);
  fs.appendFileSync(outFile, `${JSON.stringify({ id: job.id, code: job.code, exit, failed })}\n`);
  fs.rmSync(dir, { recursive: true, force: true });
}
```

- 分片：58 个 job 按 `i % 4` 分给 4 个 worker，各持独立副本，互不干扰；单次 83–125 s，总墙钟约 25 min。
- 判定：`exit !== 0` 即「有测试钉住了该 code 的严重级」。附带的失败用例名可用于定位是哪条测试在钉。
- 自检：脚本对每个 job 断言突变确实改变了文件（`next !== text`），否则抛错；`sevText` 起始必须是引号（除非是三元表达式，此时整段替换）。

### A.3 结果分布

| 结果 | 数 | code |
|---|---|---|
| 变红（有钉住） | **21** | `ARTIFACT_MISSING CONTAINERS_TABLE_INVALID DECISION_OPEN DECISION_UNFULFILLED EVIDENCE_BROKEN EVIDENCE_MISSING EVIDENCE_STALE GAP_OPEN GATE_STALE MILESTONE_EXIT_MISSING PLAN_UNCOVERED RESEARCH_REQUIRED_OR_WAIVE ROW_MISALIGNED SECTION_MISSING STATE_BROKEN TASK_DEPENDENCY_UNKNOWN TASK_MILESTONE_UNKNOWN TASK_REVIEW_MISSING TASK_SCOPE_INVALID TASK_SCOPE_OVERLAP TASK_SOURCE_INVALID` |
| 全绿（无钉住） | **37** | 见 §2.2 列表 |

---

## 9. 附录 B — 局限与推翻条件

1. **突变只测「严重级」，不测「检查是否必要」。** 一个 code 即使钉住了 `fail`，也可能测的是一条永远不该失败的路径。更强的做法是「删除突变」（把整条 `add(...)` 删掉）或对 fixture 做变异；本轮没做，因为 58 个 code 的严重级口径已经足够回答票据问题。
2. **`cli.mjs` 的覆盖率数字不可复现（36.4–43.7）。** 原因推断为子进程覆盖率合并丢失（同一冻结树、三次运行、未覆盖区间在 `task finish` 分派段落上抖）。因此 §4 只拿它做「最低模块」的定性结论，不拿它做精确趋势。
3. **`TASKS_PARSE` 的语义是 `unavailable` 而非 `fail`。** 我按 `hasBlocking` 把它计入阻塞；若票据只算 `fail` 字面量，总数应为 57。
4. **「6 个真实缺陷」取自 `.scratch/agent-collab-efficiency/local-findings.md` 的「0.9.47 之前修复的 6 个缺陷」。** 若父票据指的是另外 6 个（例如 0.9.48 的 `evidence show/derive` 串线），回放结论需重跑；方法（装置 C）不变。
5. **推翻条件**：若给 `test/` 加上「每条阻塞 code 必须有一条让退出码非零的用例」的自动扫描并证明 58/58 全覆盖，则 §2 的 −1.0 与 §3 的 −0.5 应撤回，评分回到 4；若另有证据表明 `cli.mjs` 的 36% 分支已由外部集成测试覆盖（仓库内无此证据），则 §4 的 −0.5 应减半。
