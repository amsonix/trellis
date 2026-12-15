# 01 — 复核 0.9.83 的 hint 严格口径、依赖清空与三份文档

Type: research · Status: done · Researched: 2026-12-15 10:48–10:55 +08
票据：`.scratch/quality-round-6/issues/01-hints-docs.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `2343bc9`（`v0.9.83` tag `62569f9` + 一次 round-6 记录提交），395 个用例
对照：`.scratch/quality-round-5/research/01-hints.md`（严格口径下 5 条方向错：`TASK_BLOCKED_BY_DEPENDENCY`、`TASK_STATE_LEGACY`、`TASK_STATUS_INVALID`、`TASK_FINISH_FAILED`、`EVIDENCE_REQUIRED`）
约束：源仓库只读；所有临时项目与输出都在 `/tmp/r6-hints/`，本轮唯一写入是本文件。

---

## 0. 结论（先给答案）

1. **第五轮点名的 5 条 hint 在各自触发状态下现在全部可执行（5/5）。** 逐条构造触发错误，再按新 hint 的文字执行：触发错误不再出现，目标操作成功。详见 §1。
2. **5 条其他 hint 抽查无回归（5/5）。** `ADR_STATUS_MISSING`、`TASK_SCOPE_INVALID`、`TASK_PARENT_SCOPE`、`LEASE_OUT_OF_SCOPE`、`FOLLOWUP_SCOPE` 均按原触发态复跑通过。详见 §1.6。
3. **`--depends-on -` 确实清空依赖，且真实项目实测通过。** 在全新项目里 `T-001` 依赖 `T-002` 时 `claim` 报 `TASK_BLOCKED_BY_DEPENDENCY`；按 hint 跑 `task edit T-001 --depends-on -` 后 `dependsOn` 为 `[]`、`task show` 显示 `depends: -`，再次 `claim` exit 0；新增负控式测试 `test/blocking-checks.test.mjs:680` 存在且单跑通过。详见 §2。
4. **三份文档已改口，README.zh 的 `<Q-NNN>` 也已清；docs 测试现在覆盖三份。** `AGENTS.md:55-56`、`README.md:401-404`、`README.zh.md:313-315` 都写 `task ask` 不改任务状态；`README.zh.md:270` 已改为 `task answer <R-NNN> ... --follow-up required|none`；这三份文件中均无 `<Q-NNN>`。`test/docs-consistency.test.mjs` 新增的测试明确循环 `['AGENTS.md', 'README.md', 'README.zh.md']`，检查三种旧表述，7/7 通过。详见 §3。
5. **`node --test`：395 pass / 0 fail，exit 0。** 详见 §4。
6. 仓库未被修改：`git status --short` 仍只有 `?? .scratch/quality-round-6/`。

**一句话**：第五轮那 5 条提示现在都能修好各自的触发错误，`--depends-on -` 的修复有 CLI 实测与测试双重确认，三份文档与它们的测试断言也已对齐；严格口径下本轮没有发现新的 hint 方向错误。

---

## 1. (a) 那 5 条 hint 的严格口径复测

### 1.1 方法

- 每条都从 `trellis init` 的**全新临时项目**开始；需要 claim/lease 的用例先批准 G0–G4。
- 先用真实 CLI 构造触发状态并读取 `error.code`，确认报的正是目标 code；再照 0.9.83 的 hint 文本执行（包括手工编辑行的动作），最后重跑原操作。
- 判定：**可执行** = 照 hint 做完成目标操作，触发 code 不再出现；**仍错误** = 照 hint 做完仍失败或仍报原 code。
- 脚本式复现命令见 §5；原始输出都在 `/tmp/r6-hints/`。

### 1.2 逐条结果

| # | code | 构造的触发状态 | 实际触发 | 按新 hint 执行 | 结果 |
|---|---|---|---|---|---|
| 1 | `TASK_BLOCKED_BY_DEPENDENCY` | `T-002` 未完成，`T-001 --depends-on T-002`；G0–G4 已批 | `claim T-001` → exit 3，`TASK_BLOCKED_BY_DEPENDENCY` | `task edit T-001 --depends-on - --by human:tester` | **可执行**：edit exit 0，`dependsOn: []`，`task show` → `depends: -`；再次 `claim` exit 0 |
| 2 | `TASK_STATE_LEGACY` | `TASKS.md` 中 `T-001` 的 Status 改为 `pending` | `task report T-001 --state todo` → exit 3，`TASK_STATE_LEGACY` | 把 Status 格改为 `todo`，再跑 `trellis check` | **可执行**：edit + check exit 0；再跑 `task report T-001 --state todo` exit 0 |
| 3 | `TASK_STATUS_INVALID` | `TASKS.md` 中 `T-001` 的 Status 改为 `bogus`；G0–G4 已批 | `claim T-001` → exit 3，`TASK_STATUS_INVALID` | 把 Status 格改为 `todo`，再跑 `trellis check` | **可执行**：edit + check exit 0 且无非 pass 检查；再次 `claim` exit 0 |
| 4 | `TASK_FINISH_FAILED` | claim 后 `task finish --run false --disposition clear` | exit 3，`TASK_FINISH_FAILED`，同时写入一条 fail 证据 | `evidence list` → `evidence retract <EV-id> --by reviewer:alice --reason ...` → `task finish --run true --disposition clear` | **可执行**：retract exit 0；finish exit 0，任务 `done`，新证据 `pass` |
| 5 | `EVIDENCE_REQUIRED` | 见下（三个分支） | `task report T-001 --state done` → exit 3，`EVIDENCE_REQUIRED` | fail 分支先 retract；无 fail 则 add pass | **可执行**（完整执行提示中的动作时，三个分支都能修好；见下） |

### 1.3 关键证据摘录

**1) `TASK_BLOCKED_BY_DEPENDENCY`**

```text
$ trellis task claim T-001 --by executor:w1 --json
error.code = TASK_BLOCKED_BY_DEPENDENCY        exit = 3

