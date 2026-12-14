# 01 — 复核 0.9.82 的 hint、文档语义断言与 `task answer` 输出

Type: research · Status: done · Researched: 2026-12-15 03:31–03:45 +08
票据：`.scratch/quality-round-5/issues/01-hints.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `80b3d56`（`v0.9.82` tag `d39fe33` + 一轮质量报告提交），393 个用例
对照：`.scratch/quality-round-4/research/01-hints-docs.md`（73 可执行 / 10 方向可疑 / 1 错误）
约束：只读仓库（唯一写入是本文件）；所有 harness、临时项目与突变副本都在 `/tmp/r5-hints/`。

---

## 0. 结论（先给答案）

1. **按第四轮 harness 的 exit-code 判据：84 可执行 / 0 方向可疑 / 0 错误。** 84 条 hint 共 85 条反引号命令，全部有完整 `trellis ...` 命令；干净项目里 exit 0 有 68 条、exit 3 有 16 条、exit 4 有 1 条，**exit 2 为 0**。上轮 10 条 B2 现在都不再 USAGE；`ADR_STATUS_MISSING` 的触发态也按新提示重判通过（补 `## Status` 后再 `adr set-status`，见 §1.4），所以上轮那 1 条错误消失。
2. **但“10 条都修好了”不成立。** 把这 10 条逐条放进**各自触发状态**复跑，5 条的命令不能清除触发错误：`TASK_BLOCKED_BY_DEPENDENCY`、`TASK_STATE_LEGACY`、`TASK_STATUS_INVALID`、`TASK_FINISH_FAILED`、`EVIDENCE_REQUIRED`。其中前两条是硬失败：命令在触发状态下必然失败；后三条是分支/后续步骤失败：某个真实触发分支下，提示的动作仍留下原 code。**若按票据自己的“错误 = 触发状态下方向错”，沿用第四轮对 `ADR_STATUS_MISSING` 的复判口径，三分类应记 79 / 0 / 5；84/0/0 只是退出码读数，不是“提示能修复错误”的证明。** 详见 §1.3–§1.5。
3. **负控有效，但只证明能抓 exit 2。** 临时副本里删掉 `EVIDENCE_REQUIRED` 的 `--by`，`node --test test/error-hints.test.mjs` 变红（exit 1，9 个用例中 1 个失败），失败信息正是该 hint 的 `evidence add needs --by <role>:<name>`；仓库未改。新增行为测试只把 `exit 2` 当失败（`test/error-hints.test.mjs:125`），所以上面 5 条 exit 3 的方向错误全绿。完整套件 393/393 通过。
4. **文档语义断言已加，但仍是窄字面断言，且 README 仍与自己断言的行为矛盾。** `next` 的 cap/`tasksTotal`/`truncated` 在 SPEC 有、代码也真的返回；`task ask` 不改状态在 SPEC 有、代码也如此，但 `README.md:401-403`、`README.zh.md:313-314`、`AGENTS.md:55` 仍写“task ask blocks the task / 回答后回到原状态”。测试只读 SPEC 和 README 的一个旧短语，抓不到。CHANGELOG 的两处更正（9 个测试契约、73 可执行）都在且已核实；但 0.9.82 的“a hint that cannot be executed is now a test failure”仍只覆盖缺参，不覆盖方向错。
5. **`task answer` 输出正确**：人类输出 `answered R-001; T-001 is in_progress`，JSON 的 `data.task.status` 是 `in_progress`（见 §4）。

---

## 1. (a) hint 全量重算与触发态复核

### 1.1 方法

