# 01 — 负控是「钉住」还是仅「命名」

Type: research · Status: answered · Researched: 2026-12-14 18:10–19:05 +08
票据：`.scratch/quality-round-2/issues/01-negative-controls-pinned.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `2d06c42`（v0.9.73），369 个用例
对照基线：`.scratch/quality-assessment/research/02-test-effectiveness.md`（R1，@ `63ac4c1`，v0.9.61，320 个用例）
约束：只读仓库（唯一写入是本文件）。所有突变在 `/tmp` 的一次性副本上做。
研究方式：`research` skill 要求开后台 agent，但本会话委派深度已用尽（父 agent → 本 agent 即上限），故直接执行。

---

## 结论（先给答案）

**一句话：整改把「命名」从 20/58 做到 56/58，但「钉住」没动——实测 20/58（34.5%），与第一轮的 21/58（36.2%）持平。** 命名涨的那 36 条，全部落在只断言「这个 code 出现了」的用例上；把对应 severity 从 `fail` 改成 `warn`，369 个用例仍然 369/369 全绿。

| 口径 | 第一轮（@ `63ac4c1`） | 本轮（@ `2d06c42`） | 变化 |
|---|---|---|---|
| 阻塞检查 code | 58 | 58 | 0 |
| 命名（test/ 有断言点到名字） | 20/58 | **56/58** | +36 |
| **钉住**（severity 改 `warn` 后全量套件变红） | 21/58 | **20/58** | **−1** |
| 命名但未钉住 | 6 (+1 边缘) | **36** | +30 |
| 既未命名也未钉住 | 31 | **2** | −29 |
| 声称 | — | 「53/53 有命名控制」 | 数对不上（见 §5） |

四个必须写进票据的事实：

1. **钉住率没变。** 第一轮 21 个钉住的 code，本轮 20 个仍然钉住，1 个（`GAP_OPEN`）掉出——且它是第一轮的**假阳性**：`GAP_OPEN` 与 `DECISION_OPEN` 共用同一个发射点（`src/core/gates.mjs:310`，severity 是同一个三元式），第一轮按「改发射点文本」的装置改这个三元式时把两条一起降级了，`DECISION_OPEN` 的用例红了就被记成 `GAP_OPEN` 也红了。按运行时 code 逐条降级后，`GAP_OPEN` 单独降级 → 全绿。
2. **56 个有名字的 code 里，36 个只是「名字」。** `test/blocking-checks.test.mjs` 的 `expectCode()` 只断言 `codes.includes('X')`，从头到尾没有一条断言读 `severity`。这个文件新增的 26 个「只有一个断言点名」的 code 里，只有 3 个（`TASK_DEPENDENCY_UNKNOWN`、`TASK_MILESTONE_UNKNOWN`、`TASK_SOURCE_INVALID`）因为别处（退出码/异常）有断言而被钉住，其余 23 个是纯命名。
3. **整改自带的审计脚本 `scripts/negative-controls.mjs --run` 从来没有跑出过一条结果，而且它会把仓库改坏。** 三个缺陷叠在一起（§4）：(a) 无未命名 code 时 `--run` 是空操作（守卫 `unnamed.length > 0`），所以 `npm run check:negatives -- --run` 在当前树上什么也不做；(b) 一旦有未命名 code，第 92 行把 `row.id`（字符串）传给 `suiteGoesRed(copy, code)`，后者立即 `code.files is not iterable` 抛 TypeError；(c) 即使把它改成传整行，`row.files` 是指向**仓库本体**的绝对路径，突变被写回 `src/`，而套件跑在未改动的临时副本里——每个 code 都会被报成 `GREEN (no control)`，同时真实仓库被永久降级。我在隔离副本里把 (b) 修掉后实测：`SECTION_MISSING`（第一轮证实钉住）被报 `GREEN`，且 `src/core/artifacts.mjs` 的 sha256 改变、留下 5 处 `'warn'`。
4. **「53」这个总数也是仪器盲区，不是代码事实。** 阻塞 code 实际是 **58**。脚本的 `/(?:makeCheck|add)\(\s*'([A-Z_]+)'\s*,\s*'([a-z]+)'/` 只认**字面量** severity，所以完全看不见 5 个条件式（`X ? 'fail' : 'warn'`）发射点；另用 `grep -rl` 判断「命名」，把注释也算成名字。于是它报 `blocking codes: 53; named in tests: 53; unnamed: 0`，而真相是 **56/58** 有断言命名，其中两条是假的：`EVIDENCE_INCONCLUSIVE` 在 `test/` 里 0 次出现，`LOCK_UNREADABLE` 只在 `test/blocking-checks.test.mjs:387` 的一句注释里出现。

---

## 1. 口径与装置

沿用第一轮的三个词，只把「钉住」做实：

- **命名** = `test/` 里有一行非注释代码出现该 code 字面量（本轮同时记录是不是断言、在哪些文件）。同第一轮口径，并额外标出「只有注释」。
- **钉住** = 把该 code 的**每一个**阻塞发射点降到 `warn` 后，跑**全量** `node --test`，退出码非 0。同第一轮判据。
- **阻塞** = `hasBlocking()` 的口径：`fail` 或 `unavailable`（`src/core/checks.mjs:18`）。

装置：**在唯一咽喉处降级**。仓库里所有检查都经由 `src/core/checks.mjs` 的 `makeCheck(code, severity, message, extra)` 构造（`add(...)` 三个包装也都走它），因此每个 job 只在副本的 `checks.mjs` 里插入

```js
const DOWNGRADED = new Set(['<CODE>']);
export function makeCheck(code, severity, message, extra = {}) {
  if (DOWNGRADED.has(code) && (severity === 'fail' || severity === 'unavailable')) severity = 'warn';
  ...
```

然后 `node --test --test-concurrency=2` 跑全量（369 用例）。这比第一轮「按源码文本替换发射点」更强：它不依赖能否把发射点解析成文本，自动覆盖多行调用与条件式，并且**按运行时 code 隔离**——共用同一发射点的 `DECISION_OPEN` / `GAP_OPEN` 不再互相污染（这正是第一轮 21 里那 1 个假阳性的来源）。

- 枚举器（平衡括号扫描 `makeCheck(`/`add(`/`check(`，保留三元 severity 文本）：87 个调用点 → 64 个阻塞发射点 → **58 个阻塞 code**，与第一轮一致。
- 校准：先用两条已知答案做冒烟（`SECTION_MISSING` 应红、`TASK_CYCLE` 应绿），结果红/绿各如其分，才开始批量跑。
- 基线：未突变的副本 `node --test` = 369 tests / 369 pass / 0 fail，47.6 s。
- 规模与时长：58 个 code × 全量套件。先 5 路并行 20 个，后 9 路并行 38 个；单次全量 60 s（单跑）到 ~250 s（9 路争用）。**实际墙钟 18:11–19:02，约 51 分钟，超出 40 分钟预算约 10 分钟**；代价是换到 **58/58 全覆盖，未测 0 个**（不是子集）。
- 没有跑 `scripts/negative-controls.mjs --run`（原因见 §4：它一跑就报 TypeError 并改坏 `src/`）。跑了它的**只读**清单模式，输出原文：

```
$ node scripts/negative-controls.mjs
blocking codes: 53; named in tests: 53; unnamed: 0
```

票据允许「或等价突变装置」，本文用的是等价装置。

---

## 2. 逐条明细（58 个）

`blk` = `test/blocking-checks.test.mjs`。`命名` 列取自断言级扫描（注释不算）；`证据` 列对红行给出触发的那条用例名，对绿行给出「全量套件在该降级下仍全绿」。

| code | 命名 | 降级后套件 | 证据 |
|---|---|---|---|
| `ACCEPTANCE_EMPTY` | 是（tasks） | 绿 | 369/369 全绿 |
| `ARTIFACT_MISSING` | 是（g1-waiver） | **红** | ✖ check failures are ok:false with checks in data, not an error field |
| `ARTIFACT_UNKNOWN` | 是（blk） | 绿 | 369/369 全绿 |
| `CONTAINERS_TABLE_INVALID` | 是（artifacts） | **红** | ✖ ARCHITECTURE.md needs a Containers table with the three columns |
| `CONTAINERS_TABLE_MISSING` | 是（blk） | 绿 | 369/369 全绿 |
| `DECISION_OPEN` | 是（cli、questions、records、report） | **红** | ✖ G6 fails while a decision record is open |
| `DECISION_UNFULFILLED` | 是（records） | **红** | ✖ G6 fails when a required decision has no follow-up task |
| `EVIDENCE_BROKEN` | 是（help-doctor） | **红** | ✖ doctor fails on a missing project and a corrupt evidence log |
| `EVIDENCE_FAIL` | 是（compact、evidence-retract） | 绿 | 369/369 全绿 |
| `EVIDENCE_INCONCLUSIVE` | 否（0 处） | 绿 | 369/369 全绿 |
| `EVIDENCE_MISSING` | 是（gates） | **红** | ✖ a task cannot be done without passing evidence |
| `EVIDENCE_NO_PASS` | 是（blk） | 绿 | 369/369 全绿 |
| `EVIDENCE_PLAN_EMPTY` | 是（blk） | 绿 | 369/369 全绿 |
| `EVIDENCE_STALE` | 是（finish、tree-drift） | **红** | ✖ evidence records its commit and verify warns after HEAD moves |
| `FRONTMATTER_INVALID` | 是（blk） | 绿 | 369/369 全绿 |
| `FRONTMATTER_MISSING` | 是（artifacts） | 绿 | 369/369 全绿 |
| `GAP_OPEN` | 是（records） | 绿 | 369/369 全绿 |
| `GATE_STALE` | 是（cli-fixes、health、stale-gate） | **红** | ✖ status still reports a stale gate after the gate-changes reuse |
| `LEASES_BROKEN` | 是（faults） | 绿 | 369/369 全绿 |
| `LOCK_UNREADABLE` | 否（仅注释 `blk:387`） | 绿 | 369/369 全绿 |
| `MILESTONE_EXIT_MISSING` | 是（artifacts） | **红** | ✖ every milestone needs an exit criterion |
| `MILESTONE_MISSING` | 是（blk） | 绿 | 369/369 全绿 |
| `PLAN_UNCOVERED` | 是（milestone） | **红** | ✖ G3 is blocked when an active milestone has uncovered criteria |
| `RESEARCH_REQUIRED_OR_WAIVE` | 是（g1-waiver） | **红** | ✖ G1 without RESEARCH fails unless a human waives it |
| `ROW_MISALIGNED` | 是（table-pipe） | **红** | ✖ a genuinely misaligned row is reported as ROW_MISALIGNED |
| `SECTION_EMPTY` | 是（blk） | 绿 | 369/369 全绿 |
| `SECTION_MISSING` | 是（artifacts） | **红** | ✖ a missing required section is a failure |
| `STATE_BROKEN` | 是（faults、help-doctor） | **红** | ✖ a corrupt state is reported, not thrown by doctor |
| `TASKS_BROKEN` | 是（blk） | 绿 | 369/369 全绿 |
| `TASKS_EMPTY` | 是（blk） | 绿 | 369/369 全绿 |
| `TASKS_PARSE` | 是（blk） | 绿 | 369/369 全绿 |
| `TASKS_TABLE_MISSING` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_ACCEPTANCE_EMPTY` | 是（tasks） | 绿 | 369/369 全绿 |
| `TASK_CYCLE` | 是（tasks） | 绿 | 369/369 全绿 |
| `TASK_DEPENDENCY_UNKNOWN` | 是（blk） | **红** | ✖ task edit updates fields, validates dependencies and is audited |
| `TASK_DEPENDS_ON_SELF` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_ID_DUPLICATE` | 是（task-add） | 绿 | 369/369 全绿 |
| `TASK_MILESTONE_EMPTY` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_MILESTONE_UNKNOWN` | 是（blk） | **红** | ✖ task add writes the task board |
| `TASK_NOT_DONE` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_NOT_READY_FOR_REVIEW` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_PARENT_CLOSED` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_PARENT_CYCLE` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_PARENT_DEPTH` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_PARENT_SCOPE` | 是（parent） | 绿 | 369/369 全绿 |
| `TASK_PARENT_SELF` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_PARENT_UNKNOWN` | 是（blk、parent） | 绿 | 369/369 全绿 |
| `TASK_PRIORITY_INVALID` | 是（selection） | 绿 | 369/369 全绿 |
| `TASK_REVIEW_MISSING` | 是（gates） | **红** | ✖ G6 is blocked until every task has passed G5 |
| `TASK_ROLE_INVALID` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_SCOPE_EMPTY` | 是（blk） | 绿 | 369/369 全绿 |
| `TASK_SCOPE_INVALID` | 是（claim-paths、security） | **红** | ✖ an unsafe scope on the board is a validation failure |
| `TASK_SCOPE_OVERLAP` | 是（gates、tasks） | **红** | ✖ an edit that introduces a new conflict is still refused |
| `TASK_SOURCE_INVALID` | 是（blk） | **红** | ✖ an invalid source is refused |
| `TASK_STATUS_INVALID` | 是（drift） | 绿 | 369/369 全绿 |
| `TASK_UNKNOWN` | 是（blk、error-hints） | 绿 | 369/369 全绿 |
| `TASK_VERIFICATION_EMPTY` | 是（blk） | 绿 | 369/369 全绿 |
| `WRITABLE_FAIL` | 是（blk） | 绿 | 369/369 全绿 |

**计数：红 20 / 绿 38。命名（断言级）56 / 58。**

---

## 3. 未钉住清单（38 个）

按第一轮的说法，这 38 个 code 可以**静默降级为 `warn`** 而 369 个用例全绿。其中 23 个唯一的名字就是 `blocking-checks.test.mjs` 里那条「它会响」的断言。

**只被 `blocking-checks.test.mjs` 命名、且未钉住（23）**

```
ARTIFACT_UNKNOWN CONTAINERS_TABLE_MISSING EVIDENCE_NO_PASS EVIDENCE_PLAN_EMPTY
FRONTMATTER_INVALID MILESTONE_MISSING SECTION_EMPTY
TASK_DEPENDS_ON_SELF TASK_MILESTONE_EMPTY TASK_NOT_DONE TASK_NOT_READY_FOR_REVIEW
TASK_PARENT_CLOSED TASK_PARENT_CYCLE TASK_PARENT_DEPTH TASK_PARENT_SELF
TASK_ROLE_INVALID TASK_SCOPE_EMPTY TASK_VERIFICATION_EMPTY TASKS_BROKEN
TASKS_EMPTY TASKS_PARSE TASKS_TABLE_MISSING WRITABLE_FAIL
```

（`LOCK_UNREADABLE` 的那个「名字」在 `test/blocking-checks.test.mjs:387` 只是一句注释：`// LOCK_UNREADABLE is the one blocking check still without a control`。脚本用 `grep -rl` 计数，注释算命中，所以它一直是「named」。）

**被其他测试文件命名、但只是存在性断言、未钉住（13）**

```
ACCEPTANCE_EMPTY(tasks) EVIDENCE_FAIL(compact,evidence-retract) FRONTMATTER_MISSING(artifacts)
GAP_OPEN(records) LEASES_BROKEN(faults) TASK_ACCEPTANCE_EMPTY(tasks) TASK_CYCLE(tasks)
TASK_ID_DUPLICATE(task-add) TASK_PARENT_SCOPE(parent) TASK_PRIORITY_INVALID(selection)
TASK_STATUS_INVALID(drift) TASK_UNKNOWN(blk,error-hints) TASK_PARENT_UNKNOWN(blk,parent)
```

**没有任何断言命名（2）**

```
EVIDENCE_INCONCLUSIVE   test/ 里 0 次出现
LOCK_UNREADABLE         只在注释里出现
```

---

## 4. 审计脚本本身：`--run` 跑不起来，且会改坏仓库

`scripts/negative-controls.mjs`（98 行，2026-12-14 随 0.9.66 新增）有三处缺陷，互为掩护：

| # | 位置 | 现象 |
|---|---|---|
| 1 | `:83` 守卫 `if (shouldRun && unnamed.length > 0)` | 当前树 unnamed=0 → `--run` **直接跳过循环**，打印完清单就退出。所以「`npm run check:negatives -- --run` 可复跑审计」在今天是一次空操作。 |
| 2 | `:92` `await suiteGoesRed(copy, row.id)` | 传的是**字符串 id**，而 `suiteGoesRed(copy, code)` 在第一行就用 `code.files`（`:56`）。一旦真有未命名 code，立刻 `TypeError: code.files is not iterable`。这条路径从未被跑通过。 |
| 3 | `:56-62` 用 `row.files`（来自 `sources()` 的**仓库绝对路径**）`readFile`/`writeFile` | 突变写进的是**仓库本体**，不是 `copy`。套件在未突变的 `copy` 里跑，于是**每个 code 都会被判绿**，同时真实工作树的 severity 被永久改成 `warn`，脚本没有任何恢复逻辑。 |

现场复现（在 `/tmp/nc2/scriptcopy` 的整份副本上做，未触碰仓库）：

```
# 只改 :83 的守卫，让它对已命名的 code 也跑；其余一字未动
$ node scripts/neg-repro.mjs --run --code SECTION_MISSING
blocking codes: 1; named in tests: 1; unnamed: 0
TypeError: code.files is not iterable
    at suiteGoesRed (neg-repro.mjs:56:27)

# 再把 :92 的 row.id 改成 row（只修这一个 bug），SECTION_MISSING 第一轮是钉住的
$ node scripts/neg-repro.mjs --run --code SECTION_MISSING
  SECTION_MISSING              GREEN (no control)      ← 假阴性
$ shasum src/core/artifacts.mjs   # 前后不同，留下 5 处 'warn'
```

另外三处不致命但说明这套器具没过过眼：

- `:58` `.replaceAll(\`'${code.id}'\`, \`'${code.id}'\`)` 是**自己替换自己**的死代码。
- 判「命名」用 `grep -rl`（`:51`），把注释、文档字符串都算名字——于是 `LOCK_UNREADABLE` 靠一句注释通过。
- 枚举用单行字面量正则（`:40`），看不见条件式 severity → 少 5 个 code（`ARTIFACT_MISSING`、`DECISION_OPEN`、`EVIDENCE_INCONCLUSIVE`、`GAP_OPEN`、`PLAN_UNCOVERED`）。**这 5 个里恰好藏着唯一一个真正无名的 `EVIDENCE_INCONCLUSIVE`。**

结论：`test/blocking-checks.test.mjs` 是手写 fixture（真的让 9 个从未执行的检查执行了一次，这一点是实打实的改善），但配套的「可复跑审计」是**从未运行过的代码**；用它来支撑「53/53」，等于用一件没通电的仪器出报告。

---

## 5. 「53/53 有命名控制」这个数怎么来的

| 声称 | 实际 |
|---|---|
| 53 个阻塞 code | **58**（少 5 个条件式 code，脚本正则的盲区） |
| 53/53 有命名控制 | **56/58** 有断言命名；53 个可见 code 里 `LOCK_UNREADABLE` 只有注释，被 `grep` 记成命中 |
| unnamed: 0 | 可见集合里确实是 0；但**盲区里的 `EVIDENCE_INCONCLUSIVE` 0 次出现**，是被仪器藏起来的第 2 个「无名」 |
| 命名控制 = 控住 | 命名 ≠ 钉住：36 个命名但未钉住；钉住 20/58 |

CHANGELOG 0.9.66 写的「negative controls for 53 blocking checks … Every blocking check now has a case that makes it fire」——前半句在「让它响」的意义上对（除 `EVIDENCE_INCONCLUSIVE`、`LOCK_UNREADABLE`），后半句「every blocking check」在 58 的计数下不成立。

---

## 6. 与第一轮 21/58 的对照

| | 第一轮 @ `63ac4c1` | 本轮 @ `2d06c42` |
|---|---|---|
| 钉住 | 21 | **20** |
| 名单差异 | — | 第一轮的 21 里 20 个仍红；**`GAP_OPEN` 由红转绿** |
| 原因 | 装置按「发射点」改文本 | 装置按「运行时 code」降级 |

`GAP_OPEN` 的机制：`src/core/gates.mjs:310` 只有一个 `makeCheck(...)`，code 与 severity 都是三元式：

```js
makeCheck(
  record.kind === 'decision' ? 'DECISION_OPEN' : 'GAP_OPEN',
  record.kind === 'decision' || record.severity === 'high' ? 'fail' : 'warn',
  ...
)
```

第一轮装置对 `GAP_OPEN` 的 site 判断是「三元 severity → 整段替换成 `'warn'`」，这一改同时把 `DECISION_OPEN` 降级；`DECISION_OPEN` 的用例（「G6 fails while a decision record is open」）红了，就被记成了 `GAP_OPEN` 也钉住。本轮在 `makeCheck` 里按**运行时 code** 拦截，`GAP_OPEN` 单独降级 → 369/369 全绿。所以第一轮真实钉住应是 20/58，本轮维持 20/58。

净变化：**命名 +36，钉住 0**。第一轮 §2.3 点名的 6 个「命名 ≠ 钉住」（`TASK_CYCLE`、`TASK_ID_DUPLICATE`、`TASK_ACCEPTANCE_EMPTY`、`TASK_PRIORITY_INVALID`、`TASK_STATUS_INVALID`、`FRONTMATTER_MISSING`）**一个都没被钉住**，仍在本轮绿名单里。

---

## 7. 局限与推翻条件

1. 装置测的是**严重级**，不测「这条检查是否该存在」。删掉整条 `add(...)` 的「删除突变」没做（同第一轮 §9.1）。
2. 用 `makeCheck` 咽喉降级与「按源码文本改 severity」在语义上等价（`add` 包装同样经过 `makeCheck`）；我核对过 `src/` 里唯一绕过 `makeCheck` 的检查是 `src/cli.mjs:1454` 的 `NODE_VERSION`（`{code:'NODE_VERSION', severity: node>=20?'pass':'fail'}`），它只在 node<20 时阻塞，且**不在** 58 个阻塞 code 的枚举内——若要严格覆盖「所有可能阻塞的 code」，应计入并单列（当前 node v26.5.0 下不可触发）。
3. 只跑了 `node --test`（= `npm test`），没有在 `npm run check` / CI 的其他步骤上验证「红」；若 CI 另有门禁覆盖，结论需要在那边再核。
4. 40 分钟预算被超出约 10 分钟（实际 ~51 分钟）以换 58/58 全覆盖；若按预算在 18:50 硬切，当时只能报子集（18:52:51 的实测进度是 38/58，其余应标「未测」）。本文选择跑完并如实标注超时，未测 0 个。
5. **推翻条件**：若把 36 个未钉住的 code 各补一条「severity 改 warn 后某条用例必须失败」的断言，且新装置能在干净树上复现 58/58 全红，则本文 §0 第 1、2 条与「命名 ≠ 钉住」的结论应撤回。修复优先级建议：先修 `scripts/negative-controls.mjs` 的 3 个缺陷（或删掉 `--run` 只留清单），再补 `test/blocking-checks.test.mjs` 的断言——把每条 `expectCode(dir, 'X')` 改成 `expectCode(dir,'X') && assert.equal(severityOf('X'),'fail')` 只会让测「有没有响」变成测「会不会拦」，但**仍不会在降级后变红**（因为断言读的是当前值）；真正的修法是加一条「让 X 拦住一次调用（退出码 3 / `GATE_BLOCKED`）」的用例。

---

## 8. 复现命令

```bash
# 0) 基线指纹（本轮全部测量都在它的副本上）
cd /Users/micoshowtime/Documents/trellis && git rev-parse --short HEAD   # 2d06c42
# src|test|bin 合并 sha256 = 45928eac4e7345c36cea7e8552a4f6e87c8713b1efeff301a0c21953c793af87（129 文件）
node --test                                                              # 369 pass
rsync -a --exclude .git --exclude .scratch ./ /tmp/nc2/base/

# 1) 阻塞 code 清单（平衡括号枚举器，能看见三元 severity）
node /tmp/nc2/enumerate.mjs /tmp/nc2/base     # blockingCodes 58 / blockingCallSites 64

# 2) 单个 code 的突变（改副本 src/core/checks.mjs 的 makeCheck 咽喉，再跑全量）
echo '["SECTION_MISSING"]' > /tmp/nc2/job.json
node /tmp/nc2/worker.mjs /tmp/nc2/job.json /tmp/nc2/out.jsonl 0 /tmp/nc2/base

# 3) 自带脚本的只读模式（输出 53/53/0，与 58 对照）
node scripts/negative-controls.mjs

# 4) 复现 --run 的 TypeError 与「把仓库改坏」（只在副本里做）
cp -R /tmp/nc2/base /tmp/nc2/scriptcopy && cd /tmp/nc2/scriptcopy
# 把 :83 守卫改成对 rows 循环、:92 改 row（其余不动），再跑
node scripts/neg-repro.mjs --run --code SECTION_MISSING
```

装置源码（一次性、在 `/tmp`，未进仓库）：

- `/tmp/nc2/enumerate.mjs` — 平衡括号枚举 `makeCheck`/`add`/`check` 的 code×severity 发射点。
- `/tmp/nc2/worker.mjs` — 复制冻结树 → 在 `checks.mjs` 的 `makeCheck` 里插入 `DOWNGRADED` 单元素集合 → 跑 `node --test --test-concurrency=2` → 记录 exit 与失败用例名 → 删副本。
- `/tmp/nc2/queue-worker.mjs` — 同一装置的队列版（9 路动态取码）。
- `/tmp/nc2/results*.jsonl` — 每次运行的原始结果（58 条有效 + 若干被丢弃的 harness 噪声行）。

---

## 9. 一句话给报告作者

第一轮说「命名 ≠ 钉住」；整改把「命名」补到了 56/58，但**没有把它变成「钉住」**：`test/blocking-checks.test.mjs` 的每条用例都只证明「检查会响」，而 `scripts/negative-controls.mjs --run` 这件「可复跑审计」既从没跑通、又会把仓库改坏、还看不见 5 个 code。**钉住：20/58，与第一轮的 21/58 实质持平（那 1 个还是第一轮自己的假阳性）。**
