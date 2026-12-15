# 01 — 复核 0.9.88 的结构边界与覆盖率

Type: research · Status: done · Researched: 2026-12-15 15:06–15:20 +08
票据：`.scratch/quality-round-7/issues/01-coverage-structure.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `2950328`（`v0.9.88` tag `3b30d27`；HEAD 与 tag 只差 `.scratch/quality-round-6/report.md` 一行），422 个用例
约束：源仓库只读；临时产物都在 `/tmp/`（`cov-088-run1.txt`、`cov-088-run2.txt`、`cov-088-surfaces.txt`、`npmtest-088.txt`、`cov-084.txt`、`health-084.json`、`health-088.json`），仓内唯一写入是本文件。
方法说明：已先调用 research skill。当前会话是 delegated subagent、委派深度上限为 0，不能再起后台 agent，因此按该 skill 的直接取证方式在本会话完成。

---

## 0. 结论（先给答案）

| 票据项 | 结果 |
|---|---|
| health fs/store/dead | **11 / 10 / 0**（38 modules、0 cycle、0 layering），**通过** |
| `gates`/`adr`/`docs`/`board` 仍 import `node:fs`? | **否**；四文件均无 `node:fs`，也无动态 import |
| I/O 真移走而非换名 | **是**；diff 显示直接 `fs.*` 调用换成 util 的 `listDirStrict`/`ensureDir`/`writeText`（`ensureDir` 被导出、`listDirStrict` 新增） |
| `exportA2A` | 由调用方传 `state`；自身不 import `store`；缺 `state` 抛 `TypeError`；src/test 共 9 处调用全部传 `state` |
| 覆盖率（两次） | cli 行 97.09–97.80 / 分支 61.39–62.11；text 100 / 71.15；backup 100 / 91.67；docs 100 / 66.67；adr 96.47 / 77.14 |
| 与 `v0.9.84` 对照 | 五个模块分支均提升：cli +13.2~13.9pp（对 ~52% 口径 +9.4~10.1pp）、text +15.3、backup +25.0、docs +10.4、adr +8.4 |
| 两次读数稳定? | 四个模块逐位一致；**`cli.mjs` 抖动**（行 ±0.71pp、分支 ±0.72pp；第三次 gate 读数分支 60.23%） |
| `npm test` / coverage-gate / health | **422 pass / ok / ok**；`git status` 仅 `?? .scratch/quality-round-7/` |

---

## 1. (a) 结构边界复核

### 1.1 health 基线

```text
$ node scripts/health.mjs
health: 38 modules, 0 cycle(s), 0 layering violation(s)
health: core imports node:fs in 11 file(s), store in 10 file(s), dead exports 0 (0 new)
exit 0
```

- `node:fs` 11 个：`backup compact doctor evidence lease lock project records reports store util`
- `store` 10 个：`adr backup compact docs doctor evidence gates lease milestones project`
- 与票据要求的 **fs 11 / store 10 / dead 0** 完全一致。
- 对照 `v0.9.84`（tag 实际跑 health）：**fs 15 / store 11 / dead 0**；diff importer 集合后，当前恰好移除 `gates adr docs board` 的 fs 导入（没有新增 fs importer），`export-a2a` 移除 store 导入（没有新增 store importer）。即 15→11、11→10 的账能与具体文件一一对应。

### 1.2 四个模块：`node:fs` 已无，I/O 落点

| 文件 | 还 import `node:fs`? | 文件内容 I/O 现在走 | 仍 import `store`? |
|---|---|---|---|
| `src/core/gates.mjs` | 否 | `readText`、`listDirStrict`（`adrDigest`，从直接 `fs.readdir` 改为 `listDirStrict`） | 是：`loadState/saveState/appendAudit` |
| `src/core/adr.mjs` | 否 | `listDirStrict`、`readText`、`writeText` | 是：`appendAudit/loadState/saveState` |
| `src/core/docs.mjs` | 否 | `ensureDir`、`writeText`、`listDirStrict`、`readText`、`exists` | 是：`appendAudit/loadState/saveState` |
| `src/core/board.mjs` | 否 | `readText`、`writeText`、`syncFile`、`syncDirectory` | 否 |

- grep 四文件无 `node:fs`、无 `fs.` 直接调用；全 `src`/`scripts` 无 `import('node:fs')` / `require('node:fs')`。
- 不是换名藏起来：`git diff v0.9.84..v0.9.88` 显示四处原本的 `import fs from 'node:fs/promises'` 被删，`fs.readdir`/`fs.writeFile`/`fs.mkdir` 调用点分别替换成 util 的 `listDirStrict`/`writeText`/`ensureDir`；`util.mjs` 本身在基线就 import `node:fs`，本轮只在 util 内新增 `listDirStrict`（仅 ENOENT 吞为 `[]`，其他错误继续抛）并导出已有的 `ensureDir`。没有新增“伪 util”或新 fs importer。
- 口径边界：`gates`/`adr`/`docs` 仍 import `store` 做 state/audit I/O（store 本身 import `node:fs`）。这是基线已有、本轮未声称修复的依赖；本轮“移出”的是直接的 `node:fs` / 文件内容 I/O。`board` 连 store 也不依赖。
- 附带行为变化：`board` 从 `fs.writeFile` 改为 `writeText`（临时文件 + fsync + rename），写盘更原子；它随后仍调用 `syncFile`/`syncDirectory`。

### 1.3 `exportA2A`

- `src/core/export-a2a.mjs:27-29`：签名改为 `exportA2A(root, { state } = {})`，缺 `state` 直接 `throw new TypeError('exportA2A needs the loaded state')`；文件头不再 import `store`（只 import `parseTasks`、`listEvidence`、`nowIso`）。
- 调用方（`src` + `test`，排除 `.scratch` 历史快照）共 9 处调用，全部显式传 `state`（`grep "exportA2A("` 共 10 个匹配，其中 1 个是函数定义）：
  - `src/cli.mjs:1594`
  - `src/a2a/server.mjs:53`、`:83`
  - `src/mcp/server.mjs:200`
  - `test/export-a2a.test.mjs` 3 处、`test/cancel.test.mjs` 1 处、`test/contract.test.mjs` 1 处
- `grep -v state` 为空；`src/index.mjs:89` 仅 re-export，不调用。
- 它仍然通过 `parseTasks`/`listEvidence` 读盘（不经过 store），所以“不再 import store”成立，但不等于“完全无 I/O”。

---

## 2. (b) 覆盖率

命令：

```bash
node --test --experimental-test-coverage --test-concurrency=4   # 连跑两次，均 exit 0、422/422 pass
```

| 模块 | run1 行 / 分支 | run2 行 / 分支 | `v0.9.84` 重测 行 / 分支 | 分支变化（对本轮两次） |
|---|---|---|---|---|
| `cli.mjs` | 97.09 / 61.39 | 97.80 / 62.11 | 92.70 / 48.20 | **+13.2 ~ +13.9pp** |
| `text.mjs` | 100 / 71.15 | 100 / 71.15 | 91.35 / 55.81 | **+15.34pp** |
| `backup.mjs` | 100 / 91.67 | 100 / 91.67 | 95.65 / 66.67 | **+25.00pp** |
| `docs.mjs` | 100 / 66.67 | 100 / 66.67 | 94.33 / 56.25 | **+10.42pp** |
| `adr.mjs` | 96.47 / 77.14 | 96.47 / 77.14 | 94.19 / 68.75 | **+8.39pp** |
| all files | 92.82 / 81.14 | 92.90 / 81.26 | 91.89 / 78.72 | +2.42 ~ +2.54pp |

- 两次运行均 `tests 422 / pass 422 / fail 0`。
- `v0.9.84` 对照值由 tag `v0.9.84` 解包到 `/tmp` 后用同一 Node（v26.5.0）重测，399 pass；四个模块与票据给的 55.8 / 66.7 / 56.3 / 68.8 一致（四舍五入）；all files 为 91.89 行 / 78.72 分支（第六轮报告记的是 91.89 / 79.43，分支差 0.71pp，可能是 Node 版本或轮次标签差；本票对照只用五模块读数）。**但票据给 `cli` 的“~52%”在 v0.9.84 不能复现：实测分支 48.20%**。第六轮报告写的是 0.9.85 时 CLI 分支 52.3%→51–56%，所以 ~52% 可能是 0.9.85 的读数，不是 0.9.84。即便如此，当前仍比 ~52% 高 9.4~10.1pp，结论方向不变。
- 报告里“0.9.88：CLI 分支 61.7→62.6%”也没有被复现到 62.6：本次三次读数（两次 `--test-coverage` + 一次 coverage-gate）为 **61.39 / 62.11 / 60.23**，最高 62.11。
- coverage-gate 第三次独立运行（内部也是 `--test-concurrency=4`）：`lines 92.92%, branches 81.05%, functions 87.97%; 42 modules, lowest branch coverage cli.mjs 60.23%`，exit 0。三个 CLI 分支读数都远高于 gate 地板 50%。

### 2.1 稳定性

- `text`/`backup`/`docs`/`adr` 四个模块两次读数逐位相同（连未覆盖行清单也相同）。
- `cli.mjs` 两次不同：run1 `97.09/61.39`，run2 `97.80/62.11`；uncovered 集合的差异正是 1534–1540、1544–1548：
  - 1534–1540 是 `scope suggest` 中“匹配到 commit 后 `git show` 取 touched files”的块；cli-surfaces 的临时项目此时还没有 commit，`security.test.mjs` 则在“无 git 仓库”处提前报错。
  - 1544–1548 是 `scope suggest --apply` 的 apply/报错分支。
  - 递归 grep：`test/` 下没有任何测试传 `--apply`（0 处）。单跑 `test/cli-surfaces.test.mjs` 的覆盖输出也把 1534–1540、1544–1548 列为未覆盖。
  - 因此 run2 把这两段“无测试可执行”的行记为已覆盖，是**覆盖率读数的噪声**（CLI 子进程覆盖合并的抖动），不是测试用例变化；测试结果本身 422/422 稳定。
- 结论：整轮按单次读数报 `cli.mjs` 到小数点后一位不稳；应以约 **60.2–62.1% 分支**的区间理解（map 给的并发允许 ±2pp 内）。四个小模块读数稳定。

---

## 3. (c) 通过项与工作树

| 检查 | 结果 |
|---|---|
| `npm test` | exit 0；`tests 422 / pass 422 / fail 0 / cancelled 0 / skipped 0`（约 43.9s） |
| `npm run coverage`（coverage-gate） | exit 0；`coverage-gate: ok (lines 92.92%, branches 81.05%, functions 87.97%; 42 modules, lowest branch coverage cli.mjs 60.23%)` |
| `node scripts/health.mjs` | exit 0；fs 11 / store 10 / dead 0；0 cycle、0 layering |
| `git status --short` | 仅 `?? .scratch/quality-round-7/`（就是本轮 scratch 写入目录） |

- 失败项：无。
- 本轮没有改动仓库源码；临时解包的 `v0.9.84` 在 `/tmp`，不进入工作树。

---

## 4. 仍未消除 / 备注

1. **`cli.mjs` 覆盖率读数不稳**：同一个代码、同一套测试，连跑两次分支读数差 0.72pp（第三次 60.23），且会出现“无测试执行的行被记为已覆盖”的 V8 覆盖噪声。引用 0.9.88 的 CLI 精确百分比时不应单取一次读数；`coverage-gate` 仍有 ≥10pp 余量，不影响通过。
2. **`scope suggest --apply` 的 CLI 路径仍无测试**；1534–1540（有 commit 的 git show 路径）也没有被 CLI 测试实际执行（cli-surfaces 临时仓库无 commit）。这不影响五个模块的本轮对照数字，但属于 CLI 分支的已知缺口。
3. **结构债没有清零**：core 中仍有 11 个模块直接 import `node:fs`、10 个 import `store`。本轮严格验证的是“点名的四个文件不再 import `node:fs`”与“exportA2A 的 store 依赖移给调用方”，两者都成立；不要把 fs 11 读成“I/O 已全部离开 core”。
4. **票据的基线标注**：“cli ~52%”与本轮重测的 v0.9.84（48.20%）不符；其余四个基线值与 v0.9.84 重测一致。建议下一轮引用时把 CLI 基线注明为 0.9.85（~52.3%）或直接写 0.9.84 的 48.2%。
5. AGENTS.md 说 `store`/`evidence`/`lease` 是仅有的触碰 `.trellis/` 的 core 模块；`gates`/`adr`/`docs` 通过 store 做 state I/O 仍是间接触碰。这是既有架构口径，不在本票范围内。

---

## 5. 结论

票据 01 的三组要求全部可验证且通过：health = fs 11 / store 10 / dead 0；四个指定模块已脱离 `node:fs`，I/O 真移到 util（`listDirStrict`/`ensureDir`/`writeText`），`exportA2A` 的 state 由调用方传入且不再 import store；覆盖率五个模块相比 0.9.84 都有实质提升，唯一需要折扣的是 `cli.mjs` 单次读数在并发下有 ±0.7pp 左右的噪声且会把未执行行记为已覆盖。npm test 422、coverage-gate、health 全通过，工作树只多了 `.scratch/quality-round-7/`。