- 入口是 `src/core/hints.mjs` 的 `HINTS`：**84 条**。`TASK_BEFORE_PLAN` 以 `{ gate: 'G2' }` 求值；除 `TASK_STATE_LEGACY` 有两条命令外，其余各一条，共 85 条。
- 按第四轮口径，在干净项目（`trellis init`）的**每条 hint 独立副本**中执行反引号命令；cwd 为副本，命令尾部补 `--dir 副本`。
- 占位符替换沿用第四轮：`<T-NNN>`→T-001、`<Gx>`→G1、`<R-NNN>`→R-001、`<EV-id>`→EV-0001、`<role>:<name>`→human:tester、`<actor>`→human:tester、`<paths>`→src/x.mjs、`<file>`→evidence.txt（副本内）、`<dir>`→副本、`<backup>`→有效备份、`<number>`→0001、`<ID>`→PROJECT、`<M0>`→M0、`<kind>`→test、`<cmd>`→true、`<t>/<s>/<a>/<v>`→child/src/x.mjs/accept/verify、`<hours>`→1、`<why>`→why、`<text>`→text、`<decision>`→decision、`<path>`→evidence.txt（`BACKUP_EXISTS` 时为输出目录）。
- 分类沿用第四轮：**可执行** = 所有命令 exit 0/3/4；**方向可疑** = 无完整命令或任一 exit 2；**错误** = 在需要它的真实触发状态下方向/目标错或必然失败。
- 脚本：`/tmp/r5-hints/run-hints.mjs`；原始结果：`/tmp/r5-hints/hint-results.json`、`/tmp/r5-hints/run.log`。
- 夹具说明：第一次跑得 83/1/0，唯一“可疑”是 `RESTORE_EXISTS`——`<backup>` 当时没有有效备份，`restore --from` 报 USAGE。第四轮的 `/tmp/r4-hints/backup` 是一个有效备份；我按同口径先 `trellis backup` 生成 `/tmp/r5-hints/backup` 后复跑得到 84/0/0。这是占位符夹具问题，不是 hint 缺陷。

### 1.2 三分类数字

| 分类 | 第四轮 @ `93c885c` | 本轮 @ `80b3d56`（exit-code 口径） | 变化 |
|---|---:|---:|---:|
| 可执行 | 73 / 84 | **84 / 84** | +11 |
| 方向可疑 | 10 / 84 | **0 / 84** | −10 |
| 错误 | 1 / 84 | **0 / 84**（仅把 ADR 按触发态复判） | −1 |
| 合计 | 84 | 84 | |

原始 harness 与第四轮一样是机器读数：**84/0/0**。上轮 37 条方向可疑中 27 条可执行、10 条 B2 本轮补参，**这 10 条的干净项目 exit 都不再是 2**（`TASK_STATE_LEGACY` 两条命令均 0；`TASK_FINISH_FAILED` 与 `TASK_BLOCKED_BY_DEPENDENCY` 为 3；其余为 0）。旧 73 条可执行没有出现退出码回归。

### 1.3 那 10 条在自身触发态的复核（本轮新增）

第四轮只对 `ADR_STATUS_MISSING` 做了触发态复判。本轮把同一判据延伸到被点名的 10 条，逐条构造其真实触发状态，结果如下：