$ trellis task edit T-001 --depends-on - --by human:tester --json
exit = 0; data.task.dependsOn = []

$ trellis task show T-001
      scope: src, test, package.json, README.md | depends: - | ...

$ trellis task claim T-001 --by executor:w1 --json
exit = 0
```

**2) `TASK_STATE_LEGACY`**

```text
# TASKS.md: T-001 Status = pending
$ trellis task report T-001 --state todo --by executor:w1 --json
error.code = TASK_STATE_LEGACY                  exit = 3

# 按 hint 把 Status 改为 todo
$ trellis check
exit = 0

$ trellis task report T-001 --state todo --by executor:w1 --json
exit = 0
```

补充：同一条 `pending` 行在 `trellis check` 里报的是 `TASK_STATUS_INVALID`（不是 `TASK_STATE_LEGACY`），但 hint 指向的修复动作相同（把 Status 格改成允许值后 `check`），修复后两种报错都消失。

**3) `TASK_STATUS_INVALID`**

```text
# TASKS.md: T-001 Status = bogus
$ trellis task claim T-001 --by executor:w1 --json
error.code = TASK_STATUS_INVALID                exit = 3

# 按 hint 把 Status 改为 todo
$ trellis check
exit = 0; checks 中无非 pass 项

$ trellis task claim T-001 --by executor:w1 --json
exit = 0
```

**4) `TASK_FINISH_FAILED`**

```text
$ trellis task finish T-001 --run false --disposition clear --by executor:w1 --json
error.code = TASK_FINISH_FAILED                 exit = 3
error.details.evidence = EV-mxo3tikr-uexjjp     Verdict = fail

$ trellis evidence list --task T-001
EV-mxo3tikr-uexjjp  T-001  test  fail  ...

$ trellis evidence retract EV-mxo3tikr-uexjjp --by reviewer:alice --reason "failed run; retrying"
retracted EV-mxo3tikr-uexjjp (fail)             exit = 0

