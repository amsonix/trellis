# 02 — D/E/F 复核：钉住率、USAGE、hint 可执行率

Type: research · Status: answered · Researched: 2026-12-15 01:14–01:50 +08
票据：`.scratch/quality-round-3/issues/02-verify-def.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `347b049`（v0.9.80），385 个用例
对照：第二轮 `.scratch/quality-round-2/research/01-negative-controls-pinned.md`、`03-hints-docs-release.md`（@ `2d06c42`，v0.9.73，369 个用例）
约束：只读仓库（唯一写入是本文件）；所有突变与临时项目都在 `/tmp` 副本。
研究方式：按要求先调用 `research` skill；skill 要求另起后台 agent，但本会话委派深度已用尽（同第二轮），故直接执行。

---

## 结论（先给答案）

1. **D — 钉住率从 20/58 升到 48/58。** `scripts/negative-controls.mjs --code <CODE> --run` 现在可用：本轮抽样的 5 个第二轮未钉住码全部 RED；全量 58 个 code 跑完，48 RED / 10 GREEN，未测 0。`SECTION_EMPTY` 单条校准 58.8 s；全量 8 路并行约 26 分钟（01:17:38–01:43:14），完成时 `git status` 仍只有本目录未跟踪。
2. **E — 两个修复点都成立。** `task list --limit nope` → **exit 2**，stderr 为一行 `error USAGE: --limit must be zero or a positive integer`；`TASK_BEFORE_PLAN` 的 hint 现在从 `details.gate` 派生：实测拒绝打印 G2，构造 G3/G5 即跟着变，且 G2 通过后 `task add` 成功而 G4 仍 PENDING。
3. **F — hint 可执行率 46/84 = 54.8%，方向可疑 37（44.0%），错误 1（1.2%）。** 第二轮是 45/84 = 53.6% / 35 / 4。覆盖率确实修好了（84 个拒绝码 84 条 hint，0 缺失，0 死 hint；第二轮是 76/84、8 条死 hint），但**可执行率只 +1 条**：缺口从“没写”变成“写了，但约一半照抄跑不动或方向不对”。

| 项 | 第二轮 @ `2d06c42` | 本轮 @ `347b049` | 变化 |
|---|---|---|---|
| 阻塞 code | 58 | 58 | 0 |
| 命名（test 有断言名） | 56/58 | 57/58 | +1 |
| **钉住**（降级后全量套件红） | 20/58 | **48/58** | **+28** |
| 未钉住 | 38 | 10 | −28 |
| hint 覆盖（拒绝码有 hint） | 76/84 | 84/84 | +8 |
| 死 hint（有文案但永不触发） | 8 | 0 | −8 |
| hint 可执行 | 45/84 (53.6%) | 46/84 (54.8%) | +1 |
| hint 方向可疑 | 35 (41.7%) | 37 (44.0%) | +2 |
| hint 错误 | 4 (4.8%) | 1 (1.2%) | −3 |

---

## D. 钉住率

### D.1 装置与基线

- 未突变基线：`node --test` = **385 tests / 385 pass**，37.7 s。
- 只读清单：`node scripts/negative-controls.mjs` → `blocking codes: 58; named in tests: 57; unnamed: 1`（`LOCK_UNREADABLE`）。阻塞 code 集合与第二轮完全相同，仍是 58 个。
- 第二轮报告的三处缺陷（不碰 `--run`、传字符串 id、突变写回仓库）都已修掉。本轮脚本先 `cp` 出一次性副本，再往副本的 `src/core/checks.mjs` 里插 `TRELLIS_DOWNGRADE` 运行时判断，并以环境变量只降级指定 code；仓库工作树不被写入。
- 装置可用性校准：`node scripts/negative-controls.mjs --code SECTION_EMPTY --run` 单跑 **58.8 s → RED (pinned)**。第二轮该码是 GREEN。
- 全量跑法：对 58 个 code 各起一次 `node scripts/negative-controls.mjs --code <CODE> --run`（8 路并行，每个 code 仍是一次完整 `node --test`、独立临时副本），单条 95–229 s；墙钟 **01:17:38–01:43:14 = 25 分 36 秒**。跑完临时 `pp-neg-*` 副本为 0，`git status` 只有 `.scratch/quality-round-3/`，无仓库改动。
- 预算：本轮全量没有超时，**未测 0 个**，不是子集。

### D.2 抽样的 5 个第二轮未钉住码（逐条）

| code | 第二轮 | 本轮 | 本轮耗时（8 路并行） |
|---|---|---|---|
| `SECTION_EMPTY` | 绿 | **RED (pinned)** | 206 s（单跑校准 58.8 s） |
| `TASK_ACCEPTANCE_EMPTY` | 绿 | **RED (pinned)** | 199 s |
| `TASK_ROLE_INVALID` | 绿 | **RED (pinned)** | 198 s |
| `FRONTMATTER_MISSING` | 绿 | **RED (pinned)** | 227 s |
| `TASK_CYCLE` | 绿 | **RED (pinned)** | 200 s |

5/5 翻转。这些码的测试现在都要求 check 处于阻塞级（旧的 `expectCode` 改成 `assertPinned`）或新增了 `assertPinned` 用例；降级后全量套件非 0 退出。

### D.3 全量 58 个

**RED 48 / GREEN 10。** 第二轮 20 个已钉住码本轮全部仍 RED；第二轮 38 个未钉住码里 **28 个转红**，仍有 10 个 GREEN：

```
ARTIFACT_UNKNOWN  LOCK_UNREADABLE  TASK_NOT_DONE  TASK_NOT_READY_FOR_REVIEW
TASK_PARENT_CLOSED  TASK_PARENT_DEPTH  TASK_PARENT_SCOPE
TASK_PARENT_SELF  TASK_PARENT_UNKNOWN  TASK_UNKNOWN
```

这 10 个为什么还没钉住：

- `LOCK_UNREADABLE`：仍无负控，`test/blocking-checks.test.mjs:398` 只有一句注释。
- `ARTIFACT_UNKNOWN`：测试仍只 `checks.some((check) => check.code === 'ARTIFACT_UNKNOWN')`（`test/blocking-checks.test.mjs:141`），本轮整改没有把它换成 `assertPinned`。
- `TASK_UNKNOWN`、`TASK_PARENT_CLOSED`、`TASK_PARENT_DEPTH`、`TASK_PARENT_SCOPE`、`TASK_PARENT_SELF`、`TASK_PARENT_UNKNOWN`：测试断言的是抛出的 `RefusedError.code`，不是 `makeCheck` 产出的 check 严重级；装置只降级 check 的 severity，拒绝路径不受影响。
- `TASK_NOT_DONE`、`TASK_NOT_READY_FOR_REVIEW`：门禁用例只断言 `error.details.checks` 里出现该 code（不读 severity），且降级后门禁仍被别的检查挡住，所以套件仍绿。

全量逐条（“第二轮”列即第二轮报告 §2 的钉住判定）：

| code | 第二轮 | 本轮 | 秒 |
|---|---|---|---|
| `ACCEPTANCE_EMPTY` | 绿 | **红** | 199 |
| `ARTIFACT_MISSING` | 红 | **红** | 198 |
| `ARTIFACT_UNKNOWN` | 绿 | 绿 | 199 |
| `CONTAINERS_TABLE_INVALID` | 红 | **红** | 198 |
| `CONTAINERS_TABLE_MISSING` | 绿 | **红** | 198 |
| `DECISION_OPEN` | 红 | **红** | 198 |
| `DECISION_UNFULFILLED` | 红 | **红** | 199 |
| `EVIDENCE_BROKEN` | 红 | **红** | 197 |
| `EVIDENCE_FAIL` | 绿 | **红** | 227 |
| `EVIDENCE_INCONCLUSIVE` | 绿 | **红** | 225 |
| `EVIDENCE_MISSING` | 红 | **红** | 227 |
| `EVIDENCE_NO_PASS` | 绿 | **红** | 228 |
| `EVIDENCE_PLAN_EMPTY` | 绿 | **红** | 228 |
| `EVIDENCE_STALE` | 红 | **红** | 229 |
| `FRONTMATTER_INVALID` | 绿 | **红** | 229 |
| `FRONTMATTER_MISSING` | 绿 | **红** | 227 |
| `GAP_OPEN` | 绿 | **红** | 220 |
| `GATE_STALE` | 红 | **红** | 221 |
| `LEASES_BROKEN` | 绿 | **红** | 225 |
| `LOCK_UNREADABLE` | 绿 | 绿 | 222 |
| `MILESTONE_EXIT_MISSING` | 红 | **红** | 224 |
| `MILESTONE_MISSING` | 绿 | **红** | 226 |
| `PLAN_UNCOVERED` | 红 | **红** | 228 |
| `RESEARCH_REQUIRED_OR_WAIVE` | 红 | **红** | 227 |
| `ROW_MISALIGNED` | 红 | **红** | 199 |
| `SECTION_EMPTY` | 绿 | **红** | 206 |
| `SECTION_MISSING` | 红 | **红** | 215 |
| `STATE_BROKEN` | 红 | **红** | 218 |
| `TASKS_BROKEN` | 绿 | **红** | 216 |
| `TASKS_EMPTY` | 绿 | **红** | 221 |
| `TASKS_PARSE` | 绿 | **红** | 226 |
| `TASKS_TABLE_MISSING` | 绿 | **红** | 226 |
| `TASK_ACCEPTANCE_EMPTY` | 绿 | **红** | 199 |
| `TASK_CYCLE` | 绿 | **红** | 200 |
| `TASK_DEPENDENCY_UNKNOWN` | 红 | **红** | 210 |
| `TASK_DEPENDS_ON_SELF` | 绿 | **红** | 211 |
| `TASK_ID_DUPLICATE` | 绿 | **红** | 215 |
| `TASK_MILESTONE_EMPTY` | 绿 | **红** | 218 |
| `TASK_MILESTONE_UNKNOWN` | 红 | **红** | 217 |
| `TASK_NOT_DONE` | 绿 | 绿 | 218 |
| `TASK_NOT_READY_FOR_REVIEW` | 绿 | 绿 | 190 |
| `TASK_PARENT_CLOSED` | 绿 | 绿 | 193 |
| `TASK_PARENT_CYCLE` | 绿 | **红** | 192 |
| `TASK_PARENT_DEPTH` | 绿 | 绿 | 194 |
| `TASK_PARENT_SCOPE` | 绿 | 绿 | 197 |
| `TASK_PARENT_SELF` | 绿 | 绿 | 200 |
| `TASK_PARENT_UNKNOWN` | 绿 | 绿 | 201 |
| `TASK_PRIORITY_INVALID` | 绿 | **红** | 204 |
| `TASK_REVIEW_MISSING` | 红 | **红** | 193 |
| `TASK_ROLE_INVALID` | 绿 | **红** | 198 |
| `TASK_SCOPE_EMPTY` | 绿 | **红** | 200 |
| `TASK_SCOPE_INVALID` | 红 | **红** | 201 |
| `TASK_SCOPE_OVERLAP` | 红 | **红** | 201 |
| `TASK_SOURCE_INVALID` | 红 | **红** | 198 |
| `TASK_STATUS_INVALID` | 绿 | **红** | 196 |
| `TASK_UNKNOWN` | 绿 | 绿 | 195 |
| `TASK_VERIFICATION_EMPTY` | 绿 | **红** | 109 |
| `WRITABLE_FAIL` | 绿 | **红** | 95 |

与 20/58 对照：**+28**。剩的 10 个里，8 个是“断言了错误码/错误里含 code，但没有断言 severity”，2 个（`ARTIFACT_UNKNOWN`、`LOCK_UNREADABLE`）仍只有存在性断言/无控制。

---

## E. USAGE 与 `TASK_BEFORE_PLAN`

### E.1 `task list --limit nope`

```text
$ node bin/trellis.mjs task list --dir /tmp/r3-proj --limit nope
exit = 2
stdout = （空）
stderr = error USAGE: --limit must be zero or a positive integer
```

根因修复到位：`src/core/page.mjs:64` 的 `parseLimit` 在 `Number.parseInt('nope')` 得 `NaN` 后抛 `UsageError`（exit 2），不再落到 `INTERNAL`。`test/error-hints.test.mjs` 也新增了 `parseLimit('nope')` 必须抛 `USAGE` 的断言。

### E.2 `TASK_BEFORE_PLAN` 的 hint 从 `details.gate` 派生

真实拒绝（`init --empty-tasks` 后、G2 未过时 `task add`）：

```text
error TASK_BEFORE_PLAN: this project starts with an empty task board; create tasks after
ROADMAP and VERIFICATION, once G2 is approved — approve G2 first:
`trellis gate G2 --approve --by <role>:<name>`
```

不再是第二轮的 G4。证明它是 `details.gate` 驱动而不是换了个常量：

```text
new RefusedError('TASK_BEFORE_PLAN', 'msg', { gate: 'G2' }).message
  → msg — approve G2 first: `trellis gate G2 --approve --by <role>:<name>`
