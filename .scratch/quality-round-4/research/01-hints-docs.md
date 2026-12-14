# 01 — 复核 0.9.81 的 hint、文档与 `task answer` 输出

Type: research · Status: done · Researched: 2026-12-15 02:03–02:20 +08
票据：`.scratch/quality-round-4/issues/01-hints-docs.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `93c885c`（v0.9.81），391 个用例
对照：`.scratch/quality-round-3/research/02-verify-def.md`（hint 46/84、37、1）、`03-verify-ghi.md`（文档 4 处）
约束：只读仓库（唯一写入是本文件）；所有临时项目、突变副本与脚本都在 `/tmp/r4-hints/`。

---

## 0. 结论（先给答案）

1. **hint 可执行率：73/84 = 86.9% 可执行，10 条方向可疑（11.9%），1 条错误（1.2%）。** 第三轮是 46/37/1。**上一轮 37 条方向可疑里，27 条现在可执行，10 条仍不可执行**；这 10 条正是第三轮的 B2 名单（命令完整但缺必填参数，exit 2），一条没修。第三轮 46 条可执行全部没有回归。
2. **84/84 条 hint 现在都有完整 `trellis ...` 命令**（第三轮缺命令的 27 条 B1 已补）。"每条 hint 含已知命令族"的测试确实在（`test/error-hints.test.mjs:71`），且两个负控都能红：去掉 trellis 命令 → RED；改成未知命令族 → RED。但它只查"有命令 + 家族存在"，**不查必填 flag**，所以 10 条照抄会 `USAGE` 的 hint 照样全绿。
3. **票据点名的 4 项文档残留：2 项已修（usage `<Q-NNN>`、`task answer` undefined），2 项仍在（docs 测试语义层、CHANGELOG 的 9/10 数字）**。另外，第三轮原 #8（`record answer` 不进 HELP/SUBCOMMANDS）仍未修；0.9.81 的 CHANGELOG 又新增 1 处过度声明——"all 84 now contain a runnable command" 实测只有 73/84 可执行。
4. **`task answer` 人类输出已是 `answered R-001; T-001 is in_progress`**；JSON 的 `data.task.status` 也补上了；新增回归测试 `test/records-channels.test.mjs:64`。
5. `ADR_STATUS_MISSING` 在干净项目直跑 `adr new` 得 exit 0（会被误计为可执行），但**触发状态下该命令不修复被触发的 ADR**，按第三轮同一口径仍计 **1 条错误**。所以原始 harness 输出是 74/10/0，按触发状态重判后为 **73/10/1**。

---

## 1. (a) hint 全量重算

### 1.1 方法与判据（沿用第三轮）

- 取 `src/core/hints.mjs` 的 `HINTS`：**84 条**，其中全是字符串或函数（`TASK_BEFORE_PLAN` 按 `{ gate: 'G2' }` 求值）。
- 取每条 hint 反引号内完整的 `trellis …` 命令；在 `/tmp/r4-hints/base`（当前版本 `init` 出的干净 generic 项目）的**独立副本**上逐条执行，cwd 为副本，命令尾部补 `--dir 副本`。
- 占位符替换与第三轮一致并补全：`<T-NNN>`→T-001、`<Gx>`→G1、`<R-NNN>`→R-001、`<role>:<name>`→human:tester、`<actor>`→human:tester、`<paths>`→src/x.mjs、`<file>`→**副本内存放的 evidence.txt**、`<dir>`→副本、`<backup>`→`/tmp/r4-hints/backup`、`<number>`→0001、`<ID>`→PROJECT、`<M0>`→M0、`<kind>`→test、`<cmd>`→true、`<t>/<s>/<a>/<v>`→child/src/x.mjs/accept/verify、`<hours>`→1、`<why>`→why、`<text>`→text、`<decision>`→decision。
- 分类：**可执行** = exit 0 / 3 / 4（命令合法，3/4 是被当前状态或环境拒绝）；**方向可疑** = 无完整命令（B1）或命令完整但 exit 2 USAGE（B2）；**错误** = 命令在需要它修复的真实状态下方向/目标错或必然失败。
- 本轮小修正：`<file>` 放在副本**项目内**，不再用 `/tmp` 绝对路径。否则 `EVIDENCE_SUPERSEDE_ROLE` 的 `--uri` 会因"必须留在项目内"报 exit 2，那是替换伪影而非 hint 缺陷；放项目内后该命令 exit 0。该 hint 因此归为可执行。
- 无 "other" 退出码；除 `ADR_STATUS_MISSING` 外没有按触发状态重判的条目（与第三轮同）。

脚本：`/tmp/r4-hints/run-hints.mjs`，原始结果：`/tmp/r4-hints/hint-results.json`、`run2.log`。

### 1.2 三分类数字

| 分类 | 第三轮 @ `347b049` | 本轮 @ `93c885c` | 变化 |
|---|---:|---:|---:|
| 可执行 | 46 / 84（54.8%） | **73 / 84（86.9%）** | **+27** |
| 方向可疑 | 37 / 84（44.0%） | **10 / 84（11.9%）** | **−27** |
| 错误 | 1 / 84（1.2%） | **1 / 84（1.2%）** | 0 |
| 合计 | 84 | 84 | |

对照第三轮：覆盖率仍是 84/84，命令覆盖从 57 条有命令变成 **84/84 有完整 `trellis ...` 命令**。第三轮的 46 条可执行本轮逐条复跑**全部仍为可执行**（无回归）。原始 harness 是 74/10/0；`ADR_STATUS_MISSING` 按触发状态重判为错误后为 73/10/1（第三轮同样由 47/37/0 重判为 46/37/1）。

### 1.3 上一轮 37 条方向可疑的现状

**27 条原 B1（只给旗标/路径）现在可执行**：

```text
TASK_ROLE TASK_DISPOSITION_REQUIRED TASK_PARENT_CLOSED TASK_PARENT_DEPTH
TASK_PARENT_SELF TASK_REOPEN_ROLE TASK_BACKLOG_FULL RECORD_RESOLVE_ROLE
TASKS_TABLE_MISSING FOLLOWUP_DEPTH TASK_BACKLOG_FORCE_ROLE TASK_SCOPE_PROSE
TASK_CANCEL_ROLE TASK_RECOVER_ROLE EVIDENCE_SUPERSEDE_ROLE EVIDENCE_RETRACT_ROLE
RECORDS_CORRUPT REPORT_INDEX_CORRUPT REPORT_FILE_MISSING GATE_WAIVER_APPROVER
DOC_SCAFFOLD_ROLE ADR_ROLE BACKUP_EXISTS RESTORE_EXISTS MILESTONE_ROLE
INTERNAL LEASE_REAP_ROLE
```

其中若干条本轮改成"命令 + 完整参数"：`TASK_ROLE`（claim）、`TASK_DISPOSITION_REQUIRED`（finish + `--run` + `--disposition` + `--by`）、`TASK_PARENT_CLOSED/DEPTH/SELF`（`task edit --parent --by`）、`RECORD_RESOLVE_ROLE`（record resolve + `--follow-up none`）、`EVIDENCE_SUPERSEDE_ROLE`/`EVIDENCE_RETRACT_ROLE`、`REPORT_FILE_MISSING`、`GATE_WAIVER_APPROVER`、`DOC_SCAFFOLD_ROLE`、`ADR_ROLE`、`BACKUP_EXISTS`、`RESTORE_EXISTS`、`MILESTONE_ROLE`、`INTERNAL`、`LEASE_REAP_ROLE` 等。实测：

```text
EVIDENCE_SUPERSEDE_ROLE  evidence add --task T-001 --kind test --uri evidence.txt \
                           --verdict pass --by reviewer:tester --dir <copy>  → exit 0