$ trellis task finish T-001 --run true --disposition clear --by executor:w1 --json
exit = 0; task.status = done; evidence.verdict = pass
```

**5) `EVIDENCE_REQUIRED` 三个分支**

| 分支 | 初始证据 | 触发 | 按 hint | 结果 |
|---|---|---|---|---|
| A 无证据 | 无 | `report done` → `EVIDENCE_REQUIRED` | `evidence add ... --verdict pass` | **通过**：add exit 0，`report done` exit 0 |
| B fail + pass | 1 pass + 1 fail | `report done` → `EVIDENCE_REQUIRED` | 先 `evidence retract` fail | **通过**：retract exit 0，`report done` exit 0 |
| C 只有 fail | 只有 1 fail | `report done` → `EVIDENCE_REQUIRED` | 先 retract，再 `evidence add ... pass` | **通过**：retract 后仍会因无活动证据再报一次 `EVIDENCE_REQUIRED`，补 pass 后 `report done` exit 0 |

分支 C 是唯一需要“两步组合”的分支：分号后的 “otherwise add a pass” 也必须执行；但新 hint 已经同时点出 `retract` 和 `add` 两个动作，而第五轮的问题是旧 hint 从不提 `retract`、单加 pass 永远清不掉 fail。按“照完整提示可修复”的严格口径，判为可执行。

### 1.4 与第五轮的对比

第五轮这 5 条的失败方式与 0.9.83 的对应修复：

| code | 第五轮的失败 | 0.9.83 的修复 | 本轮结果 |
|---|---|---|---|
| `TASK_STATE_LEGACY` | hint 给的 `task report --state todo` 对 `pending` 行必然再报 `TASK_STATE_LEGACY`（自指） | 改成手工改 Status 格 + `trellis check`，不再给会自指的 CLI 命令 | 可执行 |
| `TASK_FINISH_FAILED` | 重新 finish 时失败证据仍在，报 `EVIDENCE_REQUIRED` | 先 `evidence list` / `evidence retract`，再 finish | 可执行 |
| `TASK_BLOCKED_BY_DEPENDENCY` | hint 给的 `--depends-on -` 被当成依赖 id，报 `TASK_INVALID` | `editTask` 过滤 `-`，`--depends-on -` 真正清空；hint 改为“完成依赖任务，或清空链接” | 可执行 |
| `EVIDENCE_REQUIRED` | fail 证据分支只让 add pass，仍被 fail 阻塞 | hint 区分 "if a failed record blocks, retract it first; otherwise add a pass" | 可执行 |
| `TASK_STATUS_INVALID` | hint 反引号里的 `task report --state todo` 对 `bogus` 行报 `TASK_TRANSITION` | 改成手工改 Status 格 + `trellis check` | 可执行 |

### 1.5 新的严格口径计数

第五轮样本是 84 条 hint；本轮只重测被点名的 5 条 + 5 条抽查，不做全量触发态重跑。就这 5 条而言：**5 可执行 / 0 仍错误**。其余 79 条的触发态不在本轮承诺范围内（但 `node --test` 与 §1.6 抽查没有发现回归）。

### 1.6 其他 hint 抽查（无回归）

| code | 触发 | 按 hint 修复 | 结果 |
|---|---|---|---|
| `ADR_STATUS_MISSING` | 删掉 ADR 的 `## Status` 段，`adr set-status 0001 accepted` → exit 3 | 补回 `## Status` 段，再 `adr set-status 0001 accepted --by human:tester` | exit 0，`accepted` |
| `TASK_SCOPE_INVALID` | 把 `T-001` 的 scope 改成 `../outside`，`claim` → exit 3 | `task edit T-001 --scope src/x.mjs` | edit exit 0，claim exit 0，scope 为 `src/x.mjs` |
| `TASK_PARENT_SCOPE` | `task add --parent T-001 --scope docs/out` → exit 3 | 把 parent scope 扩到包含 `docs` | edit exit 0，重试 add exit 0（子任务 `T-002`） |
| `LEASE_OUT_OF_SCOPE` | `claim T-001 --paths docs/nope.md` → exit 3 | 把 `T-001` scope 扩到包含 `docs` | edit exit 0，claim exit 0，lease domains `docs/nope.md` |
| `FOLLOWUP_SCOPE` | 先 claim `T-001`，再 `task add --follow-up-of T-001 --scope docs` → exit 3 | 把 parent scope 扩到包含 `docs` | edit exit 0，重试 add exit 0，新任务依赖 `T-001` |

