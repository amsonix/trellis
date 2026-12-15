# 01 — 复核 I/O 收口与回归（0.9.93）

Research date: 2026-12-15
Repo: `/Users/micoshowtime/Documents/trellis`
Baseline: `v0.9.93`（tag 指向 `cc6c4ac`；HEAD `97f4586` 是 tag 之后的一条 docs 提交，只动 `.scratch/quality-round-9/report.md`，`src/`、`test/`、`scripts/` 与 tag 一致）
Runtime: Node `v26.5.0`, npm `11.17.0`, package version `0.9.93`
Mode: 只读；测试使用系统临时目录。工作树只多出本报告（见 (e)）。

## 结论速览

| 项 | 结果 |
|---|---|
| (a) health | exit 0；38 modules，0 cycle，0 layering；fs **1** / store **7** / dead **0**（0 new） |
| (a) `git grep` | 只有 `src/core/util.mjs` 导入 `node:fs` |
| (a) baseline | `scripts/health-baseline.json` 与读数逐项一致 |
| (b) 抽查测试 | lease 3/3、audit 3/3、backup 2/2、compact 5/5、init 5/5；补充 core-branches 5/5、concurrency 4/4、lease-reap 5/5、lease-missing-state 1/1，全部 pass |
| (c) 全量测试 | `npm test` exit 0，**430 tests / 430 pass / 0 fail** |
| (c) 覆盖门 | `coverage-gate: ok`；行 91.76% / 分支 82.74% / 函数 86.85%；2 次取低，**42 modules**，最低分支 `src/core/lock.mjs` **61.54%** |
| (d) 文档 | AGENTS.md 与代码一致；CHANGELOG 0.9.92/0.9.93 的 fs 11→6→1、store 10→7、helper 名全部核实 |
| (e) 工作树 | 未跟踪项只有 `.scratch/quality-round-10/` 下的文件；无 tracked 修改 |

## (a) health 与 fs 边界

```text
$ node scripts/health.mjs
health: 38 modules, 0 cycle(s), 0 layering violation(s)
health: core imports node:fs in 1 file(s), store in 7 file(s), dead exports 0 (0 new)
exit 0

$ git grep -l "node:fs" -- src/core
src/core/util.mjs
```

- `node scripts/health.mjs --json` 的 `files: 38`、`cycles: []`、`layering: []`、`failures: []`，`fsImporters: ["src/core/util.mjs"]`，`deadExports: []`。
- 基线文件实际位于 **`scripts/health-baseline.json`**（不在仓库根）。它记录：
  - `fsImporters`: `["src/core/util.mjs"]`
  - `storeImporters`: `adr.mjs`、`backup.mjs`、`docs.mjs`、`doctor.mjs`、`gates.mjs`、`milestones.mjs`、`project.mjs`（7 个）
  - `deadExports`: `[]`
  - `note` 说明按身份而非数量做棘轮：新增文件必须失败，删除后需同步删条目。
- 与 `--json` 实际读数逐项一致；目录独立复核 `grep -l "from './store.mjs'" src/core/*.mjs` 也正好是上述 7 个文件。
- **判定：PASS。**

## (b) I/O 重构语义抽查

单跑命令统一为 `node --test <file>`，每个文件单独执行、单独记录退出码。