| code | 干净项目 | 触发态复跑 | 判定 |
|---|---|---|---|
| `TASK_STATE_LEGACY` | 2 条命令 0/0 | 任务行 `pending`：`task report T-001 --state todo` **exit 3，仍报 `TASK_STATE_LEGACY`**（`src/core/project.mjs:1765-1766` 先拒绝旧状态行）。另一分支（对有效行尝试 `--state pending`）hint 可用；旧行分支不可用。 | **错误**（旧行分支自指失败） |
| `TASK_FINISH_FAILED` | 3（`TASK_FINISH_STATE`，干净项目未领取） | 领取后 `finish --run false` → `TASK_FINISH_FAILED`，同时写入一条 `fail` 证据；按 hint 再 `finish --run true` → **exit 3 `EVIDENCE_REQUIRED`**（失败证据仍在）。先 `evidence retract` 失败证据，再 finish 才能成功。 | **错误/不完整**（漏了 retract 失败证据） |
| `TASK_BLOCKED_BY_DEPENDENCY` | 3（`TASK_INVALID: depends on unknown task '-'`） | T-001 依赖未完成的 T-002 时 `claim` 报 `TASK_BLOCKED_BY_DEPENDENCY`；hint 的 `task edit T-001 --depends-on -` **exit 3 `TASK_INVALID`**（原 code 仍在，claim 仍被阻止）。换 `--depends-on ""` 才能清掉依赖并 claim 成功。 | **错误**（`-` 未被 editTask 当作清空） |
| `TASK_PARENT_SCOPE` | 0 | 子任务 scope 在 parent 外报 `TASK_PARENT_SCOPE`；把 `<T-NNN>` 填为报错里的 parent 并 `--scope` 补上路径后，重试 add 成功。 | 通过 |
| `EVIDENCE_REQUIRED` | 0 | 无证据触发时：hint 的 `evidence add ... pass` 后 `report done` 成功。存在 `fail` 证据触发时：按 hint 加 pass **仍 exit 3 `EVIDENCE_REQUIRED`**（`src/core/evidence.mjs:352-361` 只要失败证据有效就阻塞）；必须先 retract。 | **条件错误**（失败证据分支） |
| `EVIDENCE_ALREADY_RETRACTED` | 0 | 证据已 retract 后再 `--supersedes` 报该 code；hint 的“新建一条证据” exit 0。 | 通过 |
| `LEASE_OUT_OF_SCOPE` | 0 | `claim --paths docs/x.md` 报该 code；按 hint 编辑 scope 后再次 claim 成功。 | 通过 |
| `FOLLOWUP_SCOPE` | 0 | 跟进的 scope 超出 parent 报该 code；编辑 parent scope 后重试 `task add --follow-up-of` 成功。 | 通过 |
| `TASK_SCOPE_INVALID` | 0 | 任务行 scope 为 `../outside` 时 `claim` 报该 code；hint 的 `task edit ... --scope src/x.mjs` exit 0，scope 变为安全路径。 | 通过 |
| `TASK_STATUS_INVALID` | 0 | 任务行状态 `bogus` 时 `claim` 报该 code；hint 的反引号命令 `task report T-001 --state todo` **exit 3 `TASK_TRANSITION`**（`bogus` 不在迁移表里）；只有“fix the row”这半句手工改行可用。 | **错误**（命令半边失败；按第四轮 ADR 先例计） |
| `ADR_STATUS_MISSING` | 0 | 删掉 ADR 的 `## Status` 后直接跑命令 **exit 3 仍报 `ADR_STATUS_MISSING`**；按提示先补回 `## Status` 段，再跑 `adr set-status 0001 accepted --by human:tester` → exit 0，`accepted`。 | 通过（方向已改对） |

### 1.4 `ADR_STATUS_MISSING` 的触发态重判

第四轮计错误的根因是旧 hint 的后半句 `trellis adr new` 只新建 0002、不修好 0001。0.9.82 改成：

```text
add a "## Status" section to the ADR file, then `trellis adr set-status <number> accepted --by human:<name>`
```

实测：

```text
# 删掉 0001 的 ## Status 段
$ trellis adr set-status 0001 accepted --by human:tester ...
error ADR_STATUS_MISSING: 0001-record-architecture-decisions.md has no "## Status" section
exit = 3

# 按 hint 手工补回 “## Status / Accepted”
$ trellis adr set-status 0001 accepted --by human:tester ...
0001-record-architecture-decisions.md: accepted
exit = 0
```

**结论：不再计错误。** 反引号命令单独跑在损坏 ADR 上仍会 exit 3（因为必须先做手工修复），但提示明确写了 `then`，按完整提示操作能修好；这正是与旧 `adr new` 的区别。若坚持“反引号命令必须零前置步骤直接成功”，它会算 1 条错误，但第四轮 ADR 的先例正是命令本身方向错，而不是“需要手工前置”。

### 1.5 严格触发态计数与边界