DOC_SCAFFOLD_ROLE        doc scaffold PROJECT ...                            → exit 3 ARTIFACT_EXISTS
MILESTONE_ROLE           milestone close M0 ...                              → exit 3 MILESTONE_OPEN_TASKS
TASK_REOPEN_ROLE         task report T-001 --state todo --by human:tester    → exit 0
```

**10 条原 B2 仍然不可执行**（命令完整但缺必填参数，exit 2；与第三轮名单完全一致）：

| code | hint 内命令 | 原样执行的错误 |
|---|---|---|
| `TASK_STATE_LEGACY` | `trellis task report --state todo` / `trellis record add` | task report needs a task id / --kind must be gap or decision |
| `TASK_FINISH_FAILED` | `trellis task finish` | task finish needs --run "<command>" |
| `TASK_BLOCKED_BY_DEPENDENCY` | `trellis task edit <T-NNN> --depends-on -` | task edit needs --by <role>:<name> |
| `TASK_PARENT_SCOPE` | `trellis task edit <T-NNN> --scope <paths>` | task edit needs --by <role>:<name> |
| `EVIDENCE_REQUIRED` | `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass` | evidence add needs --by <role>:<name> |
| `EVIDENCE_ALREADY_RETRACTED` | `trellis evidence add --verdict pass` | evidence add needs --task <T-NNN> |
| `LEASE_OUT_OF_SCOPE` | `trellis task edit` | task edit needs a task id |
| `FOLLOWUP_SCOPE` | `trellis task edit <T-NNN> --scope <paths>` | task edit needs --by <role>:<name> |
| `TASK_SCOPE_INVALID` | `trellis task edit <T-NNN> --scope <paths>` | task edit needs --by <role>:<name> |
| `TASK_STATUS_INVALID` | `trellis task report --state todo` | task report needs a task id |

缺失参数集中在 `--by`（5 条）、task id（3 条，含 `LEASE_OUT_OF_SCOPE`）、`--run`（1 条）、`--task`（1 条）。这 10 条仍在 `test/error-hints.test.mjs` 里通过"有 trellis 命令 + 家族已知"的断言，套件不会红。

### 1.4 仍是 1 条错误：`ADR_STATUS_MISSING`

新 hint：

```text
add a "## Status" section to the ADR file, or start over with
`trellis adr new --title <decision> --by architect:<name>`
```

触发状态复现（删掉模板 ADR 的 `## Status` 段，再执行需要它的操作）：

