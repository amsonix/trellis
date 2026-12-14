# 03 — R7/R8/R9 复核：hint 可执行性、文档一致性、发布身份

Type: research · Status: done
基准：`main` @ d20cec6 (`v0.9.73`)，369 测试全绿。
判据（沿用第一轮）：**错误消息里的反引号内容能否原样照抄执行，且方向正确**。
只读：全部实验在 `/tmp/q3/`（临时项目副本）内完成，未改动仓库、未写 mote。

---

## 结论摘要

| 项 | 整改声称 | 本轮实测 | 判定 |
|---|---|---|---|
| (a) hint 可执行 | 75/75 拒绝码都有"可执行下一步" | 实测 **84** 条 hint；其中**可执行 45（53.6%）**、**方向可疑 35（41.7%）**、**错误 4（4.8%）** | **不成立** |
| (a') hint 覆盖 | 75/75 全覆盖 | 84 个真实拒绝码中 **76 个**有 hint（90.5%），**8 个没有**；另有 **8 条 hint 挂在永不触发的 code 上** | **不成立** |
| (b) 文档一致 | SPEC/README/HELP/MCP/skill 四表面一致 | 抽取脚本层面 0 个未知命令；**语义层仍有 10 处矛盾**，其中 README 仍把 `pending` 当活状态教 | **不成立** |
| (c) 发布身份 | 强制三处一致 | 抽检 5 tag **全部一致**；扩到 v0.9.62–v0.9.73 **12/12 一致**；但检查器只读 HEAD，**全历史 90 个 tag 有 12 个不一致** | **抽检通过，覆盖不完整** |

**三项声称里，只有 (c) 在抽检范围内成立。** (a) 的分母本身写错（84 不是 75），(b) 的"一致"停留在词汇层。

---

## (a) R7：75 条 hint 的可执行性

### a.1 分母错了：84 条，不是 75

```bash
node -e "import('./src/core/hints.mjs').then(m=>console.log(Object.keys(m.HINTS).length))"
# 84
```

来源：`src/core/hints.mjs:11-119`。CHANGELOG 的说法见 `CHANGELOG.md:25`（"Every one of the
75 refusal codes…"），而同一文件的 `0.9.72` 条目又自述第一轮是"64 of 86 codes"。75、86、
84 三个数字互不一致，整改时没有重新数。

### a.2 hint 覆盖率：76/84，不是 100%

用 `new ProtocolError('CODE'` / `new RefusedError('CODE'` 抽取真实进入 `withHint()`
（`src/core/errors.mjs:5`）的 code：

- 构造器抛出的不同 code：**84**
- 其中有 hint：**76**（90.5%）
- **没有 hint 的 8 个拒绝码**（都是命令级 `RefusedError`，exit 3）：

| code | 抛出处 | 用户看到的消息 |
|---|---|---|
| `ADR_TERMINAL` | `src/core/adr.mjs:54` | "is superseded and cannot change status" |
| `ADR_TRANSITION` | `src/core/adr.mjs:63` | "cannot go from 'x' to 'y'" |
| `ADR_STATUS_MISSING` | `src/core/adr.mjs:72` | "has no \"## Status\" section" |
| `BACKUP_EXISTS` | `src/core/backup.mjs:12` | "already exists; choose a new directory" |
| `RESTORE_EXISTS` | `src/core/backup.mjs:37` | "already exists; pass --force to replace it" |
| `MILESTONE_UNKNOWN` | `src/core/milestones.mjs:38` | "no milestone 'x'" |
| `MILESTONE_ROLE` | `src/core/milestones.mjs:54` | "only a human or coordinator may…" |
| `MILESTONE_OPEN_TASKS` | `src/core/milestones.mjs:72` | "has open task(s): …" |

> 这 8 个 code 恰好是 `adr` / `backup` / `milestone` 三族——R7 按"文件"补 hint，漏了整族。
>
> 公平起见：这 8 条消息里有 1 条（`RESTORE_EXISTS`）正文自带动作
> （"pass --force to replace it"），所以即使没有 hint 也算可行动；其余 7 条只描述病因
> （"is superseded"、"no `## Status` section"、"no milestone 'x'"、"has open task(s): T-001, T-002"），
> 没有下一步。按最宽的口径，可行动覆盖为 **77/84（91.7%）**；按"有 hint"口径仍是 **76/84（90.5%）**。

### a.3 反向：8 条 hint 永不触发（死 hint）

这 8 个 code 在 `HINTS` 里有文案，但**从不出现在 `new ProtocolError/RefusedError` 里**，
所以 `withHint()` 永远不会追加它们：

| code | 实际情况 |
|---|---|
| `GATE_UNKNOWN` | 全仓库只在 `hints.mjs:57` 出现，**没有任何代码抛它** |
| `NOT_INITIALIZED` | 全仓库只在 `hints.mjs:68` 出现，**没有任何代码抛它** |
| `LOCK_HELD` | 只是 `src/core/doctor.mjs:52` 的 check 码，走不到 `withHint` |
| `TASKS_MISSING` | `src/core/tasks.mjs:85` 的解析错误，被包成 check `TASKS_PARSE`（`project.mjs:190`） |
| `TASKS_HEADER_INVALID` | `src/core/tasks.mjs:114` 的解析错误，同上 |
| `ARTIFACT_UNKNOWN` | `src/core/artifacts.mjs:135` 的 check 结果，不是异常 |
| `TASK_PARENT_CYCLE` | `src/core/tasks.mjs:271` 的 check 结果 |
| `EVIDENCE_FAIL` | `src/core/evidence.mjs:357` 的 check 结果 |

### a.4 执行方法

对 84 条 hint 的 103 个反引号片段：

1. 用 `node bin/trellis.mjs init /tmp/q3/proj` 造一个真实项目（含 `T-001`）。
2. **每条命令跑在独立副本**上（`cp -R pristine run/N`），避免互相污染。
3. 占位符替换：`<T-NNN>`→`T-001`、`<Gx>`→`G1`、`<R-NNN>`→`R-001`、
   `<role>:<name>`→`human:tester`、`<actor>`→`human:tester`、`<paths>`→`src/x.mjs`、
   `<file>`→`/tmp/q3/evidence.txt`、`<dir>`→副本路径。
4. 追加 `--dir <副本>`（`init` 除外）。
5. 分类：exit 2 (`USAGE`) = 命令/旗标不可用；exit 3/4 = 命令本身合法但被状态拒绝；
   exit 0 = 跑通。

### a.5 三分类结果

**可执行 45 / 方向可疑 35 / 错误 4**（合计 84）

#### 错误（4 条）——指向的动作不存在、无效或方向反了

| code | hint 原文 | 证据 |
|---|---|---|
| `ALREADY_INITIALIZED` | "pass `--force` to re-approve" | `trellis init --force <dir>` → `error USAGE: trellis init does not take --force`。`FLAG_SCOPES.init = INIT_FLAGS = ['empty-tasks']`（`src/cli.mjs:137,158`），`initProject()`（`src/core/project.mjs:85-118`）**根本没有 force 参数**。这条 hint 承诺的补救不存在：一旦 `.trellis/` 非空，只能手工删目录。 |
| `LOCK_HELD` | "remove `.trellis/lock` if it is stale" | 真实锁文件是 `.trellis/.lock`（`src/core/lock.mjs:13`，`doctor.mjs:47`）。提示的路径不存在，照着删不会有任何效果。 |
| `TASKS_HEADER_INVALID` | "restore the header columns with `trellis doc scaffold TASKS`" | `doc scaffold` 只会创建：文件已存在时返回 `error ARTIFACT_EXISTS: docs/TASKS.md already exists`。**该命令在需要它修复表头的时刻必然失败**（且此 hint 同时是死 hint，见 a.3）。 |
| `TASK_BEFORE_PLAN` | "approve G4 first: `trellis gate G4 --approve --by <role>:<name>`" | **方向反了，且自相矛盾**。见下方专节。 |

##### 烟枪：一条错误消息里两个互斥的指令

```
$ trellis init /tmp/q3/et --empty-tasks
$ trellis task add --title x --scope a.js --acceptance y --verification z --by human:t --dir /tmp/q3/et
error TASK_BEFORE_PLAN: this project starts with an empty task board; create tasks after
ROADMAP and VERIFICATION, once G2 is approved — approve G4 first:
`trellis gate G4 --approve --by <role>:<name>`
```

正文说 **G2**，`withHint()` 追加的 hint 说 **G4**。代码判的是：

```js
// src/core/project.mjs:1216
if (state.taskBoard === 'gated' && !gateSatisfied(state, 'G2') && !gateSatisfied(state, 'G3')) {
  throw new RefusedError('TASK_BEFORE_PLAN', '… once G2 is approved', { gate: 'G2', … });
```

实测反证（G2 通过、G4 仍 PENDING）：

```
$ trellis gate G2 --approve --by human:t --dir /tmp/q3/et2   → G2: passed by human:t
$ trellis task add … --dir /tmp/q3/et2                        → added T-001: x
$ trellis status --dir /tmp/q3/et2 | grep G4                  → G4 Ready   PENDING
```

**hint 指向的 G4 与真正的解锁条件无关。** 若 agent 照抄，它会先去 approve G4（且在 G3 未过时被
`GATE_OUT_OF_ORDER` 再拦一次），既解决不了问题，又会把协议推进到不该到的地方。
这条同时说明 hint 是**手写映射表**、不是从 refusal 的 `details.gate` 派生的——
`details` 里明明带着 `gate: 'G2'`。

#### 方向可疑（35 条）——两类

**B1：只给旗标/路径，没给命令（24 条）。** 按"原样照抄执行"的判据，`--by human:<name>`
无法单独执行——缺主语命令。24 条为：

`TASK_ROLE`、`TASK_DISPOSITION_REQUIRED`、`TASK_PARENT_CLOSED`、`TASK_PARENT_DEPTH`、
`TASK_PARENT_SELF`、`TASK_REOPEN_ROLE`、`TASK_BACKLOG_FULL`、`RECORD_RESOLVE_ROLE`、
`FOLLOWUP_DEPTH`、`TASK_BACKLOG_FORCE_ROLE`、`TASK_SCOPE_PROSE`、`TASK_CANCEL_ROLE`、
`TASK_RECOVER_ROLE`、`EVIDENCE_SUPERSEDE_ROLE`、`EVIDENCE_RETRACT_ROLE`、
`REPORT_FILE_MISSING`、`GATE_WAIVER_APPROVER`、`DOC_SCAFFOLD_ROLE`、`ADR_ROLE`、
`INTERNAL`、`LEASE_REAP_ROLE` ——再加 3 条只给**路径**的：
`TASKS_TABLE_MISSING`（`.trellis/docs/TASKS.md`）、`RECORDS_CORRUPT`（`.trellis/records.jsonl`）、
`REPORT_INDEX_CORRUPT`（`.trellis/reports/index.jsonl`）。

> 这 3 条路径本身是对的（已核对 `tasks.mjs:22`、`records.mjs:7`、`reports.mjs:8`），
> 属于"可自查但不可执行"。
> （纯旗标片段共 25 条，其中 `LOCK_HELD` 因路径错误归入"错误"，故 B1 = 24。）

**B2：命令完整但缺必填参数，复制即 `USAGE`（11 条）。** 主导原因是**漏了 `--by`**：

| code | hint 命令 | 原样执行的报错 | 补 `--by human:t` 后 |
|---|---|---|---|
| `TASK_FINISH_FAILED` | `trellis task finish` | `task finish needs --run "<command>"` | 仍缺 `--run` |
| `TASK_BLOCKED_BY_DEPENDENCY` | `trellis task edit <T-NNN> --depends-on -` | `task edit needs --by <role>:<name>` | 通过 |
| `TASK_PARENT_SCOPE` | `trellis task edit <T-NNN> --scope <paths>` | `task edit needs --by <role>:<name>` | `edited T-001: scope` ✅ |
| `FOLLOWUP_SCOPE` | 同上 | 同上 | ✅ |
| `TASK_SCOPE_INVALID` | 同上 | 同上 | ✅ |
| `EVIDENCE_REQUIRED` | `trellis evidence add --task … --kind test --uri … --verdict pass` | `evidence add needs --by <role>:<name>` | `added EV-… for T-001 (pass)` ✅ |
| `EVIDENCE_ALREADY_RETRACTED` | `trellis evidence add --verdict pass` | `evidence add needs --task <T-NNN>` | 仍缺 `--task/--kind/--uri` |
| `EVIDENCE_FAIL` | 同上 | 同上 | 仍缺（且是死 hint） |
| `LEASE_OUT_OF_SCOPE` | `trellis task edit`（裸命令） | `task edit needs a task id` | 仍缺 id/scope |
| `TASK_STATE_LEGACY` | `trellis task report --state todo` + `trellis record add` | `task report needs a task id` / `--kind must be gap or decision` | 需补 id 与 `--kind --text` |
| `TASK_STATUS_INVALID` | `trellis task report --state todo` | `task report needs a task id` | 需补 id |

> **系统性缺陷**：`task edit` / `task add` / `task finish` / `evidence add` /
> `doc scaffold` 都强制 `--by <role>:<name>`，而 hint 里带完整命令的 12 处有 8 处漏写。
> 这不是方向错，而是"照抄跑不通"——正落在第一轮判据上。

### a.6 为什么测试没抓到

`test/error-hints.test.mjs:12-15`：

```js
const ACTION = /`[^`]+`/;
test('every hint names an executable step', () => {
  for (const [code, hint] of Object.entries(HINTS)) {
    assert.match(hint, ACTION, `${code} hint has no command: ${hint}`);
  }
});
```

`ACTION` 只要求**存在一对反引号**。`--by human:<name>` 满足它，`.trellis/lock` 满足它，
`trellis doc scaffold TASKS` 也满足它。测试名字叫 "executable"，断言的是 "有反引号"——
**用一个更弱的指标替换了原判据**，这正是 map.md 里点名的"弱代理"模式。

### a.7 逐条清单（84 条）

| # | code | hint 的反引号命令 | 实跑 | 判定 |
|---|------|-------------------|------|------|
| 1 | TASK_UNKNOWN | `trellis task list` | exit 0 | 可执行 |
| 2 | TASK_TRANSITION | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 3 | TASK_STATE_LEGACY | `trellis task report --state todo` / `trellis record add` | USAGE(2) | 方向可疑 |
| 4 | TASK_NOT_CLAIMABLE | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 5 | TASK_ROLE | （无完整命令） | — | 方向可疑 |
| 6 | TASK_LEASE_HELD | `trellis lease release <T-NNN> --by <actor>` | exit 0 | 可执行 |
| 7 | TASK_FINISH_STATE | `trellis task claim <T-NNN> --by <actor>` | exit 0 | 可执行 |
| 8 | TASK_FINISH_FAILED | `trellis task finish` | USAGE(2) | 方向可疑 |
| 9 | TASK_DISPOSITION_REQUIRED | （无完整命令） | — | 方向可疑 |
| 10 | TASK_OPEN_CHILDREN | `trellis task list --children-of <T-NNN>` | exit 0 | 可执行 |
| 11 | TASK_BLOCKED_BY_DEPENDENCY | `trellis task edit <T-NNN> --depends-on -` | USAGE(2) | 方向可疑 |
| 12 | TASK_PARENT_UNKNOWN | `trellis task list` | exit 0 | 可执行 |
| 13 | TASK_PARENT_CLOSED | （无完整命令） | — | 方向可疑 |
| 14 | TASK_PARENT_DEPTH | （无完整命令） | — | 方向可疑 |
| 15 | TASK_PARENT_CYCLE | `trellis check` | exit 0 | 可执行 |
| 16 | TASK_PARENT_SELF | （无完整命令） | — | 方向可疑 |
| 17 | TASK_PARENT_SCOPE | `trellis task edit <T-NNN> --scope <paths>` | USAGE(2) | 方向可疑 |
| 18 | TASK_ID_DUPLICATE | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 19 | TASK_REOPEN_ROLE | （无完整命令） | — | 方向可疑 |
| 20 | TASK_BACKLOG_FULL | （无完整命令） | — | 方向可疑 |
| 21 | TASK_STALE_TAKEOVER_REFUSED | `trellis task recover <T-NNN> --by human:<name> --reason "<why>"` | refuse(3) | 可执行 |
| 22 | EVIDENCE_REQUIRED | `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass` | USAGE(2) | 方向可疑 |
| 23 | EVIDENCE_UNKNOWN | `trellis evidence list --task <T-NNN>` | exit 0 | 可执行 |
| 24 | EVIDENCE_ALREADY_RETRACTED | `trellis evidence add --verdict pass` | USAGE(2) | 方向可疑 |
| 25 | EVIDENCE_FAIL | `trellis evidence add --verdict pass` | USAGE(2) | 方向可疑 |
| 26 | RECORD_UNKNOWN | `trellis record list` | exit 0 | 可执行 |
| 27 | RECORD_RESOLVED | `trellis record show <R-NNN>` | refuse(3) | 可执行 |
| 28 | RECORD_RESOLVE_ROLE | （无完整命令） | — | 方向可疑 |
| 29 | LEASE_NOT_HELD | `trellis lease status` | exit 0 | 可执行 |
| 30 | LEASE_CONFLICT | `trellis lease status` | exit 0 | 可执行 |
| 31 | LEASE_OUT_OF_SCOPE | `trellis task edit` | USAGE(2) | 方向可疑 |
| 32 | LEASE_LIMIT | `trellis lease release <T-NNN> --by <actor>` | exit 0 | 可执行 |
| 33 | GATE_STALE | `trellis gate <Gx> --approve --by <role>:<name>` | refuse(3) | 可执行 |
| 34 | GATE_OUT_OF_ORDER | `trellis next` | exit 0 | 可执行 |
| 35 | GATE_APPROVER | `trellis brief` | exit 0 | 可执行 |
| 36 | GATE_BLOCKED | `trellis check` | exit 0 | 可执行 |
| 37 | GATE_UNKNOWN | `trellis status` | exit 0 | 可执行 |
| 38 | TASKS_MISSING | `trellis init <dir>` | refuse(3) | 可执行 |
| 39 | TASKS_TABLE_MISSING | （无完整命令） | — | 方向可疑 |
| 40 | TASKS_HEADER_INVALID | `trellis doc scaffold TASKS` / `trellis check` | USAGE(2) / exit 0 | 错误 |
| 41 | ARTIFACT_UNKNOWN | `trellis doc list` | exit 0 | 可执行 |
| 42 | TASK_INVALID | `trellis check` | exit 0 | 可执行 |
| 43 | ALREADY_INITIALIZED | `trellis status` | exit 0 | 错误 |
| 44 | NOT_INITIALIZED | `trellis init <dir>` | refuse(3) | 可执行 |
| 45 | LOCK_HELD | （无完整命令） | — | 错误 |
| 46 | FOLLOWUP_PARENT_STATE | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 47 | FOLLOWUP_DEPTH | （无完整命令） | — | 方向可疑 |
| 48 | FOLLOWUP_FANOUT | `trellis task list --children-of <T-NNN>` | exit 0 | 可执行 |
| 49 | FOLLOWUP_SCOPE | `trellis task edit <T-NNN> --scope <paths>` | USAGE(2) | 方向可疑 |
| 50 | PARENT_HAS_OPEN_CHILDREN | `trellis task list --children-of <T-NNN>` | exit 0 | 可执行 |
| 51 | PARENT_LEASE_HELD | `trellis lease release <T-NNN> --by <actor>` | exit 0 | 可执行 |
| 52 | TASK_BEFORE_PLAN | `trellis gate G4 --approve --by <role>:<name>` | refuse(3) | 错误 |
| 53 | TASK_BACKLOG_FORCE_ROLE | （无完整命令） | — | 方向可疑 |
| 54 | TASK_LEASE_HELD_BY_OTHER | `trellis lease release <T-NNN> --by <actor>` | exit 0 | 可执行 |
| 55 | TASK_SCOPE_INVALID | `trellis task edit <T-NNN> --scope <paths>` | USAGE(2) | 方向可疑 |
| 56 | TASK_SCOPE_PROSE | （无完整命令） | — | 方向可疑 |
| 57 | TASK_STATUS_INVALID | `trellis task report --state todo` | USAGE(2) | 方向可疑 |
| 58 | TASK_CANCEL_ROLE | （无完整命令） | — | 方向可疑 |
| 59 | TASK_CANCEL_STATE | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 60 | TASK_RECOVER_ROLE | （无完整命令） | — | 方向可疑 |
| 61 | TASK_RECOVER_STATE | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 62 | TASK_RECOVER_LEASE | `trellis lease release <T-NNN> --by <actor>` | exit 0 | 可执行 |
| 63 | SCOPE_APPLY_WIDENS | `trellis scope suggest --task <T-NNN> --apply` | unavail(4) | 可执行 |
| 64 | QUESTION_NOT_ASKABLE | `trellis task show <T-NNN>` | exit 0 | 可执行 |
| 65 | EVIDENCE_CORRUPT | `trellis reindex` | exit 0 | 可执行 |
| 66 | EVIDENCE_SUPERSEDE_ROLE | （无完整命令） | — | 方向可疑 |
| 67 | EVIDENCE_SUPERSEDE_TASK | `trellis evidence list --task <T-NNN>` | exit 0 | 可执行 |
| 68 | EVIDENCE_RETRACT_ROLE | （无完整命令） | — | 方向可疑 |
| 69 | RECORDS_CORRUPT | （无完整命令） | — | 方向可疑 |
| 70 | REPORT_INDEX_CORRUPT | （无完整命令） | — | 方向可疑 |
| 71 | REPORT_UNKNOWN | `trellis task reports <T-NNN>` | exit 0 | 可执行 |
| 72 | REPORT_TASK_MISMATCH | `trellis task reports <T-NNN>` | exit 0 | 可执行 |
| 73 | REPORT_FILE_MISSING | （无完整命令） | — | 方向可疑 |
| 74 | GATE_ALREADY_SATISFIED | `trellis status` | exit 0 | 可执行 |
| 75 | GATE_WAIVER_APPROVER | （无完整命令） | — | 方向可疑 |
| 76 | DOC_SCAFFOLD_ROLE | （无完整命令） | — | 方向可疑 |
| 77 | ARTIFACT_EXISTS | `trellis doc list` | exit 0 | 可执行 |
| 78 | ADR_UNKNOWN | `trellis adr list` | exit 0 | 可执行 |
| 79 | ADR_ROLE | （无完整命令） | — | 方向可疑 |
| 80 | ADR_EXISTS | `trellis adr list` | exit 0 | 可执行 |
| 81 | BOARD_COLUMN_UNKNOWN | `trellis board stats` | exit 0 | 可执行 |
| 82 | INTERNAL | （无完整命令） | — | 方向可疑 |
| 83 | SKILL_EXISTS | `trellis skill sync --force` | exit 0 | 可执行 |
| 84 | LEASE_REAP_ROLE | （无完整命令） | — | 方向可疑 |

---

## (b) R8：SPEC / README / HELP / MCP / skill 的语义一致性

### b.1 重跑抽取脚本（词汇层：确实干净了）

```bash
node .scratch/quality-assessment/research/extract-contract.mjs
```

| 检查 | 结果 |
|---|---|
| [A] CLI 实现 vs HELP：HELP 里有、dispatch 里没有的命令 | **0** |
| [D] SPEC.md 的 `trellis`/`task` 命令 vs dispatch | resolved 14 / unknown 0 |
| [D] README.md 同上 | resolved 21 / unknown 0 |
| [E] SKILL.md 教的命令 vs dispatch | 40 mentions / unresolved **0** |
| [F] 四个表面用到的 `--flag` 是否被解析器接受 | SPEC 6/6、README 10/10、SKILL 20/20、HELP 73/73 **全部接受** |
| [C] MCP 声明工具 | 40 个，悬空引用 **0** |

**词汇层结论：R8 的这部分确实做到了。** 但脚本同时报出以下残留（我逐条复核）：

| 抽取脚本报告 | 复核结论 |
|---|---|
| `record`：实现 `add\|answer\|list\|resolve\|show`，`SUBCOMMANDS` 只有 `add\|list\|resolve` | **属实**。`cli.mjs:170` 漏 `show`（`cli.mjs:914`）与 `answer`（`cli.mjs:931`）。实测 `trellis record show R-001` 正常返回，但 `help record` 印 `record <list\|add\|resolve>`，未知子命令报错也说 `(list\|add\|resolve)`。 |
| `usage()` 广告 `trellis record show`（`cli.mjs:307`）但 `SUBCOMMANDS` 没有 | **属实**，与上一条同源。 |
| `task:reports` 键重复定义（`cli.mjs:393` 与 `396`） | **属实**。见 b.3 第 7 条。 |
| `task report-save` / `report-show` / `adr set-status` / `board stats` / `guard commit` 无 HELP 条目 | **不属实**，是抽取脚本的正则漏了带连字符的子命令。实测 `trellis help task report-save`、`help adr set-status`、`help board stats` 都能渲染。 |

> 抽取脚本的价值在词汇层；**语义层它完全看不见**——`pending`、`G2 vs G4`、`Q-NNN vs R-NNN`
> 这类断言在脚本眼里都是"合法的命令/状态字符串"，一律 resolved。

### b.2 "ask 是否改状态"——这一条整改**成功了**

同一断言现在五处一致：

| 表面 | 位置 | 说法 |
|---|---|---|
| SPEC | `SPEC.md:245`（规则 15）、`SPEC.md:255` | "leaves the task status unchanged" |
| MCP | `src/mcp/server.mjs` `trellis_task_ask` description | "It does not change the task status and does not block a claim" |
| MCP | `trellis_task_answer` description | "The task status does not change"；id 为 `R-001` |
| SKILL | `skills/trellis/SKILL.md:63` | "`task ask` to record a decision; it does not block the task" |
| 代码 | 实测 | `ask` 后 `T-001` 仍 `in_progress`，租约仍在 |

**但 README 是第六处，且它说反了**（见 b.3 第 2 条）。

### b.3 语义层剩余矛盾：10 处

| # | 位置 | 说法 | 与什么矛盾 | 验证 |
|---|---|---|---|---|
| 1 | `SPEC.md:452` | "`task finish` / `task report --state pending` **releases the lease**" | `SPEC.md:287` 说 `task report --state pending` 被 `TASK_STATE_LEGACY` 拒绝；`SPEC.md:190` 说不得进入 `pending` | 实测 `task report T-001 --state pending` → `error TASK_STATE_LEGACY`，且 `lease status` **租约仍在**。即被拒的命令没有任何副作用。 |
| 2 | `README.md:137` | "record passing evidence before a `done` report, **move a decision request to `pending`**" | `SPEC.md:245`、MCP、SKILL.md:63、代码（b.2）都说 ask **不改状态** | 实测 ask 后状态仍 `in_progress` |
| 3 | `README.md:338` | `trellis task finish … # **ends at pending**` | `SPEC.md:291` "`task finish` … moves the task to `done`" | 实测 finish 后 `T-001  done` |
| 4 | `README.md:353` | `--state <todo\|ready\|in_progress\|**pending**\|done>` | `SPEC.md:287` 说该值被拒 | 实测 → `TASK_STATE_LEGACY` |
| 5 | `README.md:281-282` | A2A 映射把 `pending`→`input-required` 当活状态，并写 "`review`, `blocked` … migrate to `pending`" | `SPEC.md:190` 说三者均为 legacy，只能离开、不能进入 | 同上 |
| 6 | `README.md:335` | `trellis task answer **<Q-NNN>**` | 记录 id 是 `R-NNN`；MCP 已按 CHANGELOG 0.9.70 改成 `R-001`；hint 里全是 `R-NNN` | 实测 ask 产出 `R-001`；`task answer Q-001` → `RECORD_UNKNOWN: no record 'Q-001'` |
| 7 | `src/cli.mjs:393` 与 `396` | `'task:reports'` 键重复定义两次 | CHANGELOG 0.9.70 明说已修 "HELP had a duplicate `task:reports` key printing `undefined`" | 值相同所以不再印 `undefined`，但**重复键仍在**（43 distinct / 44 定义） |
| 8 | `src/cli.mjs:170` | `record: ['list', 'add', 'resolve']` | `record show`（:914）与 `record answer`（:931）已实现，`usage()`（:307）也广告 `record show` | 实测 `record show` 可用；`help record` 与未知子命令报错都不列它 |
| 9 | `CHANGELOG.md:59-61` | "`test/docs-consistency.test.mjs` asserts that set equality and that every family's help page renders, so **the drift cannot silently return**" | 该测试只断言 (i) README 的 MCP 工具名集合、(ii) `--help` 提到每个 family、(iii) 每个 family 帮助页无 `undefined` | 实测 `node --test test/docs-consistency.test.mjs` **3/3 通过**，而第 1–8 条矛盾全部存活。子命令级与语义级漂移**不受该测试约束**。 |
| 10 | `CHANGELOG.md:55-56` | "`pending` is gone from the live-status lists" | README 仍有 4 处活状态列表含 `pending`（第 2/3/4/5 条） | 同上 |

**语义矛盾数：10**（其中 9 条是文档内部/文档与代码不一致，第 9 条是"测试声称覆盖却未覆盖"）。

### b.4 为什么测试没抓到

`test/docs-consistency.test.mjs` 的三条断言都在**词汇层**：

```js
// 1. README 的工具名集合 == server 的工具集合
const documented = new Set(readme.match(/trellis_[a-z0-9_]+/g) ?? []);
// 2. --help 里出现每个 family 名
assert.ok(new RegExp(`^\\s*trellis ${family}\\b`, 'm').test(help));
// 3. 每个 family 的帮助页不含 "undefined"
assert.ok(!page.includes('undefined'));
```

它**不**检查：子命令是否列全、同一个状态值在不同表面是否都被接受、同一断言在两个表面是否
同向。所以 `pending`、`Q-NNN`、`record show` 全都能通过。这与 a.6 是同一个模式：
**断言的是"东西存在"，不是"东西正确"。**

---

## (c) R9：发布身份

### c.1 抽检的 5 个 tag：全部一致

```bash
git show v0.9.72:package.json | node -e "…"
git show v0.9.72:src/core/constants.mjs | grep PROTOCOL_VERSION
git show v0.9.72:CHANGELOG.md | grep -m1 '^## \['
```

| tag | `package.json` | `PROTOCOL_VERSION` | CHANGELOG 顶部 | tag 名 | 一致 |
|---|---|---|---|---|---|
| `v0.9.62` | 0.9.62 | 0.9.62 | `[0.9.62]` | v0.9.62 | ✅ |
| `v0.9.68` | 0.9.68 | 0.9.68 | `[0.9.68]` | v0.9.68 | ✅ |
| `v0.9.70` | 0.9.70 | 0.9.70 | `[0.9.70]` | v0.9.70 | ✅ |
| `v0.9.72` | 0.9.72 | 0.9.72 | `[0.9.72]` | v0.9.72 | ✅ |
| `v0.9.73` | 0.9.73 | 0.9.73 | `[0.9.73]` | v0.9.73 | ✅ |

**5/5 通过。** 扩到 v0.9.62–v0.9.73 全 12 个 tag：**12/12 一致，0 处不符**。

### c.2 但 R9 的检查器看不见历史

`scripts/release-check.mjs:23-24`：

```js
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
```

它只读**工作区**；tag 只可能通过 `git describe --exact-match`（:30）取到**当前 HEAD 指向的那一个**。
它**没有任何 `git show <tag>:…` 路径**，因此对已发布的 27 个历史版本**零覆盖**——
不是"检查通过"，是"根本没有检查"。

```bash
node scripts/release-check.mjs   # release-check: ok (0.9.73, untagged)
```

### c.3 全历史扫描：90 个 tag 中 12 个不一致

用同一套判据（`releaseProblems` 的四元组）对全部 tag 跑 `git show`：

| tag | package.json | PROTOCOL_VERSION | CHANGELOG 顶部 | 不一致项 |
|---|---|---|---|---|
| `v0.6.2` | 0.6.2 | 0.6.2 | **0.6.1** | CHANGELOG |
| `v0.6.3` | 0.6.3 | 0.6.3 | **0.6.1** | CHANGELOG |
| `v0.7.0` | 0.7.0 | 0.7.0 | **0.6.1** | CHANGELOG |
| `v0.8.0` | 0.8.0 | 0.8.0 | **0.6.1** | CHANGELOG |
| `v0.9.0`–`v0.9.4` | 0.9.x | 0.9.x | **0.6.1** | CHANGELOG（5 个） |
| `v0.9.6`–`v0.9.8` | 0.9.x | 0.9.x | **0.9.5** | CHANGELOG（3 个） |

**12/90 = 13.3% 的历史 tag 三处不一致。** 这正是 `src/core/release.mjs:2-4` 注释里
自述的那个缺陷（"once shipped a version whose tag, package.json, PROTOCOL_VERSION and
CHANGELOG entry disagreed"）——**它不是一次意外，是 12 次**，且跨 6 个 minor 版本。

**判定**：R9 对**未来**有效（tagged HEAD 不一致会让 tarball 构建失败），对**过去**无效。
抽检的 5 个 tag 恰好都在已修复的窗口内，所以抽检通过；这个通过不能外推成"发布身份一致"。

### c.4 另一处发布卫生

```bash
git for-each-ref --format='%(refname:short) %(objecttype)' refs/tags/v0.9.73
# v0.9.73 tag     ← lightweight tag，非 annotated
```

`v0.9.62`…`v0.9.73` 全部是 lightweight tag（objecttype = `tag` 之前的对象不是 `commit`）。
`release-check` 只用 `git describe --exact-match`，lightweight 也能匹配，所以不影响强制；
但 annotated tag 才能携带发布者与签名，与 `release.mjs` 的"发布身份"意图不完全匹配。
另外 12 个 tag 的 CHANGELOG 日期全是 `2026-12-14`——90 个 tag / 4 天，印证 map.md 里的
"发布疲劳"待定项。

---

## 局限

- 未测：真实 agent 在 hint 误导下的行为（只能证明 hint 文字与代码不一致，不能给出误用率）。
- `SCOPE_APPLY_WIDENS`（`scope suggest --apply`）在临时项目里因无 git 历史返回
  `UNAVAILABLE`；补建 git 仓库后命令本身可用，属环境依赖而非 hint 缺陷，计为"可执行"。
- `TASK_STALE_TAKEOVER_REFUSED`、`RECORD_RESOLVED`、`GATE_STALE` 在夹具里因状态不符被
  拒绝（exit 3），命令形状正确，计为"可执行"。
- 抽取脚本的 HELP 正则会漏带连字符的子命令，b.1 已按其报告逐条用实跑纠正，未直接采信。
- 历史 tag 扫描用的是 `releaseProblems` 同一套判据，但对 tag 名只做 `v<version>` 字符串比较，
  未验证 tag 指向的 commit 是否就是发布 commit。

## 证据索引

| 结论 | 命令 / 文件 |
|---|---|
| hint 数量 84 | `node -e "import('./src/core/hints.mjs').then(m=>console.log(Object.keys(m.HINTS).length))"` |
| 84 个拒绝码、76 有 hint、8 无 | `/tmp/q3/codes.mjs`（抽取 `new (Refused\|Protocol)Error('CODE'`） |
| 8 条死 hint | `grep -rn "GATE_UNKNOWN\|NOT_INITIALIZED" src/` → 只命中 `hints.mjs` |
| 逐条实跑 | `/tmp/q3/run-hints.mjs`（61 条完整命令，每条独立项目副本） |
| hint 测试只验反引号 | `test/error-hints.test.mjs:12-15` |
| `init --force` 被拒 | `src/cli.mjs:137,158`；`src/core/project.mjs:85-118` |
| 锁路径 | `src/core/lock.mjs:13` vs `src/core/hints.mjs:69` |
| G2/G4 矛盾 | `src/core/project.mjs:1216-1222` vs `src/core/hints.mjs:78` |
| 抽取脚本 | `node .scratch/quality-assessment/research/extract-contract.mjs` |
| 文档矛盾 | `SPEC.md:190,245,287,452`；`README.md:137,281,282,335,338,353`；`src/cli.mjs:170,307,393,396` |
| 一致性测试是弱代理 | `test/docs-consistency.test.mjs:24-62`（3/3 通过） |
| tag 四元组 | `/tmp/q3/tags.mjs`、`/tmp/q3/alltags.mjs` |
| 检查器只读 HEAD | `scripts/release-check.mjs:23-30` |