- 只有被点名的 10 条 + `ADR_STATUS_MISSING` 做了触发态复核；其余 73 条沿用第四轮的 exit-code 结果，**未做全量触发态重跑**。
- 因此本报告同时给出两个数字：
  - **第四轮 harness 口径：84 可执行 / 0 方向可疑 / 0 错误**（可直接与 73/10/1 对比）；
  - **把“错误 = 触发状态下方向错”一致地用于这 10 条：79 可执行 / 0 方向可疑 / 5 错误**（5 条见 §1.3）。其中 `TASK_BLOCKED_BY_DEPENDENCY` 与 `TASK_STATE_LEGACY` 是硬失败，`TASK_STATUS_INVALID`、`TASK_FINISH_FAILED`、`EVIDENCE_REQUIRED` 是命令/分支失败。若只认前两条硬失败，则是 82/0/2；但后三条的命令在实际触发分支里同样不能让提示完成修复。
- 这张表不是“84 条都不可信”：它说明“exit 3”不等于“方向对”。对第 03 张评分票，Agent 可用性不应按“hint 全部可执行”直接上移。

---

## 2. (b) hint 行为测试的负控

### 2.1 基线

```text
$ node --test test/error-hints.test.mjs
ℹ tests 9
ℹ pass 9
ℹ fail 0
（约 6.7s）
```

### 2.2 负控：删掉 `--by`

在 `/tmp/r5-hints/repo-mut`（仓库副本，去掉 `.git`/`.scratch`）里把 `src/core/hints.mjs` 的

```text
EVIDENCE_REQUIRED: 'add passing evidence: `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass --by <role>:<name>`'
```

改成去掉 ` --by <role>:<name>` 的版本，然后：

```text
$ node --test test/error-hints.test.mjs
exit = 1
ℹ tests 9
ℹ pass 8
ℹ fail 1

✖ no hint command is a usage error
AssertionError: hint commands that are usage errors:
  EVIDENCE_REQUIRED: trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass
    -> error USAGE: evidence add needs --by <role>:<name>
```

**套件确实会红。** 仓库自身未被改动，`git status --short` 仍只有 `?? .scratch/quality-round-5/`；突变只发生在 `/tmp` 副本。

### 2.3 新测试的能力边界

`test/error-hints.test.mjs:83-132` 的新测试把每条 hint 命令放进一个由 `init` 创建的临时项目，按占位符替换后执行，**只有 `result.code === 2` 才记失败**（`:125`）。因此：

- 它能抓住“缺必填参数”这一类，负控证明有效；
- 它抓不住 §1.3 的 5 条 exit 3 方向错误——套件全绿；
- 它只在**同一个**临时项目里顺序执行所有命令，项目状态会串（例如 `BACKUP_EXISTS` 的 `<path>` 映射为 `x`，恰好给后面的 `RESTORE_EXISTS --from x` 造出可恢复的备份），所以它不是每条独立项目、也不是触发态测试。注释说“Run each one against an empty project”，实际是“一条共享项目”。
- 该测试也不比较“命令是否修复了它所属的错误码”，所以“可执行”与“有效”仍然被混为一谈。

---

## 3. (c) 文档语义断言、README 与 CHANGELOG

### 3.1 新增的语义断言

`test/docs-consistency.test.mjs:70-81` 新增：

```js
assert.match(spec, /tasksTotal/);
assert.match(spec, /truncated/);
assert.match(spec, /leaves the task status unchanged/);
assert.ok(!readme.includes('move a decision request to `pending`'));
assert.ok(!spec.includes('moves the task to `pending`'));
```

该文件 6/6 通过；全套 393/393 通过。断言仍是**对固定字符串的出现/缺失检查**，不是行为对照，也不读 `README.zh.md`、`AGENTS.md`。

### 3.2 三项语义的现状

