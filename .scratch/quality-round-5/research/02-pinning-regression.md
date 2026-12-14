# 02 — 0.9.82 钉住回归抽检

Type: research · Status: answered · Researched: 2026-12-15 03:31–03:37 +08
票据：`.scratch/quality-round-5/issues/02-pinning-regression.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `80b3d56`（package `0.9.82`；tag `v0.9.82` 为 `d39fe33`，当前 HEAD 比 tag 多一个 docs 提交）
对照：第四轮 `.scratch/quality-round-4/research/02-pinning.md`、第三轮 `.scratch/quality-round-3/research/02-verify-def.md`
约束：只读仓库；突变只发生在 `/tmp` 一次性副本中；仓库内唯一写入是本文件。
研究方式：按要求先调用 `research` skill；skill 要求另起后台 agent，但本会话委派深度已用尽，故直接执行。

---

## 结论（先给答案）

1. **抽查 5 个码，5/5 为 RED (pinned)，GREEN 为 0。** 每个码都由 `node scripts/negative-controls.mjs --code <CODE> --run` 在独立副本中跑完整套件得出。
2. **扫描计数未变：58 个阻塞码，58 个在测试中命名，0 个 unnamed。** 五个抽样码各自还报 `blocking codes: 1; named in tests: 1; unnamed: 0`。
3. **`npm test`：393 tests / 393 pass / 0 fail，exit 0，39.85 s。**
4. **coverage-gate 通过：** lines 91.85%、branches 78.43%、functions 86.85%，42 modules，最低分支覆盖率 `cli.mjs` 48.2%。
5. **health 通过：** 38 个模块、0 个 import cycle、0 个 layering violation；core 中 15 个文件 import `node:fs`、11 个 import `store`；33 个 dead exports，新增 0。
6. **`git status` 只有 `?? .scratch/quality-round-5/`；`git diff --stat` 为空，`src/`、`test/`、`scripts/` 均无修改。** 突变临时副本 `pp-neg-*` 为 0 个。

| 项 | 本轮 @ `80b3d56` | 判定 |
|---|---|---|
| 抽查 5 码 | 5 RED / 0 GREEN | 通过 |
| 阻塞码 / 测试命名 | 58 / 58 | 一致 |
| `npm test` | 393 pass / 0 fail | 通过 |
| coverage-gate | lines 91.85 / branches 78.43 / functions 86.85 | 通过 |
| health | 0 cycle / 0 layering / 33 dead、0 新增 | 通过 |
| 仓库修改 | 无 tracked diff；仅此 `.scratch` 目录 | 通过 |

---

## 1. 装置

- 扫描：`node scripts/negative-controls.mjs` 输出 `blocking codes: 58; named in tests: 58; unnamed: 0`。
- 突变装置：`scripts/negative-controls.mjs:151-174` 在副本的 `src/core/checks.mjs` 注入 `TRELLIS_DOWNGRADE` 运行时覆盖，只把指定 code 的阻塞 severity 降为 `warn`，再在副本里跑完整 `node --test`。`--run` 选中单个 `--code` 时，`scripts/negative-controls.mjs:207-222` 每码复制一份仓库（排除 `.git`/`.scratch`），跑完即删，因此工作树不写入。
- 基线：`npm test` 与另一次 `node --test` 都在未突变仓库上运行，均为 393 pass。
- 覆盖门：`npm run coverage`（内部跑带 `--experimental-test-coverage` 的完整套件）。
- 健康检查：`npm run health`。

---

## 2. 五个码的实测结果

命令均为 `node scripts/negative-controls.mjs --code <CODE> --run`，每个码各跑一次完整套件。

| code | 扫描命名 | 本轮结果 | 墙钟 | 当前测试中的 severity 级控制 |
|---|---|---|---|---|
| `LOCK_UNREADABLE` | 1/1 | **RED (pinned)** | 51.60 s | `test/blocking-checks.test.mjs:675`，符号链接 `.lock` 后 `doctor()`，`assertPinned` |
| `TASK_PARENT_SELF` | 1/1 | **RED (pinned)** | 55.45 s | `test/blocking-checks.test.mjs:568`，自指父任务，`assertPinned` |
| `TASK_NOT_DONE` | 1/1 | **RED (pinned)** | 40.84 s | `test/blocking-checks.test.mjs:261`，要求 `check.severity === 'fail'` |
| `TASK_ACCEPTANCE_EMPTY` | 1/1 | **RED (pinned)** | 40.25 s | `test/blocking-checks.test.mjs:406` + `:410`，清空验收列，`assertPinned` |
| `SECTION_EMPTY` | 1/1 | **RED (pinned)** | 40.92 s | `test/blocking-checks.test.mjs:117`，清空必需章节，`assertPinned` |

每个码的原始输出均包含：

```text
blocking codes: 1; named in tests: 1; unnamed: 0
  <CODE>                       RED (pinned)