抽查的 5 条全部通过；没有在 0.9.83 的五条 hint 改动之外看到 hint 文案变化（`git show 82d70b2 -- src/core/hints.mjs` 只改这 5 条）。

---

## 2. (b) `--depends-on -` 清空依赖（真实项目实测）

在全新项目 `/tmp/r6-hints/c1` 中：

```text
$ trellis init /tmp/r6-hints/c1 --name c1
$ trellis task add --title Dependency --scope bench/dep --acceptance a --verification true \
    --by coordinator:kim
added T-002: Dependency
$ trellis task edit T-001 --depends-on T-002 --by coordinator:kim
edited T-001: dependsOn
# 批准 G0–G4
$ trellis task claim T-001 --by executor:w1 --json
error.code = TASK_BLOCKED_BY_DEPENDENCY          exit = 3

$ trellis task edit T-001 --depends-on - --by human:tester --json
exit = 0; data.task.dependsOn = []
$ trellis task show T-001
      scope: src, test, package.json, README.md | depends: - | parent: - | source: ROADMAP#M0/exit-1
$ trellis task claim T-001 --by executor:w1 --json
exit = 0; task.status = in_progress
```

源码位置：`src/core/project.mjs:1457-1463` 在解析依赖时过滤空值与 `'-'`，因此 `fields.dependsOn` 写回 `-`（board 的无依赖表示），`updated.dependsOn` 为空数组。

测试位置与结果：

```text
test/blocking-checks.test.mjs:680
test('--depends-on - clears the dependency list', ...)
$ node --test --test-name-pattern "clears the dependency" test/blocking-checks.test.mjs
1 pass / 0 fail
```

---

## 3. (c) 文档：`task ask`、`<Q-NNN>` 与 docs 测试

### 3.1 三份文档现状

| 文件 | 当前表述 | 是否还说 ask 阻塞 | 是否还有 `<Q-NNN>` |
|---|---|---|---|
| `AGENTS.md` | `:55-56` “Use `task ask`, which records the question as a decision record without changing the task's status; only a human answers it.” | 否 | 否 |
| `README.md` | `:401-404` “`task ask` records a `decision` without changing the task's status ... only a human can resolve it with `task answer`.” | 否 | 否 |
| `README.zh.md` | `:313-315` “`task ask` 记录一条 decision，不改任务状态；`next`/`report` 会把它作为 open record 呈现……” | 否 | 否 |

`README.zh.md:270` 的命令示例也已从旧的 `task answer <Q-NNN> --decision <text> --by human:<name>` 改为：

```text
trellis task answer <R-NNN> --decision <text> --follow-up required|none --by human:<name>
```

全文件搜索：`AGENTS.md`、`README.md`、`README.zh.md` 中均无 `<Q-NNN>`；三份文档也没有 “task ask ... blocks the task”、`置为阻塞` 或 “回到提问前的状态” 一类旧表述。`README.zh.md` 中出现的“阻塞”只用于通用描述（被阻塞的检查/任务、证据阻塞等），不涉及 `task ask`。

### 3.2 docs 测试是否覆盖三份

是。`test/docs-consistency.test.mjs:83-91` 新增：

```js
test('no document teaches that task ask blocks a task', async () => {
  for (const name of ['AGENTS.md', 'README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8');
    assert.ok(!/task ask[^\n]*blocks the task/i.test(text), ...);
    assert.ok(!text.includes('置为阻塞'), ...);
    assert.ok(!text.includes('<Q-NNN>'), ...);
  }
});
```

- 覆盖：AGENTS.md、README.md、README.zh.md 三份，逐一读取。
- 三条断言：英文 “task ask ... blocks the task”、中文 `置为阻塞`、旧的 `<Q-NNN>`。
- 该文件单独跑：**7 pass / 0 fail**（新增 1 条，旧 6 条仍在）。

边界：这是**负向字面断言**，不是对“`task ask` 行为不改状态”的正向行为对照；它只保证文档不再出现这三段旧教学。当前文档内容与代码/SPEC 一致（`task ask` 不写任务行，第五轮已验证）。