| 文件 | 语义点 | 测试结果 | 退出码 |
|---|---|---|---|
| `test/lease.test.mjs` | lock/lease：重叠租约互斥、commit guard、释放后可再租 | 3/3 pass | 0 |
| `test/audit.test.mjs` | audit 追加、state 保留最近条目、重载不重复写 | 3/3 pass | 0 |
| `test/backup.test.mjs` | backup 写 `.trellis` + manifest（schemaVersion 3）；restore 复原；已有目标拒绝、restore 拒绝覆盖 | 2/2 pass | 0 |
| `test/compact.test.mjs` | 折叠事件不改 evidence 状态、dry-run 不动日志、过期 retracted evidence 归档、大 audit 流轮转 | 5/5 pass | 0 |
| `test/init.test.mjs` | init 保留已有 README/TASKS、写 SKILL、**不覆盖已有 SKILL** | 5/5 pass | 0 |
| `test/core-branches.test.mjs`（补充） | restore 缺源/非备份源报 USAGE、`RESTORE_EXISTS`、`--force` 成功 | 5/5 pass | 0 |
| `test/concurrency.test.mjs`（补充） | 并行 evidence 不丢、并行重叠 claim 只留一个 lease、进程内锁串行且不死锁、锁文件收尾移除 | 4/4 pass | 0 |
| `test/lease-reap.test.mjs`（补充） | lease reap 路由与协调者权限、无活动可回收、有活动不可回收、done 隐式释放 | 5/5 pass | 0 |
| `test/lease-missing-state.test.mjs`（补充） | 项目外 release 报 UNAVAILABLE | 1/1 pass | 0 |

关键实现证据：

- `src/core/util.mjs:131` 的 `writeTextExclusive` 使用 `fs.writeFile(file, text, { encoding: 'utf8', flag: 'wx' })`；`src/core/project.mjs:147` 用它写 SKILL，并在 `project.mjs:148-150` 只吞 `EEXIST`，注释明确 "never overwritten"。
- `test/init.test.mjs:73` 的 "init does not overwrite an existing agent skill" 先写入手写 SKILL，再 init，断言内容仍为 `hand-written skill\n`。
- 锁实现 `src/core/lock.mjs:69` 用 `AsyncLocalStorage` 做重入标记、用 `openExclusive`（`wx`）做跨进程互斥、`touch` 做 5s 心跳、`statIfExists` 判 20s stale；这些 helper 全部来自 `util.mjs`。

观察（不影响上面的 pass 判定）：

- `test/core-branches.test.mjs:82` 的 force-restore 成功断言是恒真式：`assert.equal(ok.restored ?? ok.entries ?? true, ok.restored ?? ok.entries ?? true)`。它只验证了 `restore(..., {force:true})` 不抛错，没有验证恢复内容；该用例的 `--force` 语义覆盖弱于其余断言。
- 未找到以 stale/heartbeat 或 "re-entrant" 命名的专门测试；重入路径主要由 `test/concurrency.test.mjs` 的进程内串行/不死锁用例及嵌套业务调用间接覆盖。

## (c) 全量测试与覆盖门

```text
$ npm test
ℹ tests 430
ℹ suites 0
ℹ pass 430
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 59253.184542
exit 0

$ node scripts/coverage-gate.mjs
coverage-gate: ok (lines 91.76%, branches 82.74%, functions 86.85%; min of 2 runs, 42 modules, lowest branch coverage src/core/lock.mjs 61.54%)
exit 0
```

- 430 tests / 430 pass / 0 fail，与 CHANGELOG 0.9.93 "430 `node:test` cases" 一致。
- 覆盖门：模块数 **42**，行 **91.76%**、分支 **82.74%**、函数 **86.85%**（内部跑两遍取每模块低值），最低分支模块 **`src/core/lock.mjs` 61.54%**，仍高于模块默认分支地板 30%（`scripts/coverage-gate.mjs:28`）。
- 门槛：全局 lines 80 / branches 60 / functions 70（`coverage-gate.mjs:14`）；`cli.mjs`、`project.mjs`、`text.mjs`、`docs.mjs`、`records.mjs` 另有文件地板（`:19-26`）。

## (d) 文档与实现一致性

### AGENTS.md

当前 `AGENTS.md:24-27` 写：

> `util.mjs` is now the only core module that imports `node:fs`; everything else goes through its helpers. `store.mjs` owns the state file. `npm run health` prints the current list and fails when it grows.

- "util 唯一导入 node:fs" 与 (a) 一致。
- "store.mjs owns the state file" 与 `src/core/store.mjs` 的加载/保存职责一致。
- 小措辞：health 默认打印**计数**，文件清单只在 `--json` 的 `fsImporters`/`storeImporters` 中；harness 语义（新增即失败）准确。属轻微措辞差异，不构成不一致。