| 断言 | 现状 | 结论 |
|---|---|---|
| `next` 的 `tasksTotal`/`truncated` | `SPEC.md:432-435` 明确写“最多 10 条、报 `tasksTotal`/`truncated`”；`src/core/project.mjs:521-522,555-556` 真的返回；在已过 gate 的项目里 `next --json` 实测 `kind:"tasks", tasksTotal:1, truncated:false`。 | 代码/文档一致；测试只做 SPEC 字面存在性检查（`:74-75`）。 |
| `task ask` 不改任务状态 | `SPEC.md:245-255` 写“leaves the task status unchanged”；`askTask` 只追加 decision 记录和审计，不写任务行（`src/core/project.mjs:1682-1711`）；实测 `task claim` 后 `task ask`，`task show` 仍为 `in_progress`。**但 `README.md:401-403` 仍写 `task ask` blocks the task、回答后回到提问前状态，`README.zh.md:313-314` 同样，`AGENTS.md:55` 也写 “task ask, which blocks the task”。** | **残留矛盾**：新测试只查 SPEC，抓不到 README/AGENTS 的反向教学。 |
| README 不教 `pending` | 当前 `README.md` 只有 A2A 导出表的一行 `pending (legacy)`（`:281`），没有把 pending 当作活状态的教学；四轮前那几句已删。 | 内容已清；但断言只否定一个旧句子（`:79`），措辞级，不是"README 不教 pending"的完整性质。 |

### 3.3 CHANGELOG 的四处相关陈述

- **9/10 更正已在**：`CHANGELOG.md:66`（0.9.78）现在写 `nine were test contracts`；`CHANGELOG.md:16-17`（0.9.82）明确说更正了这条。复算：`node scripts/health.mjs` 报 dead exports 33；在临时副本里去掉 `test/`+`scripts/` 作为使用者后为 42；差集正好 9 条（`compactLogs`、`HINTS`、`setMilestoneStatus`、`releaseProblems`、`changelogVersion`、`clearTaskCache`、`displayWidth`、`stripMarkdown`、`padDisplay`）。**更正与数字都成立。**
- **“73 runnable”更正已在**：`CHANGELOG.md:27-29`（0.9.81）写 `73 of them execute as written, the other ten still needed flags`；`CHANGELOG.md:16-17` 写 `0.9.81 did not make all 84 hints runnable (73 did)`。第四轮账 73 可执行与此一致。**成立。**
- **仍有一处易过度解读**：`CHANGELOG.md:11-15` 说新行为测试 “fails on exit 2 (USAGE), so a hint that cannot be executed is now a test failure”。按字面它只覆盖缺参；本轮 5 条触发态方向错误仍全绿，所以“不能执行”若被读成“不能修好错误”则不成立。
- 另：`CHANGELOG.md:29`（0.9.81）仍写 `ADR_STATUS_MISSING hint now names the real fix`；该 tag 的 hint 后半句还是 `adr new`（第四轮判定不修好 0001），0.9.82 才改成 `adr set-status`。这是历史条目的残留表述，0.9.82 正文已给出更正后的说法。

### 3.4 相邻的翻译文档残留（非票据点名）

- `README.zh.md:270` 仍是 `trellis task answer <Q-NNN> --decision <text> --by human:<name>`，缺 `--follow-up`，仍教已退休的 `<Q-NNN>`；
- `README.zh.md:313-314` 仍写 `task ask` 把任务置为阻塞、回答后回原状态。
- `test/docs-consistency.test.mjs:65-68` 只检查 `src/cli.mjs` 不含 `<Q-NNN>`，不检查中文 README。README.zh 显然长期未跟上 0.9.77 的英文修订。它不影响本票据的 `next` 断言，但影响“文档语义一致性”的评分口径。

---

## 4. (d) `task answer` 输出

在全新项目里批准 G0–G4 后：

```text
$ trellis task claim T-001 --by executor:w1
$ trellis task ask T-001 --question "which way?" --by executor:w1
asked R-001 for T-001

$ trellis task answer R-001 --decision "this way" --follow-up none --by human:alice
answered R-001; T-001 is in_progress
exit = 0
```