```text
$ node bin/trellis.mjs adr set-status 0001 accepted --by human:tester --dir <copy>
error ADR_STATUS_MISSING: 0001-record-architecture-decisions.md has no "## Status" section — ...
exit = 3

$ node bin/trellis.mjs adr new --title decision --by architect:tester --dir <copy>
created .trellis/docs/adr/0002-decision.md: decision (proposed)
exit = 0

$ node bin/trellis.mjs adr set-status 0001 accepted --by human:tester --dir <copy>
error ADR_STATUS_MISSING: 0001-record-architecture-decisions.md has no "## Status" section — ...
```

`adr new` 新建 0002，但没有修复缺 Status 的 0001；`adr list` 仍显示 `0001-... unknown`。hint 的前半句（手工补 `## Status`）是真正的修复，但反引号命令"start over"在触发状态下并不消除该 code，按第三轮口径仍计**错误**。CHANGELOG 说它"now names the real fix"，只在手工修复那一半成立；命令那一半仍方向不对。

### 1.5 "每条 hint 含已知命令族"测试

- 测试在 `test/error-hints.test.mjs:71-80`：对每条 hint 取第一个 `` `(trellis ([a-z]+)[^`]*)` ``，断言存在，并在 `src/cli.mjs` 解析出的命令族集合里。
- `node --test test/error-hints.test.mjs` 通过；全量 `node --test` **391 tests / 391 pass**（与 CHANGELOG 的 391 一致）。
- 负控（只在 `/tmp/r4-hints/repo-mut` 副本改 hint，仓库未动）：
  - `TASK_UNKNOWN` 改成 `` run `task list` ... `` → 测试 RED：`TASK_UNKNOWN hint names no trellis command`；
  - 改成 `` run `trellis frobnicate` ... `` → 测试 RED：`TASK_UNKNOWN hint names unknown family 'frobnicate'`。
- 局限：它只保证**存在一条已知家族的命令**，不检查必填 flag、不检查依赖当前项目状态、不检查该命令是否真能修复触发错误。因此 10 条仍 `USAGE` 的 hint 全绿，`ADR_STATUS_MISSING` 的错误方向也全绿。

### 1.6 判据边界

"可执行"沿用第三轮的**语法/状态判据**（exit 0/3/4），不是"在触发状态下必然修复"的语义判据；唯一按触发状态重判的是 `ADR_STATUS_MISSING`。新补的 27 条命令只验证到可原样执行，未逐一构造触发错误状态验证修复方向（例如 `TASK_ROLE` 的命令把角色写成字面量 `executor`，任务实际行角色不是 executor 时仍会再次 `TASK_ROLE`）；若要更严格，需对每条做触发状态测试，那会把部分"可执行"重新归入方向可疑。

---

## 2. (b) 文档 4 处残留的现状

| # | 第三轮残留 | 本轮实测 | 状态 |
|---:|---|---|---|
| 1 | `src/cli.mjs` usage 仍写 `<Q-NNN>` | `grep -c '<Q-NNN>' src/cli.mjs` = **0**；`usage()` 与 `task:answer` help 均为 `<R-NNN>`（`src/cli.mjs:283,392`）；新增测试 `test/docs-consistency.test.mjs:65` | **已修** |
| 2 | docs 测试只查词汇层 | `test/docs-consistency.test.mjs` 仍只有 **5 个**测试：README MCP 工具集合、`--help` 家族、每页无 `undefined`、HELP 键不重复、新增的字面量 Q-NNN grep；**没有语义层**（不比较子命令清单、不比较同一 ID/状态在不同表面的含义、不跑行为对照） | **未修** |
| 3 | CHANGELOG 把 9 个测试契约写成 10 | `CHANGELOG.md:49` 仍写 "ten were test contracts"。本轮复算：关掉 `test/`+`scripts/` 后 dead exports = **42**，开着 = **33**，只靠测试/脚本存活的正好 **9** 条（`compactLogs HINTS setMilestoneStatus releaseProblems changelogVersion clearTaskCache displayWidth stripMarkdown padDisplay`）；44→33 的 11 条差额 = 9 测试契约 + 删除 `page#scopeOf` + `page#clampText` 变活 | **未修** |
| 4 | `task answer` 打印 `T-001 is undefined` | 实测人类输出 `answered R-001; T-001 is in_progress`；JSON `data.task.status = "in_progress"`；回归测试 `test/records-channels.test.mjs:64` | **已修** |

