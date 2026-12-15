# 02 — 定向验证：0.9.94 的两项测试整改

Research date: 2026-12-15
Repo: `/Users/micoshowtime/Documents/trellis`
Baseline: `v0.9.94`（tag 指向 `9f5c49a`；HEAD `729e372` 是其后一条只记录测试整改的 docs 提交）
Runtime: Node `v26.5.0`, npm `11.17.0`, package version `0.9.94`
Mode: 原仓库只读（仅运行 `npm test` 与 `node scripts/coverage-gate.mjs`）；所有突变都在 `/tmp/trellis-targeted.bPQ1HD*` 的仓库副本里做（`tar` 复制，排除 `.git/`、`node_modules/`、`coverage/`）。
方法说明：`research` skill 已加载；当前会话是 depth-1 子代理，不能再派生后台 agent，因此研究由本代理直接完成。

## 结论速览

| 项 | 结果 |
|---|---|
| (a) restore 断言 | 已不是恒真式；`root` / `restoredFrom` / `project` 三条真实断言。`project` 突变后 **红**（1 fail, exit 1） |
| (b) stale 回收突变 | **红**：等待 60.0s 超时失败（1 fail, exit 1） |
| (b) 串行/顺序断言突变 | **红**：顺序变成 `a-start,b-start,b-end,a-end`（1 fail, exit 1） |
| (b) 重入断言突变（可选） | 不是红，而是**挂起**（>6s 无输出后强制终止）；原因见下 |
| (c) 全量测试 | `npm test` exit 0，**432 tests / 432 pass / 0 fail** |
| (c) 覆盖门 | `coverage-gate: ok`；行 92.14% / 分支 83.28% / 函数 86.85%；**42 modules**；最低分支 `src/a2a/server.mjs` **66.67%** |
| (d) 工作树 | 无 tracked 修改；任务开始时唯一未跟踪文件是 `.scratch/quality-summary.md`（早于本验证存在），**不是** `.scratch/quality-round-10`（后者已入库）。与题述期望不符，见 (d) |

> 一处计数偏差：题述说 `test/lock.test.mjs` 有“3 个测试”，实际是 **2 个 `test()` 块**；第一个块同时覆盖重入和串行，第二个块覆盖 stale 回收。共 3 个行为点，不是 3 个测试块。

## (a) restore --force 断言：真实断言 + 突变变红

`test/core-branches.test.mjs:82-85`：

```js
const ok = await restore(dir, { from: out, force: true });
assert.equal(ok.root, dir);
assert.equal(ok.restoredFrom, path.resolve(out));
assert.equal(ok.project, 'test-project');
```

`git show 687e68c -- test/core-branches.test.mjs` 显示旧的恒真式确已删除：

```diff
-    assert.equal(ok.restored ?? ok.entries ?? true, ok.restored ?? ok.entries ?? true);
+    assert.equal(ok.root, dir);
+    assert.equal(ok.restoredFrom, path.resolve(out));
+    assert.equal(ok.project, 'test-project');
```

突变做法：在副本 `/tmp/trellis-targeted.bPQ1HD-mut-restore` 中，把 `src/core/backup.mjs:44` 的 restore 返回值改成 `project: 'WRONG'`（只改这一处；`backup()` 的 manifest 字段保持原样）。

```text
$ node --test test/core-branches.test.mjs
✖ restore refuses a missing or non-backup source and needs force to overwrite
ℹ tests 5
ℹ pass 4
ℹ fail 1
    actual: 'WRONG'
    expected: 'test-project'
    at test/core-branches.test.mjs:85
exit 1
```

- 对照基线（副本、未突变）：`node --test test/core-branches.test.mjs test/lock.test.mjs` → 7/7 pass，exit 0。
- 断言失败落在 `.project`，证明 `ok.project` 是活的断言；`ok.root`、`ok.restoredFrom` 是读取即可确认的真实字段比较。
- **判定：PASS（断言真实，突变会红）。**

## (b) `test/lock.test.mjs`：stale 回收与重入/串行

两个测试块：

1. `test/lock.test.mjs:10-34`：`withLock is re-entrant in one call stack and serialises two callers`
   - 重入：`withLock(dir, async () => withLock(dir, async () => 'inner'))`，断言返回值 `'inner'`（:14-15）。
   - 串行：两个并发调用记录 `order`，断言 `['a-start','a-end','b-start','b-end']`（:29），且结束后锁文件不存在（:30）。
2. `test/lock.test.mjs:36-50`：`withLock reclaims a stale lock left by a dead process`
   - 预置死 pid `2147483647` + 60s 前的 mtime 的锁文件，断言 `withLock` 能取得锁并移除锁文件（:44-46）。

### stale 回收突变 → 红（约 60 秒）

在副本 `/tmp/trellis-targeted.bPQ1HD-mut-lock` 中，注释掉 `src/core/lock.mjs:54-55` 的回收动作：

```js
if (!alive) {
  // await removeFile(file);
  // continue;
}
```

（只注释这两行、保留 `if` 块，让流程落到后面的 `TIMEOUT_MS` 超时分支；这样可以观察真实超时，而不是去掉 `removeFile` 后保留 `continue` 造成的忙循环。）