同一场景 `--json` 解析：

```json
{
  "ok": true,
  "data": {
    "question": { "id": "R-001", "...": "..." },
    "task": { "id": "T-001", "status": "in_progress" }
  }
}
```

人类输出与 JSON 都正确；根因修复（`answerTask` 返回 `task.status`）和回归测试 `test/records-channels.test.mjs:64` 仍在。附加验证：对已解决的 R-001 再次 `task answer --json` 返回 `RECORD_RESOLVED`（exit 3），不是 undefined。

---

## 5. 复现索引

```bash
# 干净基线 + 84 条 hint（结果在 /tmp/r5-hints/hint-results.json、run.log）
node bin/trellis.mjs init /tmp/r5-hints/base --name hints
node bin/trellis.mjs backup /tmp/r5-hints/base --out /tmp/r5-hints/backup
node /tmp/r5-hints/run-hints.mjs

# 负控：在 /tmp/r5-hints/repo-mut 删掉 EVIDENCE_REQUIRED 的 --by
cd /tmp/r5-hints/repo-mut && node --test test/error-hints.test.mjs   # exit 1，见 /tmp/r5-hints/mut.out

# 触发态复现（均用 fresh init/copy）
#   TASK_STATE_LEGACY：TASKS.md 状态改 pending，再 task report T-001 --state todo
#   TASK_FINISH_FAILED：claim 后 finish --run false，再 finish --run true
#   TASK_BLOCKED_BY_DEPENDENCY：加 T-002、T-001 --depends-on T-002，claim 后再按 hint edit --depends-on -
#   TASK_STATUS_INVALID：TASKS.md 状态改 bogus，再 task report T-001 --state todo
#   EVIDENCE_REQUIRED：先 finish --run false 产生失败证据，再 evidence add pass，再 finish
#   ADR_STATUS_MISSING：删掉 ADR 的 ## Status 段，补回后再 adr set-status 0001 accepted

# 测试
node --test test/error-hints.test.mjs test/docs-consistency.test.mjs test/records-channels.test.mjs  # 18/18
node --test                                                                                         # 393/393
node scripts/health.mjs                                                                              # dead exports 33

# 文档
grep -n "tasksTotal\|truncated" SPEC.md
grep -n "blocks the task\|returns to the status" README.md README.zh.md AGENTS.md
grep -n "nine were test contracts\|73 of them execute" CHANGELOG.md
```

只读确认：`git status --short` 只有 `?? .scratch/quality-round-5/`；本次临时产物全在 `/tmp/r5-hints/`。

---

## 6. 给 03 评分票与报告作者

- **Agent 可用性**：10 条缺参 hint 确实修了，`ADR_STATUS_MISSING` 也修对了；但新行为测试只守 exit 2，10 条里 5 条在自身触发态仍不能完成修复（两条硬失败）。因此“hint 全部可执行”只能按 exit-code 口径说，不能当作“hint 全部有效”；可用性可以小幅上移，但不应按 84/84 满分处理。
- **契约一致性**：docs 语义断言从无到有，`next` 与代码一致，pending 教学已清；但 `ask` 断言只在 SPEC，README/README.zh/AGENTS 仍反向教学，README.zh 的 `<Q-NNN>` 也未清。新测试是字面断言而非行为断言。
- **测试有效性**：新增 hint 行为测试可被 `--by` 缺失打红，是真实进步；局限是只查 exit 2、共享临时项目、不构造触发态。全量 393/393 通过，本轮没有测试回归。
- **CHANGELOG**：9/10 与 73 两处更正都在且数字核实正确；0.9.82 的“不能执行即测试失败”是对测试覆盖范围的过度表述。

**一句话**：**0.9.82 把 hint 从“命令缺参数”推进到“命令可原样执行”（84/0/0），但还没推进到“在触发态能修好”（严格复判 5 条不通过，79/0/5）；文档语义断言也只在 SPEC/短语层，README 仍与 `ask` 的代码行为相反。**
