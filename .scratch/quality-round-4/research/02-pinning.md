# 02 — 全量突变复核：58 个阻塞检查的钉住状态

Type: research · Status: answered · Researched: 2026-12-15 02:04–02:33 +08
票据：`.scratch/quality-round-4/issues/02-pinning.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `93c885c`（v0.9.81），391 个用例
对照：第三轮 `.scratch/quality-round-3/research/02-verify-def.md` @ `347b049`（v0.9.80，385 个用例）
约束：只读仓库（唯一写入是本文件）；所有突变与临时项目都在副本里，副本排除 `.git` 与 `.scratch`。
研究方式：按要求先调用 `research` skill；skill 要求另起后台 agent，但本会话委派深度已用尽（同第三轮），故直接执行。

---

## 结论（先给答案）

1. **钉住 58/58（RED），GREEN 0。** 第三轮 48/58（10 GREEN）；本轮第三轮那 10 个全部转红，第三轮已红的 48 个无一回退。**剩余 GREEN 清单：无。**
2. **命名覆盖 58/58**（第三轮 57/58，唯一未命名的是 `LOCK_UNREADABLE`）。而且控制是 severity 级，不只是“出现 code”：新增的 check 级用例都走 `assertPinned`（`test/blocking-checks.test.mjs:35`，要求 `fail`/`unavailable`）；两个门禁码要求 `check.severity === 'fail'`（`:256`、`:261`）。
3. **58 个 code 全部实测，未测 0 个。** 8 路并行窗口 **02:05:09–02:29:36 = 24 分 27 秒**（第三轮 25 分 36 秒）；单条墙钟 90–216 s，中位 203 s。
4. 未突变基线 **391 tests / 391 pass，37.2 s**（第三轮 385）。跑完 `git status --short` 只有 `?? .scratch/quality-round-4/`；`git diff` 为空，`HEAD` 仍 `93c885c`，`pp-neg-*` 临时副本 0。
5. **校准**：全部跑完后空闲单跑 `node scripts/negative-controls.mjs --code LOCK_UNREADABLE --run` → **41.9 s，RED (pinned)**，与并行时的 210 s 结果一致。

| 项 | 第三轮 @ `347b049` | 本轮 @ `93c885c` | 变化 |
|---|---|---|---|
| 阻塞 code | 58 | 58 | 0 |
| 测试命名 | 57/58 | **58/58** | +1 |
| **钉住（降级后全量套件红）** | 48/58 | **58/58** | **+10** |
| 未钉住（GREEN） | 10 | **0** | −10 |
| 用例数 | 385 | 391 | +6 |

---

## 1. 装置与方法

- 只读清单：`node scripts/negative-controls.mjs` → `blocking codes: 58; named in tests: 58; unnamed: 0`。
- 未突变基线：`node --test` → `tests 391 / pass 391 / fail 0`，`duration_ms 37240.48`（37.2 s）。
- 突变路径：对每个 code 调 `node scripts/negative-controls.mjs --code <CODE> --run`。脚本先 `cp` 仓库到一次性目录（`scripts/negative-controls.mjs:213-218`，过滤 `.git`/`.scratch`），在副本的 `src/core/checks.mjs` 插入 `TRELLIS_DOWNGRADE` 运行时覆盖（`:151-169`），只把指定 code 的 `fail`/`unavailable` 检查降为 `warn`，再在副本里跑**完整** `node --test`；非 0 退出记 `RED (pinned)`，否则记 `GREEN (no control)`。工作树不被写入。
- 与 `--run-all` 的等价性：`--run-all` 和 `--code X --run` 都走同一个 `suiteGoesRed`（`:207-222`）；`--run-all` 只是 `targets` 选全部 58 个、逐条串行。本轮用 `/tmp/r4-run-all.mjs` 以 **8 路并发**调用同一命令，每码仍是一次完整套件、独立副本；结果逐条写 `/tmp/r4-nc-results.jsonl`（58 行，58 条原始 stdout 均含 `RED (pinned)` 与 `Mutating 1 code(s)`）。
- 全量 58 个 code、58 个结果、**未测 0 个**；并行窗口 02:05:09.528–02:29:36.770 +08（24m27s）；单条墙钟 90–216 s（中位 203 s；第三轮 95–229 s）。
- 校准：全部跑完后空闲单跑 `LOCK_UNREADABLE` = 41.9 s → RED (pinned)。用来排除“仅因 8 路并发/超时才红”的解释；此外第三轮那 10 个在此前同样的并发装置下为绿、本轮同时转红，也与新增用例的变化一致。
- 字面单进程 `--run-all` 未跑：按本轮空闲单码 41.9 s 估算约 40 分钟，并行完成后已无预算再串行一遍；等价性如上。

---

## 2. 结果

### 2.1 第三轮的 10 个 GREEN：全部转红

| code | 第三轮 | 本轮 | 秒 | 新的 severity 级控制（`test/blocking-checks.test.mjs`） |
|---|---|---|---|---|
| `ARTIFACT_UNKNOWN` | 绿 | **RED** | 216 | `:660` 新用例，`checkArtifact(dir, 'NOPE', ...)` → `assertPinned`（`:664`） |
| `LOCK_UNREADABLE` | 绿 | **RED** | 210 | 同一用例：`symlink('.lock', .trellis/.lock)` 后 `doctor()` → `assertPinned`（`:675`） |
| `TASK_NOT_DONE` | 绿 | **RED** | 199 | `:246` 门禁用例改为要求 `check.severity === 'fail'`（`:261`） |
| `TASK_NOT_READY_FOR_REVIEW` | 绿 | **RED** | 175 | 同一用例（`:256`） |
| `TASK_PARENT_CLOSED` | 绿 | **RED** | 176 | `:560` 新用例 → `assertPinned`（`:598`） |
| `TASK_PARENT_DEPTH` | 绿 | **RED** | 193 | `:619` 新用例 → `assertPinned`（`:635`） |
| `TASK_PARENT_SCOPE` | 绿 | **RED** | 191 | `:560` 新用例 → `assertPinned`（`:613`） |
| `TASK_PARENT_SELF` | 绿 | **RED** | 191 | `:560` 新用例 → `assertPinned`（`:568`） |
| `TASK_PARENT_UNKNOWN` | 绿 | **RED** | 193 | `:560` 新用例 → `assertPinned`（`:580`） |
| `TASK_UNKNOWN` | 绿 | **RED** | 190 | `:619` 新用例：`gateChecks(dir, 'G5', { taskId: 'T-999', ... })` → `assertPinned`（`:654`） |

- 3 个新 `test(` 用例：`blocking-checks.test.mjs` 30→33；全库 385→391（另 3 个新增用例在 docs / hints / task answer 的测试里，与钉住无关）。
- 这 10 个在第三轮是 GREEN 的原因是旧测试只断言 `RefusedError.code`、`error.details.checks` 里出现该 code，或只有存在性断言（见第三轮 §D.3）；本轮新增/修改的控制都断言 **severity**，不再只是“出现”。
- 其余 48 个第三轮已 RED，本轮全部保持 RED，无回退。

### 2.2 全量 58 个

“第三轮”列取自 `/tmp/r3-nc-results.jsonl`（与第三轮报告 §D.3 逐码一致：48 红 / 10 绿）；“本轮”“秒”取自 `/tmp/r4-nc-results.jsonl`。秒为 8 路并行下的单条墙钟。

| code | 第三轮 | 本轮 | 秒 |
|---|---|---|---|
| `ACCEPTANCE_EMPTY` | 红 | **红** | 214 |
| `ARTIFACT_MISSING` | 红 | **红** | 215 |
| `ARTIFACT_UNKNOWN` | 绿 | **红** | 216 |
| `CONTAINERS_TABLE_INVALID` | 红 | **红** | 214 |
| `CONTAINERS_TABLE_MISSING` | 红 | **红** | 214 |
| `DECISION_OPEN` | 红 | **红** | 215 |
| `DECISION_UNFULFILLED` | 红 | **红** | 216 |
| `EVIDENCE_BROKEN` | 红 | **红** | 215 |
| `EVIDENCE_FAIL` | 红 | **红** | 211 |
| `EVIDENCE_INCONCLUSIVE` | 红 | **红** | 210 |
| `EVIDENCE_MISSING` | 红 | **红** | 209 |
| `EVIDENCE_NO_PASS` | 红 | **红** | 206 |
| `EVIDENCE_PLAN_EMPTY` | 红 | **红** | 210 |
| `EVIDENCE_STALE` | 红 | **红** | 204 |
| `FRONTMATTER_INVALID` | 红 | **红** | 209 |
| `FRONTMATTER_MISSING` | 红 | **红** | 207 |
| `GAP_OPEN` | 红 | **红** | 193 |
| `GATE_STALE` | 红 | **红** | 203 |
| `LEASES_BROKEN` | 红 | **红** | 208 |
| `LOCK_UNREADABLE` | 绿 | **红** | 210 |
| `MILESTONE_EXIT_MISSING` | 红 | **红** | 212 |
| `MILESTONE_MISSING` | 红 | **红** | 211 |
| `PLAN_UNCOVERED` | 红 | **红** | 212 |
| `RESEARCH_REQUIRED_OR_WAIVE` | 红 | **红** | 213 |
| `ROW_MISALIGNED` | 红 | **红** | 204 |
| `SECTION_EMPTY` | 红 | **红** | 203 |
| `SECTION_MISSING` | 红 | **红** | 200 |
| `STATE_BROKEN` | 红 | **红** | 212 |
| `TASKS_BROKEN` | 红 | **红** | 210 |
| `TASKS_EMPTY` | 红 | **红** | 213 |
| `TASKS_PARSE` | 红 | **红** | 210 |
| `TASKS_TABLE_MISSING` | 红 | **红** | 211 |
| `TASK_ACCEPTANCE_EMPTY` | 红 | **红** | 190 |
| `TASK_CYCLE` | 红 | **红** | 191 |
| `TASK_DEPENDENCY_UNKNOWN` | 红 | **红** | 193 |
| `TASK_DEPENDS_ON_SELF` | 红 | **红** | 196 |
| `TASK_ID_DUPLICATE` | 红 | **红** | 199 |
| `TASK_MILESTONE_EMPTY` | 红 | **红** | 195 |
| `TASK_MILESTONE_UNKNOWN` | 红 | **红** | 200 |
| `TASK_NOT_DONE` | 绿 | **红** | 199 |
| `TASK_NOT_READY_FOR_REVIEW` | 绿 | **红** | 175 |
| `TASK_PARENT_CLOSED` | 绿 | **红** | 176 |
| `TASK_PARENT_CYCLE` | 红 | **红** | 184 |
| `TASK_PARENT_DEPTH` | 绿 | **红** | 193 |
| `TASK_PARENT_SCOPE` | 绿 | **红** | 191 |
| `TASK_PARENT_SELF` | 绿 | **红** | 191 |
| `TASK_PARENT_UNKNOWN` | 绿 | **红** | 193 |
| `TASK_PRIORITY_INVALID` | 红 | **红** | 192 |
| `TASK_REVIEW_MISSING` | 红 | **红** | 181 |
| `TASK_ROLE_INVALID` | 红 | **红** | 183 |
| `TASK_SCOPE_EMPTY` | 红 | **红** | 190 |
| `TASK_SCOPE_INVALID` | 红 | **红** | 193 |
| `TASK_SCOPE_OVERLAP` | 红 | **红** | 191 |
| `TASK_SOURCE_INVALID` | 红 | **红** | 190 |
| `TASK_STATUS_INVALID` | 红 | **红** | 187 |
| `TASK_UNKNOWN` | 绿 | **红** | 190 |
| `TASK_VERIFICATION_EMPTY` | 红 | **红** | 100 |
| `WRITABLE_FAIL` | 红 | **红** | 90 |

---

## 3. 仓库状态

开工时与收工后一致：

```text
$ git status --short
?? .scratch/quality-round-4/

$ git diff --stat
（空）

$ git log --oneline -1
93c885c docs: record round-3 remediation

$ # os.tmpdir() 下 pp-neg-* 副本数
0
```

- 无 tracked 修改，无 `src/`、`test/`、`scripts/` 修改；`.scratch/quality-round-4/` 仍是唯一未跟踪目录（本文件也在其中）。
- 每个突变都在 `os.tmpdir()` 的 `pp-neg-*` 副本中执行并清理；跑完副本数为 0。

---

## 局限与推翻条件

1. 装置只测“把 severity 降到 `warn` 后全套件是否红”，**不测**删除检查、删除发射点或删除 `RefusedError` 分支；沿用第三轮口径。所以 58/58 的含义是 severity 级控制完备，不是行为/分支级控制完备。
2. 8 路并行使单条耗时从空闲 41.9 s 拉长到 90–216 s；58 个都是完整套件，不是子集。一个空闲单跑校准（`LOCK_UNREADABLE`）支持“RED 不是并发压力造成的”，但校准只覆盖一个码。
3. `named in tests: 58/58` 是 grep 级指标；真正能证明钉住的是 §2.1 的 severity 断言与降级后套件非 0 退出，而不是“测试里出现了 code”。
4. 字面单进程 `--run-all` 未执行；如果“必须原样跑 `--run-all`”是硬条件，按空闲单码 41.9 s 估算还需约 40 分钟。
5. **推翻条件**：重跑时若任一码在降级后套件仍绿，或 §2.1 的 severity 断言被删/改回存在性断言，则计数应下调；若把装置改为删除检查或发射点，得数可能不同，不能由本轮 58/58 推出。

---

## 复现命令

```bash
# 只读清单与基线
node scripts/negative-controls.mjs          # 58; named 58; unnamed 0
node --test                                  # 391 tests / 391 pass, 37.2 s

# 全量（8 路并行；每码仍调用仓库脚本的 --code X --run）
node /tmp/r4-run-all.mjs                     # 02:05:09–02:29:36, 58/58 RED
cat /tmp/r4-nc-results.jsonl                 # 58 条原始判定

# 单码校准
node scripts/negative-controls.mjs --code LOCK_UNREADABLE --run   # 41.9 s → RED

# 仓库状态
git status --short                           # ?? .scratch/quality-round-4/
git diff --stat                              # 空
```

一次性装置（未进仓库）：`/tmp/r4-run-all.mjs`、`/tmp/r4-nc-results.jsonl`；第三轮对照数据 `/tmp/r3-nc-results.jsonl`。

---

## 一句话给报告作者

**D 从 48/58 到 58/58：第三轮那 10 个 GREEN 全部补上 severity 级负控并全部转红，剩余 GREEN 为 0；58 个全跑、未测 0，装置仍是 severity 降级（不覆盖删除突变）；仓库只有 `.scratch/quality-round-4/` 未跟踪。**