---

## 4. (d) 测试结果

```text
$ node --test
ℹ tests 395
ℹ suites 0
ℹ pass 395
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 98588.942209
EXIT=0
```

其他定向测试：

```text
node --test test/docs-consistency.test.mjs        → 7 pass / 0 fail
node --test --test-name-pattern "clears the dependency" test/blocking-checks.test.mjs → 1 pass / 0 fail
```

完整输出：`/tmp/r6-hints/node-test.out`。

---

## 5. 复现索引

```bash
# 通用：init + 批准 G0–G4
node bin/trellis.mjs init /tmp/r6-hints/cN --name cN
for g in G0 G1 G2 G3 G4; do
  node bin/trellis.mjs gate $g --approve --by human:alice --dir /tmp/r6-hints/cN
done

# (a) 5 条的触发态复现（均在各自 fresh init 项目里）
# 1. TASK_BLOCKED_BY_DEPENDENCY
node bin/trellis.mjs task add --title Dependency --scope bench/dep --acceptance a --verification true \
  --by coordinator:kim --dir /tmp/r6-hints/c1
node bin/trellis.mjs task edit T-001 --depends-on T-002 --by coordinator:kim --dir /tmp/r6-hints/c1
node bin/trellis.mjs task claim T-001 --by executor:w1 --dir /tmp/r6-hints/c1
node bin/trellis.mjs task edit T-001 --depends-on - --by human:tester --dir /tmp/r6-hints/c1
# 2. TASK_STATE_LEGACY：TASKS.md 中 T-001 Status 改成 pending → task report --state todo →
#    改回 todo → trellis check
# 3. TASK_STATUS_INVALID：TASKS.md 中 T-001 Status 改成 bogus → task claim →
#    改回 todo → trellis check → task claim
# 4. TASK_FINISH_FAILED：claim → task finish --run false --disposition clear →
#    evidence list → evidence retract <EV> --by reviewer:alice --reason ... →
#    task finish --run true --disposition clear
# 5. EVIDENCE_REQUIRED：
#    A: claim → task report T-001 --state done → evidence add ... pass → report done
#    B/C: claim → (可选 evidence add pass) → task finish --run false --disposition clear →
#         task report T-001 --state done → evidence retract <EV> --by reviewer:alice --reason ... →
#         (C 再 evidence add ... pass) → report done

# (b) 依赖清空
node --test --test-name-pattern "clears the dependency" test/blocking-checks.test.mjs

# (c) 文档
grep -n "<Q-NNN>" AGENTS.md README.md README.zh.md
grep -n "task ask" AGENTS.md README.md README.zh.md
node --test test/docs-consistency.test.mjs

# (d) 全套
node --test
```

只读确认：`git status --short` 只有 `?? .scratch/quality-round-6/`；本轮临时项目全部在 `/tmp/r6-hints/`，源仓库没有改动。

---

## 6. 给评分/报告作者

- **Agent 可用性**：第五轮严格口径下的 5 条方向错全部修好；两条硬失败（依赖清空、legacy 自指）现在有真实 CLI 成功路径，不是“exit 0 假象”。抽查的 5 条旧 hint 也没有被改坏。
- **依赖清空**：`--depends-on -` 已按 board 的 `-` 约定工作，并且测试固定在 `test/blocking-checks.test.mjs`。
- **文档契约**：三份文档都不再反向教学 `task ask`，README.zh 的遗留 `<Q-NNN>` 已清，新测试覆盖三份；但断言仍是负向字面检查，不是行为断言。
- **测试**：395/395 通过，定向 docs 7/7、依赖测试 1/1；本轮没有发现测试回归。
- **保留的口径说明**：`EVIDENCE_REQUIRED` 的“只有 fail 证据”分支需要按 hint 连续做 retract + add pass 两步；若要求“单条命令独立清除所有分支”，这里仍会多一次往返，但提示已点明 retract，旧缺陷（完全不提 retract）已修。全量 84 条的触发态本轮未重跑，抽查不能替代全量。
