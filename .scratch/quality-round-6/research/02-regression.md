# 02 — 0.9.83 回归与钉住抽查

Type: research · Status: done · Researched: 2026-12-15 10:48–10:56 +08
票据：`.scratch/quality-round-6/issues/02-regression.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `2343bc9`（`v0.9.83` tag `62569f9` 之后仅一条 `.scratch` 文档提交；`src/`、`test/`、`scripts/` 与 tag 零差异），395 个用例
约束：只读仓库（唯一写入是本文件）；所有突变由 `scripts/negative-controls.mjs` 在 `/tmp` 独立副本中注入。

---

## 0. 结论（先给答案）

1. **实测只有 2 个 RED，不是 3 个。** `LOCK_UNREADABLE` 与 `TASK_PARENT_SELF` 均为 **RED (pinned)**；`TASK_BLOCKED_BY_DEPENDENCY` **不是 blocking check 码**，脚本对它输出 `blocking codes: 0` / `Nothing to run`，不执行突变，因此没有 RED/GREEN 可言（N/A）。它在 `src/` 中只出现于 `RefusedError`（`src/core/project.mjs:1157`）和 hint（`src/core/hints.mjs:23`），`checkSites` 计数为 0；票据把它称作“钉住码”是前提错误。
2. **`npm test` 395/395 通过**（0 fail / 0 cancelled / 0 skipped，exit 0，115.07 s）。
3. **coverage-gate 通过**：lines 91.89% / branches 79.43% / functions 86.75%，42 modules，最低分支 `cli.mjs` 51.41%。
4. **health 通过**：38 modules，0 cycle，0 layering violation；`core` 中 `node:fs` 15 文件、`store` 11 文件、dead exports 33（0 new）。
5. **仓库无 src 修改**：`git status --short` 只有 `?? .scratch/quality-round-6/`；`git diff --name-only` 为空；突变副本已由脚本清理。

---

## 1. 方法

- 每个码执行：`node scripts/negative-controls.mjs --code <CODE> --run`。脚本为每个码 `mkdtemp` 一份仓库副本（排除 `.git` 与 `.scratch`），在副本的 `src/core/checks.mjs` 注入 `TRELLIS_DOWNGRADE=<CODE>` 运行时钩子，把该码的 severity 降为 `warn` 后跑整套 `node --test`；套件变红记 `RED (pinned)`，仍绿记 `GREEN (no control)`。
- 三个码分三次调用，日志：`/tmp/q6-02-negatives.log`。本次运行没有改仓库；只写本报告。
- 基线检查：`npm test`、`npm run coverage`、`npm run health`，输出分别在 `/tmp/q6-02-npm-test.log`、`/tmp/q6-02-coverage.log`、`/tmp/q6-02-health.log`。

脚本原始输出（节选）：

```text
===== LOCK_UNREADABLE =====
10:52:19
blocking codes: 1; named in tests: 1; unnamed: 0
  LOCK_UNREADABLE              RED (pinned)
===== TASK_PARENT_SELF =====
10:53:27
blocking codes: 1; named in tests: 1; unnamed: 0
  TASK_PARENT_SELF             RED (pinned)
===== TASK_BLOCKED_BY_DEPENDENCY =====
10:54:31
blocking codes: 0; named in tests: 0; unnamed: 0
Nothing to run: pass --run-all to test named codes too.
```

## 2. 钉住抽查结果

| code | `makeCheck/add` 站点 | 突变为 `warn` 后 | 证据位置 |
|---|---:|---|---|
| `LOCK_UNREADABLE` | 1 | **RED (pinned)** | `test/blocking-checks.test.mjs:674`（`assertPinned`；`.lock` 自指符号链接触发 `ELOOP` 后 `doctor()`） |
| `TASK_PARENT_SELF` | 1 | **RED (pinned)** | `test/blocking-checks.test.mjs:567`（`assertPinned`；任务行 parent 改为自身后 `runChecks`） |
| `TASK_BLOCKED_BY_DEPENDENCY` | **0** | **N/A（脚本拒绝执行突变）** | 非 check 码；仅见 `src/core/project.mjs:1157` 的 `RefusedError` 与 `src/core/hints.mjs:23` 的 hint |

补充核验：

```text
LOCK_UNREADABLE 1 check site(s)
TASK_PARENT_SELF 1 check site(s)
TASK_BLOCKED_BY_DEPENDENCY 0 check site(s)
```

`TASK_BLOCKED_BY_DEPENDENCY` 的行为约束确实被测试引用：`test/takeover.test.mjs:51`（takeover 仍检查依赖，`assert.rejects` 断言 `error.code`）与 `test/cancel.test.mjs:74`（已取消任务不满足依赖）。但这是 **refusal 码的精确错误码断言**，不是“把 blocking check 降为 warn 后套件变红”的钉住；该脚本没有 refusal 码的突变模式（行集由 `checkSites` 的 blocking 站点构造），所以本票无法用指定方法验证它。若需要把 refusal 码纳入钉住统计，需要另立口径和工具；不能把它记作 RED 或 GREEN。

时序：`LOCK_UNREADABLE` 约 68 s（10:52:19→10:53:27），`TASK_PARENT_SELF` 约 64 s（10:53:27→10:54:31）；第三码因无站点未跑套件。

## 3. 基线测试、覆盖、health

### 3.1 `npm test`

```text
ℹ tests 395
ℹ suites 0
ℹ pass 395
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 115072.730042
```

exit 0。

### 3.2 `npm run coverage`

```text
coverage-gate: ok (lines 91.89%, branches 79.43%, functions 86.75%; 42 modules, lowest branch coverage cli.mjs 51.41%)
```

exit 0。

### 3.3 `npm run health`

```text
health: 38 modules, 0 cycle(s), 0 layering violation(s)
health: core imports node:fs in 15 file(s), store in 11 file(s), dead exports 33 (0 new)
```

exit 0。

## 4. 仓库状态与基线一致性

```text
$ git status --short
?? .scratch/quality-round-6/
$ git diff --name-only
（空）
$ git diff --stat v0.9.83..HEAD
 .scratch/quality-round-5/report.md | 8 ++++++++
 1 file changed, 8 insertions(+)
```

- 无 `src/`、`test/`、`scripts/`、`package.json` 修改（tracked working tree 干净）；突变只在 `/tmp` 副本发生。
- `HEAD` 比 `v0.9.83` tag 多的一条提交只增补第五轮报告，运行时/测试代码与 `v0.9.83` 相同；本条基线与票据“基线 v0.9.83”一致。
- `git status` 中唯一未跟踪项是本轮 `.scratch/quality-round-6/`（含本文件）。

## 5. 对票据判断的影响

- 回归面：**未发现回退**。395 测试、coverage-gate、health 均通过，工作区无源码改动。
- 钉住面：**2/2 个实际抽查的 blocking check 码均为 RED**；第三个码 `TASK_BLOCKED_BY_DEPENDENCY` 的“钉住码”身份不成立，指定脚本对其零站点、零突变。评估时应按“2 个 RED + 1 个 N/A（口径错误）”记录，而不是“3 个 RED”。若后续评分依赖“3/3 钉住”，应先修正票据样本（换一个 blocking check 码，或单列 refusal 断言契约）。