### CHANGELOG 0.9.92（`CHANGELOG.md:19-30`）

- **fs 11 → 6**：历史核实成立。`cc67374`（0.9.91）`git grep -l "node:fs" -- src/core` 为 11 个文件；`e062bba`（0.9.92）为 6 个：`util`、`store`、`project`、`lock`、`backup`、`compact`。
- **store importers 10 → 7**：`cc67374` 为 10 个；`e062bba` 为 7 个（adr、backup、docs、doctor、gates、milestones、project）。与当前基线一致。
- `STATE_DIR`/`AUDIT_FILE` 已搬到 `src/core/constants.mjs:4-5`；`e062bba` 时 lease、evidence、compact 的 `store.mjs` 引用数均为 0（0.9.91 时三者都在 10 个 importer 内），"no longer import store" 成立。
- helper 名 `appendDurable`、`readText`、`writeText`、`ensureDir`、`statIfExists`、`isWritable`、`listDirStrict` 均在 `util.mjs` 导出；records/reports/evidence/lease/doctor 的 util import 覆盖这些 helper。
- "AGENTS.md said only store/evidence/lease touch `.trellis/`" 与 `cc67374:AGENTS.md` 原文一致；`e062bba:AGENTS.md` 确实改成列出六个 fs importer 并指向 `npm run health`。

### CHANGELOG 0.9.93（`CHANGELOG.md:7-17`）

- **fs 6 → 1**：`e062bba` 的 6 个 importer → `cc6c4ac` 只剩 `util.mjs`（当前同样），成立。
- **"store no longer imports node:fs either"**：成立。0.9.92 时 `store.mjs` 仍在 6 个 fs importer 中，0.9.93 改为经 util；注意这与 0.9.92 的 "store importers 10→7" 是两回事（后者指**导入 store.mjs 的模块**，当前仍是 7，见基线），两者不矛盾。
- helper 名 `openExclusive`、`touch`、`removeFile`、`removeTree`、`copyTree`、`writeTextExclusive`、`appendText`、`statIfExists` 均在 `util.mjs` 导出，并分别被 `lock.mjs`/`backup.mjs`/`compact.mjs`/`project.mjs` 的 import 覆盖（`lock`: openExclusive/touch/removeFile/statIfExists；`backup`: copyTree/removeTree/writeText；`compact`: appendText/removeFile/statIfExists；`project`: writeTextExclusive/removeFile/statIfExists）。
- AGENTS 已改为 "util is the only core module that imports node:fs"，与当前代码一致；430 用例与 (c) 一致。

**判定：CHANGELOG 0.9.92/0.9.93 抽查项全部与实现一致，无回退证据。**

## (e) git status

开始与结束均执行：

```text
$ git status --short --untracked-files=all
?? .scratch/quality-round-10/issues/01-verify.md
?? .scratch/quality-round-10/issues/02-rescore.md
?? .scratch/quality-round-10/map.md
```

- 未跟踪内容全部位于 `.scratch/quality-round-10/`；跑完测试、coverage gate 后没有新增或修改 tracked 文件。本报告写入后新增 `.scratch/quality-round-10/research/01-verify.md`，仍只在该目录下。
- `git status --short --ignored` 另显示已忽略的 `dist/` 与 `.scratch/quality-assessment/research/_repro/`；它们是被 ignore 的既有目录，不属于"未跟踪"。
- HEAD `97f4586`，`node bin/trellis.mjs --version` 输出 `0.9.93`。

**判定：PASS（仅 `.scratch/quality-round-10/` 未跟踪）。**

## 总判定

- (a) PASS，(b) PASS（附一处恒真断言与 stale/重入专门测试缺位的观察），(c) PASS，(d) PASS，(e) PASS。
- 未发现 I/O 收口导致的行为回退；430 用例全绿，覆盖门 ok，文档与基线真实。