**按票据点名的 4 项：2 项已修、2 项仍残留（#2、#3）。**

第三轮报告里另外两处：

- **原 #8 仍在**：`SUBCOMMANDS.record = ['list', 'show', 'add', 'resolve']`（`src/cli.mjs:170`），dispatch 仍接受 `record answer` 别名（`src/cli.mjs:931`）；`help record` 只列 `list|show|add|resolve`。docs-consistency 5/5 通过，说明测试仍未守这个语义缺口。
- **0.9.81 新增 1 处过度声明**：`CHANGELOG.md:11` 写 "all 84 now contain a runnable `trellis ...` command"。实测其中 10 条照抄会 exit 2 `USAGE`，1 条（`ADR_STATUS_MISSING`）在触发状态下不修复，只有 73/84 可执行；"runnable" 不成立。配套测试只查命令存在/家族，不能约束"runnable"。

所以按"文档语义矛盾"计：第三轮的 4 处（#8/#9/#11/#12）现有 **3 处仍在**（#8、#9、#12），#11 已消；另有 0.9.81 新增 1 处，**当前合计 4 处**。若只看票据列出的 4 项，则是 2 项残留。

其他核对：`test/docs-consistency.test.mjs` 5/5 通过；`node --test test/error-hints.test.mjs test/docs-consistency.test.mjs test/records-channels.test.mjs` = 16/16 pass。

---

## 3. (c) `task answer` 输出验证

```bash
node bin/trellis.mjs init /tmp/r4-hints/answer
# 按 G0 human:alice、G1/G2 architect:ann、G3 human:alice、G4 coordinator:kim 批准
node bin/trellis.mjs task claim T-001 --by executor:w1 --dir /tmp/r4-hints/answer
node bin/trellis.mjs task ask T-001 --question "which way?" --by executor:w1 --dir /tmp/r4-hints/answer
node bin/trellis.mjs task answer R-001 --decision "this way" --follow-up none \
  --by human:alice --dir /tmp/r4-hints/answer
```

输出：

```text
answered R-001; T-001 is in_progress
exit = 0
```

`--json` 的 `data.task` 为 `{ "id": "T-001", "status": "in_progress" }`。根因修复在 `src/core/project.mjs:1723-1729`：`answerTask` 现在读取任务并把 `status` 放进返回；`src/cli.mjs:1204` 打印 `data.task.status`。测试 `test/records-channels.test.mjs:64` 同时断言正则与不含 `undefined`。

---

## 4. 复现索引

```bash
# 重新 init 基线并跑 84 条 hint（结果 /tmp/r4-hints/hint-results.json、run2.log）
node bin/trellis.mjs init /tmp/r4-hints/base
node /tmp/r4-hints/run-hints.mjs

# 负控：仓库副本里改 hint，只跑 error-hints 测试
#   /tmp/r4-hints/repo-mut；两次均为 exit 1（见 mut1.out / mut2.out）

# 测试
node --test test/error-hints.test.mjs test/docs-consistency.test.mjs test/records-channels.test.mjs
node --test                                  # 391 tests / 391 pass

# 文档/算术
grep -c '<Q-NNN>' src/cli.mjs                # 0
grep -n 'ten were test contracts' CHANGELOG.md
node scripts/health.mjs                      # dead exports 33；关掉 test/scripts 后为 42

# 旧 37 条与新分类对照
#   /tmp/r3hint/hint-results.json vs /tmp/r4-hints/hint-results.json
```

只读确认：仓库 `git status --short` 此前只有 `?? .scratch/quality-round-4/`；所有副本/临时项目都在 `/tmp/r4-hints/`。

## 5. 一句话给报告作者

**hint 从 46/37/1 变成 73/10/1：上一轮 37 条方向可疑里 27 条已能原样执行，剩下 10 条全部是缺 `--by`/task id/`--run`/`--task` 的 USAGE；`ADR_STATUS_MISSING` 那条命令在触发状态下仍不修复。文档点名的 4 项修了 2 项（usage Q-NNN、answer 输出），docs 测试语义层与 CHANGELOG 9/10 数字未修；`record answer` 仍未文档化，且 0.9.81 新增 "all 84 runnable" 的过度声明。**