new RefusedError('TASK_BEFORE_PLAN', 'msg', { gate: 'G3' }).message
  → msg — approve G3 first: `trellis gate G3 --approve --by <role>:<name>`
new RefusedError('TASK_BEFORE_PLAN', 'msg', { gate: 'G5' }).message
  → msg — approve G5 first: `trellis gate G5 --approve --by <role>:<name>`
```

拒绝点传的是 `{ gate: 'G2', taskBoard: 'gated' }`（`src/core/project.mjs:1224-1231`），`src/core/hints.mjs:72` 的函数 hint 读 `details?.gate`。方向验证：`init --empty-tasks` 后依次 approve G0、G1、G2，`task add` 成功（T-001 created），此时 `G4 Ready` 仍 PENDING。结论：**hint 与真正的解锁条件都是 G2，修复成立**。

---

## F. hint 可执行率（全部 84 条重算）

### F.1 分母、覆盖与死 hint

- `HINTS` 仍为 **84** 条；按 `RefusedError/UnavailableError/ProtocolError('CODE'` 提取的拒绝码也是 **84** 个：**0 个拒绝码没有 hint，0 条 hint 没有发射点**。
- 第二轮：76/84 拒绝码有 hint、8 条死 hint。
- 新增的 8 条（原缺口，`adr`/`backup`/`milestone` 三族）：

```text
ADR_TERMINAL ADR_TRANSITION ADR_STATUS_MISSING BACKUP_EXISTS
RESTORE_EXISTS MILESTONE_UNKNOWN MILESTONE_ROLE MILESTONE_OPEN_TASKS
```

- 删除的 8 条（原死 hint）：

```text
TASK_PARENT_CYCLE EVIDENCE_FAIL GATE_UNKNOWN TASKS_MISSING
TASKS_HEADER_INVALID ARTIFACT_UNKNOWN NOT_INITIALIZED LOCK_HELD
```

### F.2 方法与判据

沿用第二轮判据：对每条 hint 的所有反引号片段，取其完整的 `trellis …` 命令，在 `/tmp/r3hint/base`（一次 `trellis init` 的干净项目）的**独立副本**上执行；占位符替换（`<T-NNN>`→T-001、`<Gx>`→G1、`<role>:<name>`→human:tester、`<file>`→空文件、`<dir>`→副本路径、`<number>`→0001 等），命令尾部补 `--dir 副本`。分类：

- **可执行**：exit 0 / 3 / 4（命令本身合法，3/4 只是被当前状态或环境拒绝）。
- **方向可疑**：无完整命令（B1，只给旗标或路径）；或命令完整但 exit 2 USAGE（B2）。
- **错误**：命令存在但方向/目标错，或在触发该 code 的真实状态下必然失败。
- `TASK_BEFORE_PLAN` 是函数 hint，按 `{ gate: 'G2' }` 求值。

### F.3 结果

**46 可执行 / 37 方向可疑 / 1 错误（合计 84）** → 54.8% / 44.0% / 1.2%。

与第二轮 45 / 35 / 4 比：可执行 +1，方向可疑 +2，错误 −3。

- 修好的 2 条错误：`ALREADY_INITIALIZED`（`--force` 不存在 → 改为 `trellis status --dir <dir>`）、`TASK_BEFORE_PLAN`（G4 → `details.gate` 的 G2）。
- 删掉的 2 条错误：`LOCK_HELD`（错路径 `.trellis/lock`）、`TASKS_HEADER_INVALID`（`doc scaffold` 在出错时必然失败）。
- **新引入 1 条错误：`ADR_STATUS_MISSING`**（见下）。
- 这 8 条新增 hint 里只有 4 条可执行、3 条方向可疑、1 条错误；而删掉的 8 条死 hint 里原本有 5 条“可执行”。这就是为什么覆盖率从 76 到 84，可执行率几乎没动。

#### 错误（1）

| code | hint | 证据 |
|---|---|---|
| `ADR_STATUS_MISSING` | “add a Status line to the ADR, or `trellis adr set-status <number> accepted --by human:<name>`” | 把模板 ADR 的 `## Status` 段删掉后（正是触发该 code 的状态）再跑提示命令，**仍抛同一个 `ADR_STATUS_MISSING`**：`error ADR_STATUS_MISSING: 0001-record-architecture-decisions.md has no "## Status" section — add a Status line ...`。默认模板里 ADR 已有 `Status: Accepted`，在干净项目上直跑会 exit 0（idempotent），所以“干净项目直跑”会误判为可执行；按第二轮对 `TASKS_HEADER_INVALID` 的同样口径（该命令在需要它修复的时刻必然失败）计**错误**。 |

#### 方向可疑（37）

**B1：无完整命令，只给旗标或路径（27）**

```text
TASK_ROLE TASK_DISPOSITION_REQUIRED TASK_PARENT_CLOSED TASK_PARENT_DEPTH
TASK_PARENT_SELF TASK_REOPEN_ROLE TASK_BACKLOG_FULL RECORD_RESOLVE_ROLE
TASKS_TABLE_MISSING FOLLOWUP_DEPTH TASK_BACKLOG_FORCE_ROLE TASK_SCOPE_PROSE
TASK_CANCEL_ROLE TASK_RECOVER_ROLE EVIDENCE_SUPERSEDE_ROLE EVIDENCE_RETRACT_ROLE
RECORDS_CORRUPT REPORT_INDEX_CORRUPT REPORT_FILE_MISSING GATE_WAIVER_APPROVER
DOC_SCAFFOLD_ROLE ADR_ROLE BACKUP_EXISTS RESTORE_EXISTS MILESTONE_ROLE
INTERNAL LEASE_REAP_ROLE
```

其中 `BACKUP_EXISTS`、`RESTORE_EXISTS`、`MILESTONE_ROLE` 是新增的三条。`TASKS_TABLE_MISSING`、`RECORDS_CORRUPT`、`REPORT_INDEX_CORRUPT` 给的是路径（路径本身正确，但不可执行）。

**B2：命令完整但缺必填参数，exit 2（10）**

| code | hint 命令 | 原样执行 |
|---|---|---|
| `TASK_STATE_LEGACY` | `trellis task report --state todo` | error USAGE: task report needs a task id |
| `TASK_FINISH_FAILED` | `trellis task finish` | error USAGE: task finish needs --run "<command>" |
| `TASK_BLOCKED_BY_DEPENDENCY` | `trellis task edit <T-NNN> --depends-on -` | error USAGE: task edit needs --by <role>:<name> |
| `TASK_PARENT_SCOPE` | `trellis task edit <T-NNN> --scope <paths>` | error USAGE: task edit needs --by <role>:<name> |
| `EVIDENCE_REQUIRED` | `trellis evidence add --task <T-NNN> --kind test --uri <file> --verdict pass` | error USAGE: evidence add needs --by <role>:<name> |
| `EVIDENCE_ALREADY_RETRACTED` | `trellis evidence add --verdict pass` | error USAGE: evidence add needs --task <T-NNN> |
| `LEASE_OUT_OF_SCOPE` | `trellis task edit` | error USAGE: task edit needs a task id |
| `FOLLOWUP_SCOPE` | `trellis task edit <T-NNN> --scope <paths>` | error USAGE: task edit needs --by <role>:<name> |
| `TASK_SCOPE_INVALID` | `trellis task edit <T-NNN> --scope <paths>` | error USAGE: task edit needs --by <role>:<name> |
| `TASK_STATUS_INVALID` | `trellis task report --state todo` | error USAGE: task report needs a task id |

系统性缺陷未变：`task edit` / `task finish` / `evidence add` 等仍强制 `--by <role>:<name>`，而带完整命令的 hint 仍有 8 处左右漏写；这些照抄仍然先撞 USAGE。`test/error-hints.test.mjs` 里的 `ACTION` 正则仍只要求出现一对反引号，所以这 37 条不会让套件变红。

#### 可执行（46）

```text
TASK_UNKNOWN TASK_TRANSITION TASK_NOT_CLAIMABLE TASK_LEASE_HELD TASK_FINISH_STATE
TASK_OPEN_CHILDREN TASK_PARENT_UNKNOWN TASK_ID_DUPLICATE TASK_STALE_TAKEOVER_REFUSED
EVIDENCE_UNKNOWN RECORD_UNKNOWN RECORD_RESOLVED LEASE_NOT_HELD LEASE_CONFLICT
LEASE_LIMIT GATE_STALE GATE_OUT_OF_ORDER GATE_APPROVER GATE_BLOCKED
TASK_INVALID ALREADY_INITIALIZED FOLLOWUP_PARENT_STATE FOLLOWUP_FANOUT
PARENT_HAS_OPEN_CHILDREN PARENT_LEASE_HELD TASK_BEFORE_PLAN TASK_LEASE_HELD_BY_OTHER
TASK_CANCEL_STATE TASK_RECOVER_STATE TASK_RECOVER_LEASE SCOPE_APPLY_WIDENS
QUESTION_NOT_ASKABLE EVIDENCE_CORRUPT EVIDENCE_SUPERSEDE_TASK REPORT_UNKNOWN
REPORT_TASK_MISMATCH GATE_ALREADY_SATISFIED ARTIFACT_EXISTS ADR_UNKNOWN ADR_EXISTS
BOARD_COLUMN_UNKNOWN ADR_TERMINAL ADR_TRANSITION MILESTONE_UNKNOWN
MILESTONE_OPEN_TASKS SKILL_EXISTS
```

其中 5 条按第二轮口径（exit 3/4 = 命令合法但被状态/环境拒绝）计可执行，实际直跑并未成功：

| code | 直跑结果 |
|---|---|
| `TASK_STALE_TAKEOVER_REFUSED` | exit 3 `TASK_RECOVER_STATE`（干净项目的 T-001 是 todo，不是 in_progress） |
| `RECORD_RESOLVED` | exit 3 `RECORD_UNKNOWN`（干净项目没有 R-001） |
| `GATE_STALE` | exit 3 `GATE_OUT_OF_ORDER`（G1 不能先于 G0） |
| `TASK_BEFORE_PLAN` | exit 3 `GATE_OUT_OF_ORDER`（未过 G0 时直接批 G2） |
| `SCOPE_APPLY_WIDENS` | exit 4 `UNAVAILABLE`（临时项目不是 git 仓库） |

另：`ADR_TRANSITION` 的命令是模板，占位符 `<proposed|accepted|rejected|superseded>` 需选一个合法目标状态；按第二轮对占位符的宽容口径计可执行。如果按严格的“反引号内原样交给 shell”口径，含 `<...|...>` 的模板会被算作不可执行；这里沿用第二轮口径。

---

## 局限与推翻条件

1. 钉住装置只测“把 severity 降到 warn 后套件是否红”，不测删除检查/删除发射点的突变；也不覆盖只断言 `RefusedError.code` 或 `error.details.checks` 里出现 code 的用例——10 个仍未钉住码里有 8 个正是这种形态（6 个 refusal 码 + 2 个门禁码）。
2. 全量 58 条是 8 路并行跑出的（每个 code 仍各跑一次完整 `node --test`，独立临时副本）；单条耗时被拉长到约 3 分钟。`SECTION_EMPTY` 的单跑校准和 5 个抽样结果一致。
3. hint 分类沿用第二轮判据：exit 3/4 计可执行、占位符可替换、无完整命令计方向可疑；`ADR_STATUS_MISSING` 按触发状态判错误（若只看干净项目直跑会误计为可执行）。
4. **推翻条件**：若把 `ARTIFACT_UNKNOWN` 改为 severity 断言、给 `LOCK_UNREADABLE` 补上负控，并把 8 个只断言错误码/错误里含 code 的用例（6 个 parent/task refusal 码 + `TASK_NOT_DONE`/`TASK_NOT_READY_FOR_REVIEW`）补成“severity 必须阻塞”或“降级后拒绝/门禁必须变化”，使这 10 个中若干转红，则钉住数应随之上调；若补上所有 hint 缺的必填参数并在真实触发状态逐一跑通，hint 可执行率应显著高于 54.8%。

## 复现命令

```bash
# D — 只读清单与单条校准
node scripts/negative-controls.mjs
node scripts/negative-controls.mjs --code SECTION_EMPTY --run   # 58.8 s → RED
# 全量：对 58 个 code 各跑一次（本轮 8 路并行，01:17:38–01:43:14）
node /tmp/r3-run-all.mjs

# E — USAGE 与 details.gate
node bin/trellis.mjs init /tmp/r3-proj
node bin/trellis.mjs task list --dir /tmp/r3-proj --limit nope   # exit 2, USAGE
node bin/trellis.mjs init /tmp/r3-empty --empty-tasks
node bin/trellis.mjs task add --title x --scope src/x --acceptance a --verification v \
  --by executor:w --dir /tmp/r3-empty                          # hint 指向 G2
# 构造 details.gate 证明派生
node -e "import('./src/core/errors.mjs').then(m=>console.log(new m.RefusedError('TASK_BEFORE_PLAN','msg',{gate:'G3'}).message))"

# F — hint 全量重算
node /tmp/r3hint/run-hints.mjs
```

一次性装置（未进仓库）：`/tmp/r3-run-all.mjs`（58 码队列）、`/tmp/r3hint/run-hints.mjs`（84 条 hint 逐条实跑）、`/tmp/r3-nc-results.jsonl`（58 条原始判定）、`/tmp/r3hint/hint-results.json`（84 条原始结果）。

---

## 一句话给报告作者

**D 的器具现在是真的、钉住从 20/58 到 48/58；E 的 `--limit` USAGE 与 `details.gate` hint 都修好；F 覆盖从 76/84 补满到 84/84（死 hint 也清零），但可执行率只从 45 变 46（54.8%），方向可疑 37、错误 1（新补的 `ADR_STATUS_MISSING` 指错，另 2 条旧错误被修好）。**