```

### 口径说明：这 5 个码的 GREEN → RED 时点不完全相同

- 第四轮报告把 `LOCK_UNREADABLE`、`TASK_PARENT_SELF`、`TASK_NOT_DONE` 列在第三轮的 10 个 GREEN 中，并记录第四轮转红（`.scratch/quality-round-4/research/02-pinning.md:48-56`）。
- `SECTION_EMPTY` 与 `TASK_ACCEPTANCE_EMPTY` 在第三轮已是 RED（同报告 `:94`、`:101`），其 GREEN → RED 由第三轮报告记录（`.scratch/quality-round-3/research/02-verify-def.md:47-48`）。
- 因此若严格按“上一轮（第三轮 → 第四轮）才由 GREEN 转 RED”解释，仅前 3 个属于该口径；后 2 个更早已转红。**本轮 5 个当前全部为 RED，不影响抽样复核结论。**

---

## 3. 全量测试、覆盖与 health

```text
$ npm test
ℹ tests 393
ℹ pass 393
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 39845.916167
（exit 0）

$ npm run coverage
coverage-gate: ok (lines 91.85%, branches 78.43%, functions 86.85%;
  42 modules, lowest branch coverage cli.mjs 48.2%)

$ npm run health
health: 38 modules, 0 cycle(s), 0 layering violation(s)
health: core imports node:fs in 15 file(s), store in 11 file(s),
  dead exports 33 (0 new)
```

`npm run coverage` 的实际耗时约 1分45秒；其中完整测试套件仍通过，测试失败会令覆盖门先以非 0 退出。`npm run health` exit 0。

---

## 4. 仓库状态与清理

```text
$ git status --short
?? .scratch/quality-round-5/

$ git diff --stat
（空）

$ git status --short -- src test scripts package.json package-lock.json
（空）

$ git log -1 --oneline
80b3d56 docs: record round-5 remediation

$ git describe --tags --always
v0.9.82-1-g80b3d56

$ find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'pp-neg-*' -type d | wc -l
0
```

- 没有 tracked 修改；`src/`、`test/`、`scripts/` 均无改动，工作树只新增本轮 `.scratch` 研究记录。
- HEAD 比 `v0.9.82` 多出的唯一提交只改了 `.scratch/quality-round-4/report.md`（docs），不改代码。
- 所有突变都在一次性副本里，脚本用 `finally` 清理；检查后残留副本为 0。

---

## 局限与推翻条件

1. 按票据只抽查 5/58 个码，未重跑全量 58 个；扫描只能证明“58 个码仍存在且都被测试提及”，不能替代全量突变复核。全量结论仍引用第四轮 58/58。
2. 装置沿用既有口径：把 severity 降到 `warn` 后看全量套件是否变红；不覆盖删除检查、删除发射点或删除错误分支的突变。
3. 抽样的 RED 由完整套件非 0 退出判定，不证明具体是哪一个测试断言失败；但五个码当前的 severity 级断言均在位。
4. **推翻条件：** 若任一抽样码重跑后输出 `GREEN (no control)`，或上述 severity 断言被删/改回存在性断言，或 `npm test`/coverage-gate/health 任一非 0，则本结论应更新。
5. 附带观察（不影响验收）：`test/blocking-checks.test.mjs:398-400` 的注释仍称 `LOCK_UNREADABLE` 是“still without a control”，但同一文件 `:675` 已有 severity 级控制，注释已过时。

---

## 复现命令

```bash
# 扫描
node scripts/negative-controls.mjs                              # 58 / named 58 / unnamed 0

# 5 个抽样码，各自在 /tmp 副本里注入并跑完整套件
for c in LOCK_UNREADABLE TASK_PARENT_SELF TASK_NOT_DONE TASK_ACCEPTANCE_EMPTY SECTION_EMPTY; do
  node scripts/negative-controls.mjs --code "$c" --run
done

# 基线、覆盖、健康
npm test
npm run coverage
npm run health

# 状态
git status --short
git diff --stat
find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'pp-neg-*' -type d | wc -l
```