```text
$ node --test test/lock.test.mjs
✔ withLock is re-entrant in one call stack and serialises two callers (56.8ms)
✖ withLock reclaims a stale lock left by a dead process (60015.6ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1
Error: timed out waiting for the ledger lock at .../.trellis/.lock
    at acquire (src/core/lock.mjs:62)
exit 1
```

- 结果与题述的“可能等待约 60 秒超时”一致；`TIMEOUT_MS = 60_000`。
- **判定：PASS（stale 回收测试真实，突变会红）。**

### 串行/顺序断言突变 → 红（快）

在副本 `/tmp/trellis-targeted.bPQ1HD-mut-serial` 中，把 `withLock` 整体替换成 `return fn();`（绕过队列与锁）。

```text
$ node --test test/lock.test.mjs
✖ withLock is re-entrant in one call stack and serialises two callers
  actual:   [ 'a-start', 'b-start', 'b-end', 'a-end' ]
  expected: [ 'a-start', 'a-end', 'b-start', 'b-end' ]
  at test/lock.test.mjs:29
✖ withLock reclaims a stale lock left by a dead process
  Missing expected rejection (预置的锁文件没被清掉)
ℹ tests 2, pass 0, fail 2
exit 1
```

- **判定：PASS（顺序断言不是恒真；突变会红）。**

### 重入断言突变（可选）→ 挂起，不是红

在副本 `/tmp/trellis-targeted.bPQ1HD-mut-reentrant` 中，删掉 `src/core/lock.mjs:71` 的重入快路径：

```js
if (held.getStore()?.has(key)) return fn();
```

然后运行 `node test/lock.test.mjs`（直接跑测试文件，便于用 shell 超时控制）：

```text
STILL_RUNNING after 6s (reentrant nested withLock never resolves)
```

- 这是**死锁挂起**，不是断言失败：删掉快路径后，内层 `withLock` 排在外层尚未完成的 `run` 后面；内层永远不进入 `acquire()`，所以 60 秒锁超时也不会触发，测试会永远等下去。若要看到“红”，需要给测试加超时；本验证里 6 秒后 `SIGKILL` 强制终止。
- 说明：`assert.equal(inner, 'inner')` 本身不是恒真（它依赖内层调用能返回）；但这条路径的负控表现为挂起，而不是快速失败。这一项为观察，不影响 (b) 其余判定。
- **判定：重入路径确实被测试踩到（无快路径就挂），但它没有“红”的断言结果。**

## (c) 原仓库全量测试与覆盖门

```text
$ npm test
ℹ tests 432
ℹ suites 0
ℹ pass 432
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 54515.439625
exit 0

$ node scripts/coverage-gate.mjs
coverage-gate: ok (lines 92.14%, branches 83.28%, functions 86.85%; min of 2 runs, 42 modules, lowest branch coverage src/a2a/server.mjs 66.67%)
exit 0
```

- 与预期一致：**432 pass**。
- 覆盖门 `ok`：**42 modules**；最低分支模块 **`src/a2a/server.mjs` 66.67%**。该模块属于 `COVERAGE_EXEMPT`（`scripts/coverage-gate.mjs`），不受模块地板约束，但仍在 42 个模块统计中。
- 覆盖门内部跑两遍全套测试并取每模块低值；总覆盖率为行 92.14% / 分支 83.28% / 函数 86.85%。

## (d) git status

任务开始时与跑完测试后：

```text
$ git status --porcelain=v1
?? .scratch/quality-summary.md
```

本报告写入后：

```text
$ git status --porcelain=v1
?? .scratch/quality-round-10/research/02-targeted.md
?? .scratch/quality-summary.md
```

- 无 tracked 文件修改（`git diff --stat` 为空），测试与覆盖门没有污染工作树。
- `.scratch/quality-round-10/` **不是未跟踪**：它已在 `a511a2c`（`docs: quality assessment round 10`）入库；当前 HEAD 为 `729e372`。
- 任务开始时唯一未跟踪项是 `.scratch/quality-summary.md`（3329 字节，任务开始前已存在，不是本验证产生的）。本报告写入后未跟踪列表增加本文件。
- 因此，题述的“git status 应只有 `.scratch/quality-round-10` 未跟踪”与现状不符：r10 已跟踪，额外的未跟踪文件是 `quality-summary.md`。未删除或移动该文件（不是本代理的产物）。
- **判定：对“源码树干净、无 tracked 修改” PASS；对题述的未跟踪文件期望不符，按实际情况记录。**

## 总判定

- (a) PASS：restore 三条断言真实；`project` 突变变红（`test/core-branches.test.mjs:85`）。
- (b) PASS（附注）：stale 回收突变等待 60s 后变红；串行顺序断言突变即刻变红；重入路径一旦禁用则挂起（不是红），需要测试超时才能形成负控。
- (c) PASS：432/432 pass；coverage-gate ok，42 modules，最低分支 `src/a2a/server.mjs` 66.67%。
- 计数更正：`test/lock.test.mjs` 是 2 个测试块（覆盖 3 个行为），不是 3 个。
- (d) 无 tracked 修改；但未跟踪文件与题述不符（详见上节）。
