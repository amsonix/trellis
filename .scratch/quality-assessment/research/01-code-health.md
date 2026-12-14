# 01 — 代码健康的可测证据

Type: research · Status: draft · Researched: 2026-12-14 10:05–10:30 +08
票据：`.scratch/quality-assessment/issues/01-code-health.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `63ac4c1`（v0.9.61，2026-12-14 "chore: release 0.9.61"）
约束：只读；未运行 `npm test`（按票据要求）；不修改仓库文件。所有数字在 `git archive 63ac4c1` 的解包快照上测得。

> **测量期间工作区发生变化**：10:05 时 `git status` 只有 `?? .scratch/quality-assessment/`；10:20 复查时出现
> `M src/cli.mjs`（+13/−6）与 `M test/task-list-shape.test.mjs`（+27），由外部进程写入（非本次分析）。
> 因此本报告**全部数字钉在 `63ac4c1`**，与 `map.md` 的已测基线（37 文件 / 9,213 行）逐位吻合。复现见附录 B。

---

## 结论（先给答案）

**一句话：结构骨架是健康的——0 个循环依赖、0 条反向依赖边、跨文件文本重复 1.4%、完全无引用的导出只有 5 个；但项目自己写下的两条结构断言被证伪，而且没有任何门禁能拦住它们继续腐化；另外 41% 的代码集中在 2 个文件里。**

| # | 结论 | 置信度 | 推翻条件 |
|---|---|---|---|
| D1 | **模块规模失衡是真实缺陷，且集中度很高**：`project.mjs` 2,029 行（22.1%）、`cli.mjs` 1,740 行（18.9%），两者合计 41.0%；`dispatch()` 单函数 1,019 行、69 个顶层分支 | 0.95 | 若这两个文件被拆到 <500 行/模块且 `dispatch` <200 行，D1 撤销 |
| D2 | **重复实现不是"文本复制"，是"逻辑双写 + 已漂移"**：跨文件精确重复仅 127 行（1.4%），但同一语义在 CLI 与 MCP 各写一遍；其中 task card 投影已经不一致（CLI 11 字段 / MCP 9 字段） | 0.90 | 若两适配器共用 core 的投影与分页函数且字段集相同，D2 撤销 |
| D3 | **死代码极少，不是问题**：243 个导出中只有 5 个完全无引用、30 个只在自身模块内使用（导出面泄漏），1 个未引用的私有函数 | 0.95 | 若出现被 dead-code 扫描器判定的更大集合，D3 需重测 |
| D4 | **依赖方向是正确的**：159 条本地 import 边、0 环、50 条跨层边**全部**指向 adapter→core，无 core→adapter 反向边 | 0.98 | 若出现任意 core→cli/mcp 边或环，D4 撤销 |
| D5 | **`src/core/` 与 FS / 时钟 / 终端并未解耦**：15/31 直接 import `node:fs`，23/31 传递可达；19 处时钟；core 内 `spawn('/bin/sh', ['-c', run])` 与 `cmd.exe` 分支 | 0.97 | 若 core 不再直接持有 fs/child_process 且无时钟调用，D5 撤销 |
| D6 | **"只有 store/evidence/lease 碰 `.trellis/`"是假的**：`backup.mjs` 有 4 处 `.trellis` 字面量，11 个 core 模块直接 import `store.mjs` | 0.95 | 若把 `.trellis` 访问收敛到 3 个模块且其余模块不 import store，D6 撤销 |
| D7 | **没有任何结构性门禁**：0 个测试检查分层规则；0 个 lint / typecheck / devDependency。上述腐化全部是"无人拦截"的结果 | 0.98 | 若 `npm test` 或 CI 中存在分层断言，D7 撤销 |

**给父票据的一句话**：不要用"代码整洁"给这个仓库扣分——它的骨架比大多数同规模项目干净；要扣分的是**"写下来的规则没有一条能被机器证伪"**，以及**两个巨型文件把变更风险集中**。这两项都有便宜的修法（重复双写 / 纯度表述 / 导出面 / 静态分析四项合计 <1 人日即可止血），只有 D1 是真投资。

---

## 评分：3 / 5

### 口径

- 基线 5 分 = 无扣分项；每项扣分独立给出证据与修复代价；扣分之和从 5 中直接减去。
- 无证据的维度不猜，记"未测"（见 §8）。
- 主观判断（分值本身）标注为**判断**，并写出推翻条件。

### 分项

| # | 扣分点 | 扣 | 证据（可复现） | 修复代价 |
|---|---|---|---|---|
| 扣1 | 规模高度集中：2 个文件 = 41% 代码；`dispatch` 1,019 行 / 69 分支 / 82 处 `command ===` | −0.6 | §1 表 + `awk 'NR>=669 && NR<=1687' src/cli.mjs \| wc -l` → 1019 | **M–L**，2–4 人日（拆 `project.mjs` 为 4 模块；`dispatch` 换命令表）。风险中：CLI 错误映射与 `usage()` 文本耦合 |
| 扣2 | CLI 与 MCP 双写同一逻辑且已漂移：card 字段少 2 个、分页校验两套语义 | −0.4 | §2 四处，`grep -n "const card = {" src/cli.mjs src/mcp/server.mjs` | **S–M**，0.5–1 人日（core 增加 `page()` + `taskCard()`，约 120 行改动，顺带消掉契约分歧） |
| 扣3 | 导出面过宽：30 个导出无外部消费者（12.3%），5 个完全无引用；`util.mjs` 32 个导出混 4 类关注点 | −0.2 | §3 表 + 附录 A `exports.mjs` | **S**，1–2 小时（改本地 const / 删 5 个符号），零风险 |
| 扣4 | `core` 纯度契约被证伪（15/31 fs、23/31 传递、19 处时钟、core 内 spawn shell） | −0.6 | §5 逐条核对 + 附录 A `graph.mjs` | 表述修正 **S**（0.5h）；真抽离 **L**，3–5 人日且收益递减——不建议现在做 |
| 扣5 | 零静态分析：无 lint / typecheck / devDeps；死导出与双写只能靠本报告的脚本发现 | −0.2 | `ls -a \| grep -icE "eslint\|tsconfig\|prettier\|biome"` → 0；`node -p "require('./package.json').devDependencies"` → `null` | **S**，2–4 小时（把附录 A 的 4 个脚本收成 `npm run health`，约 80 行） |
| — | **合计** | **−2.0 → 3.0/5** | | |

### 为什么不是 2 分，也不是 4 分（判断）

- **不是 2 分**：0 环、0 反向边、死代码 5 个符号、跨文件文本重复 1.4%、80 个测试文件 / 319 用例 / 993 条断言、运行时依赖 0。这些是**可测的健康面**，2 分会把"骨架健康"错记成"系统性腐烂"。
- **不是 4 分**：两条项目自己写进 `AGENTS.md` 的结构断言（`no clock`、只有 store/evidence/lease 碰 `.trellis/`）被证伪，且**没有任何测试能让它们变红**；41% 的代码在两个文件里，`dispatch` 单函数超过整个 `src/mcp/`（1,019 vs 738 行）。
- 推翻条件：若扣1（规模）拆完、扣2/扣4（双写、纯度表述）修完，分数上限变 4.5；若扣5（门禁）落地，可到 5。

---

## 0. 基线（与 `map.md` 对齐）

| 项 | 值 | 命令 |
|---|---|---|
| 源文件 | 35 个 `src/**/*.mjs`（+2 个 `bin/` = 37） | `find src -name '*.mjs' \| wc -l` |
| 源码行 | **9,193**（src 单独）；src+bin **9,213** | `find src -name '*.mjs' -print0 \| xargs -0 wc -l \| awk '$2!="total"{s+=$1}END{print s}'` |
| 函数 | 254（正则+花括号配对，误差 ±1） | 附录 A `srcstat.mjs` |
| 导出符号 | **243**（含 `export { … }` 块；`srcstat` 只数 `export const/function`，得 236） | 附录 A `exports.mjs` |
| 测试 | 80 文件 / 7,246 行 / 319 用例 / 993 断言 | `ls test/*.test.mjs \| wc -l`；`grep -hoE "^\s*(test\|it)\(" test/*.test.mjs \| wc -l` |
| 运行时依赖 | 0 | `node -p "require('./package.json').dependencies"` → `null` |
| TODO/FIXME | 0 | `grep -rn "TODO\|FIXME\|HACK" src test scripts` → 空 |

**行数口径**：本文一律用 `wc -l`（换行数）。若用 `split('\n').length`，每个文件多 1，总数 9,228——两者都对，只是口径不同。

---

## 1. 模块规模：均值健康，尾部极端

### 1.1 全量分布

```
files=35  lines=9193  mean=263  median=118  p90=630  max=2029
```

中位数 118 行、均值 263 行——**大部分模块是小而专的**。问题全部在尾部：

| 文件 | 行 | 函数 | 最长函数 | 导出 |
|---|---:|---:|---|---:|
| `src/core/project.mjs` | 2,029 | 38 | `computeNext` 135 行 @468 | 26 |
| `src/cli.mjs` | 1,740 | 21 | **`dispatch` 1,019 行 @669** | 1 |
| `src/mcp/server.mjs` | 738 | 5 | `callTool` 28 行 @662 | 0¹ |
| `src/core/tasks.mjs` | 630 | 16 | `parseTaskText` 73 行 @96 | 13 |
| `src/core/gates.mjs` | 493 | 15 | `gateChanges` 26 行 @143 | 15 |
| `src/core/evidence.mjs` | 401 | 20 | `verifyTaskEvidence` 70 行 @319 | 17 |
| `src/core/artifacts.mjs` | 341 | 6 | `checkArtifact` **204 行** @130 | 4 |
| `src/core/util.mjs` | 337 | 31 | `splitTableRow` 34 行 @150 | 32 |
| …（其余 27 个文件均 <200 行） | | | | |

¹ `mcp/server.mjs` 用 `export { readTools, writeTools, tools }` 块导出，`srcstat` 的正则不计这种形式；`exports.mjs` 记为 3 个。

**集中度**：

- 前 2 个文件 = 3,769 行 = **41.0%**
- 前 3 个文件 = 4,507 行 = **49.0%**
- 4 个 >500 行的文件 = 5,137 行 = **55.9%**
- `dispatch` 一个函数（1,019 行）比整个 `src/mcp/`（738 行）还大

**函数长度分布**：`1–10` 行 162 个、`11–25` 行 58 个、`26–50` 行 23 个、`51–100` 行 7 个、`101–200` 行 2 个、`>200` 行 2 个（`dispatch` 1,019、`checkArtifact` 204）。**4 个超长函数占了全仓 1,478 行（16%）。**

### 1.2 `dispatch` 的形态

不是"长 switch"，是**平铺的 if 阶梯**：

| 指标 | 值 |
|---|---:|
| 行范围 | `src/cli.mjs:669–1687`（1,019 行） |
| 顶层 `if (` 分支 | 69 |
| `subcommand === '…'` 比较 | 46 |
| `command === '…'` 比较 | 82（61 个不同命令名） |
| dispatch 内 `if (` 总数（含嵌套） | 195 |

```
awk 'NR>=669 && NR<=1687' src/cli.mjs | wc -l          # 1019
awk 'NR>=669 && NR<=1687' src/cli.mjs | grep -cE "^    if \("   # 69
awk 'NR>=669 && NR<=1687' src/cli.mjs | grep -c "subcommand === '"  # 46
grep -oE "command === '[a-z0-9:-]+'" src/cli.mjs | sort -u | wc -l  # 61
```

**代价**：任何新命令都要在 1,019 行里定位；`HELP` 表（`cli.mjs:345`）、`HELP_DETAILS`（`:337`）、`validateFlags` 白名单（`:89/:105/:118`）与 dispatch 是**四份平行清单**，加一个命令要同步改四处。

### 1.3 `project.mjs` 是一个六职责的上帝模块

26 个导出覆盖六类关注点，同时 import 17 个 core 模块（fan-out 全仓第一）：

| 职责 | 导出 | 数 |
|---|---|---:|
| 脚手架 / 模板 | `TEMPLATE_DIR` `TEMPLATE_MAP` `syncSkill` `initProject` | 4 |
| 检查 | `runChecks` | 1 |
| 状态与导航 | `projectStatus` `nextAction` | 2 |
| 报告 / 简报 | `projectReport` `agentBrief` | 2 |
| 任务变更 | `claimTask` `addTask` `editTask` `taskShow` `cancelTask` `recoverTask` `applyTaskScope` `askTask` `answerTask` `reportTask` `finishTask` `addTasks` `reapLeases` | 13 |
| 证据 / 校验 / 重建 | `addTaskEvidence` `verifyTask` `evidenceFor` `reindex` | 4 |
| **合计** | | **26** |

它自己还**执行 shell**（§5.4）。`init` 的模板写入与 `finish` 的进程编排、`next` 的优先级调度放在同一个文件里，是没有理由的耦合；**四类的共同点只是"都被 CLI 调用"**，这不是内聚。

```
grep -oE "^export (async )?(function|const) [A-Za-z_$]+" src/core/project.mjs | wc -l   # 26
grep -c "from './" src/core/project.mjs                                                  # 17
```

### 1.4 `util.mjs` 是杂物抽屉

337 行 / 32 个导出，同时装着**四类不相干的东西**：

- FS 原语（`exists` `ensureDir` `readText` `writeText` `readJson` `writeJson` `syncFile` `syncDirectory` `renameWithRetry` `listDir` `fileSha256`）—— 11 个
- 时钟（`nowIso`）
- Markdown 解析（`splitSections` `getSection` `splitTableRow` `parseMarkdownTable` `stripHtmlComments` `normalizeHeading`）
- 域字符串规则（`parseScope` `isScopeProse` `covers` `isSafeDomain` `normalizeSource` `parseActor` `assertMaxLength`）

它的 fan-in 是 **17**。这意味着**任何要用 `splitTableRow` 的纯函数模块，都会传递性地获得文件系统能力**——`src/core/checks.mjs` 之所以"fs-free"，只是因为它恰好只 import `constants`。

---

## 2. 重复实现：文本重复很低，逻辑双写且已漂移

### 2.1 先把"重复"测清楚

用 8 行窗口做两轮检测（附录 A `clones.mjs`）：

| 检测口径 | 跨文件克隆组 | 覆盖源码行 | 占比 |
|---|---:|---:|---:|
| 精确行（仅归一化空白） | 11 | 127 | **1.4%** |
| 形状克隆（标识符/数字/字符串全部擦除） | 14 | 167 | 1.8% |

**结论：文本层面的复制粘贴可以忽略。** 只有 1.4%，且最大的一组是 `import` 列表重排（`index.mjs` / `cli.mjs` / `mcp/server.mjs` 各自列出同一批名字）。

### 2.2 真正的重复是"同一语义写两遍"，而且已经漂移

| # | 重复语义 | 位置 | 状态 |
|---|---|---|---|
| R1 | 160 字符截断 `clamp` | `cli.mjs:939` / `mcp/server.mjs:241` | **表达式逐字相同**（仅缩进不同）；而 core 里已有更好的 `clipDisplay`（宽度感知、CJK 安全，`text.mjs:44`），两个适配器都不用 |
| R2 | 分页默认 200 + 截断 | `cli.mjs:933` / `cli.mjs:1163` / `mcp/server.mjs:143` / `mcp/server.mjs:239` | 4 处。CLI 用 `Number.parseInt` + `throw UsageError`；MCP 靠 JSON Schema `minimum: 0`（**运行时无校验**，传负值会静默返回全部） |
| R3 | task card 投影 | `cli.mjs:1173` / `mcp/server.mjs:150` | **已漂移**：CLI 11 字段，MCP 9 字段，缺 `source`、`effectiveSource` |
| R4 | record 摘要投影 | `cli.mjs:943` / `mcp/server.mjs:245` | 字段相同，逻辑相同（尚未漂移，但也没有共享点） |
| R5 | JSONL 追加（mkdir + open 'a'） | `evidence.mjs:39` / `records.mjs:17` | 两处独立实现 |
| R6 | evidence 分片枚举 | `compact.mjs:34`（`readdir` @36）/ `evidence.mjs:104`（`readdir` @105） | 两处独立实现 |
| R7 | JSONL 逐行读取 + 跳过空行 + JSON.parse | `records.mjs:36` / `reports.mjs:42` | 两处独立实现 |

**R3 是可验证的行为差异**（不是审美问题）：

```
grep -n "const card = {" src/cli.mjs src/mcp/server.mjs     # 1173 / 150
diff <(sed -n '1174,1188p' src/cli.mjs) <(sed -n '152,163p' src/mcp/server.mjs)
# CLI 独有: source, effectiveSource
```

也就是说：**同一个 `task list`，CLI 告诉你 `source`，MCP 不告诉**；而 `effectiveSource` 需要 `sourceMap(tasks)`，MCP 的 `task_list` 根本没有调用（`grep -n sourceMap src/mcp/server.mjs` → 空）。

**根因**：core 里没有 `taskCard(tasks, task)` / `page(items, {limit})` 这样的**单一投影点**。`records.mjs` 有一个 `recordSummary(root)`，但它返回的是计数（open/gap/decision/high），不是投影，名字容易误导。

**修复代价**：在 core 增加两个纯函数（~60 行）+ 两个适配器改成调用（~60 行）。**这是本次评估里性价比最高的一项**：同时消掉 4 处分页、2 处截断、2 处投影，并且顺手把 R3 的契约分歧变成不可能。

---

## 3. 死代码：数量很小，但"导出面泄漏"明显

| 类别 | 数量 | 明细 |
|---|---:|---|
| A. 完全无引用（无 importer、本模块也不使用） | **5** | `checks.mjs:28 worstSeverity`、`constants.mjs:5 STAGES`、`tasks.mjs:23 TASK_HEADERS`、`util.mjs:323 isNonEmpty`、`util.mjs:335 toPosix` |
| B. 只在本模块内使用却仍然 `export` | **30** | 见下 |
| C. 公共 API（`index.mjs`）里无任何消费者 | **0** | 公共面没有僵尸导出 |

**A 类逐个可证**：每个名字在全仓只出现 1 次（就是定义本身）：

```
for n in worstSeverity STAGES TASK_HEADERS isNonEmpty toPosix; do
  printf "%s: " "$n"; grep -rn "\b$n\b" --include=*.mjs src test bin scripts | wc -l
done
# 5 行输出,全是 1
```

**另有 1 个未引用的私有函数**：`compact.mjs:24 async function readSize`（全文件只有定义、无调用）。它是 `compact` 重构后的残留——现行路径改用 `fs.stat`（`compact.mjs:109,137`）与 `Buffer.byteLength`（`:82`）算字节/行数，`readSize` 已无职责。

```
grep -c "readSize" src/core/compact.mjs        # 1:只有定义
```

**B 类前 10**（`exports.mjs` 输出，`localRefs` = 本模块内引用次数）：

| 模块 | 名字 | localRefs |
|---|---|---:|
| `mcp/server.mjs` | `tools` | 9 |
| `evidence.mjs` | `RETRACTOR_ROLES` | 6 |
| `lease.mjs` | `loadLeases` | 5 |
| `evidence.mjs` | `shardPath` | 4 |
| `gates.mjs` | `normalizeArtifact` | 3 |
| `profiles.mjs` | `PROFILES` | 3 |
| `util.mjs` | `normalizeDomain` | 3 |
| `mcp/server.mjs` | `readTools` / `writeTools` | 3 / 3 |
| `lease.mjs` | `leasesPath` / `saveLeases` | 2 / 2 |
| `store.mjs` | `AUDIT_KEEP` / `STATE_FILE` / `stateDir` | 2 / 1 / 1 |

B 类不是"死代码"，是**没必要的公共面**：`STATE_FILE`、`RECORDS_FILE`、`REPORTS_DIR` 这类常量一旦 `export`，就变成别人可以依赖的契约，而实际上只有本模块用。

**导出面总量**：243 个导出符号中 30 个（12.3%）没有外部消费者，5 个完全无引用。

**判断**：死代码维度**几乎不扣分**——5 个符号都是 1–4 行的小东西，删掉零风险。真正的问题不是"死"，是"公共面在无成本地增长"（扣3，−0.2）。

---

## 4. 依赖方向：全仓最健康的一面

| 指标 | 值 |
|---|---:|
| 本地 import 边 | 159 |
| 循环依赖 | **0** |
| 跨层边（core ↔ adapter） | 50，**全部是 adapter → core** |
| core 反向依赖 adapter | **0** |
| `src/core` 内部 DAG | 无环 |

**fan-in 前 5**：`constants` 19、`errors` 17、`util` 17、`store` 14、`tasks` 13。

```
node /tmp/graph.mjs .        # 附录 A；输出 edges / cycles / cross-layer / fan-in
```

**分层是清晰的三段式**，且执行得很干净：

```
bin/trellis.mjs, bin/trellis-mcp.mjs        (入口)
   └── src/cli.mjs  src/mcp/server.mjs  src/a2a/server.mjs   (适配器,负责解析/输出)
          └── src/core/*.mjs                                  (域)
                 └── constants / errors / util                 (基座)
```

`src/index.mjs` 是公共库面（59 个名字），只 re-export core，不引入逻辑。这个设计是对的。

**两个值得注意的耦合**：

1. **`mutations.mjs` 是锁门面**：53 行、21 个导出、**0 个自有函数**——全部是 `const locked = (fn) => (root, ...args) => withLock(root, () => fn(root, ...args))` 的包装。设计本身合理（"core 无锁，变更走这个入口"），但它的文件头注释写着 **"The core modules stay pure and lock-free"**——与 §5 的实测直接冲突（`src/core/project.mjs` 既持有 fs、又 spawn shell）。**锁不是 purity 的替代品。**
2. **`util.mjs` 作为基座同时是 FS 入口**（§1.4）：fan-in 17 意味着"纯模块"很容易被传染。`checks.mjs`/`constants.mjs`/`errors.mjs`/`frontmatter.mjs`/`profiles.mjs` 的纯度是**偶然的**，不是设计保证的。

---

## 5. `src/core` 与 FS / 终端 / 时钟的解耦：逐条核对 `AGENTS.md`

`AGENTS.md` 写了 6 条可证伪的结构断言。逐条实测：

| # | 断言（原文） | 实测 | 判定 |
|---|---|---|---|
| A1 | `src/core/` … **no network** | core 内 `node:http`/`node:net` 引用 = 0（唯一 HTTP 在 `src/a2a/server.mjs`，非 core） | ✅ **成立** |
| A2 | `src/core/` … **no clock** | `Date.now()` / `new Date()` **19 处，分布 9 个文件** | ❌ **证伪** |
| A3 | `src/core/` … **no process.exit** | `process.exit` 在 core = **0** | ✅ **成立** |
| A4 | Keep `src/core/` free of filesystem … where possible | **15/31** 直接 `import 'node:fs/promises'`；**23/31** 传递可达；**74 个 `fs.*` 调用点** | ❌ **证伪**（"where possible" 是唯一的退路，见下） |
| A5 | The **store, evidence and lease** modules are the **only** core modules that touch `.trellis/` | `.trellis` 字面量出现在 **`backup.mjs`（4 处）**、`constants.mjs`（`META_DIR`）、`scope.mjs`（1 处过滤）；**11 个 core 模块** import `store.mjs` | ❌ **证伪** |
| A6 | 零运行时依赖 | `dependencies: null` | ✅ **成立** |

### 5.1 时钟：19 处 / 9 个文件

```
grep -ro "Date\.now()\|new Date()" src/core/ | sort | uniq -c | sort -rn
#   4 src/core/project.mjs:Date.now()     3 src/core/lock.mjs:new Date()     3 src/core/lock.mjs:Date.now()
#   2 src/core/compact.mjs:Date.now()     1 src/core/util.mjs:new Date()     1 src/core/text.mjs:Date.now()
#   1 src/core/tasks.mjs:new Date()       1 src/core/lease.mjs:Date.now()    1 src/core/evidence.mjs:Date.now()
#   1 src/core/doctor.mjs:Date.now()      1 src/core/compact.mjs:new Date()
# 合计 19 处 / 9 个文件（按行数则是 18 行：lock.mjs:30 一行写了两个 new Date()）
```

后果不是"违反教条"，是**测试只能靠真实时间**：`text.mjs:78` 的租约年龄、`project.mjs:802` 的 `ageDays`、`lock.mjs` 的 `STALE_MS` 判定，都必须造时间差才能测；`util.mjs:93 nowIso()` 让"当前时间"成为 17 个 fan-in 消费者的隐式输入。

### 5.2 文件系统：15/31 直接，23/31 传递

| 层 | 模块 |
|---|---|
| 直接 `node:fs`（15） | `adr` `backup` `board` `compact` `docs` `doctor` `evidence` `gates` `lease` `lock` `project` `records` `reports` `store` `util` |
| 传递可达（+8） | `artifacts` `coverage` `export-a2a` `milestones` `mutations` `scope` `search` `tasks` |
| fs-free（8） | `checks` `constants` `errors` `frontmatter` `git` `identity` `profiles` `text` |

`fs.*` 调用点共 **74** 个：

```
grep -ohE '(^|[^A-Za-z_$])fs\.[a-zA-Z]+' src/core/*.mjs | wc -l    # 74
# 注意:直接 grep -oh 'fs\.[a-zA-Z]*' 会多数 3 个 —— recordRefs.set/has/get 里的 "Refs."
```

**fs-free 的 8 个里还有 3 个不纯**：`git.mjs` 起子进程、`identity.mjs` 读 `process.env`、`text.mjs` 有时钟。**真正"纯且确定"的 core 模块只有 5 个（16%）：`checks` `constants` `errors` `frontmatter` `profiles`。**

### 5.3 `.trellis/` 访问并没有收敛到 3 个模块

- `backup.mjs` **直接构造** `.trellis` 路径并 `fs.cp` 整个目录（`backup.mjs:15,17,30,34`）——它是第 4 个写 `.trellis` 的 core 模块，不在名单里。
- `constants.mjs:3 META_DIR = '.trellis'` 是唯一的字面量来源（这点做得好）。
- `scope.mjs:13` 过滤 `.trellis` 前缀（只读，无害）。
- 另外 **11 个 core 模块直接 import `store.mjs`**：`adr backup compact docs doctor evidence export-a2a gates lease milestones project`。走 store 是" sanctioned gateway"，所以这不算绕过；但**它说明 `.trellis` 的读路径有 11 个入口**，"只有三个模块碰它"在字面上已经不成立。

```
grep -rn "'\.trellis'" src/core/*.mjs          # 6 处:backup×4, constants×1, scope×1
grep -l "from './store.mjs'" src/core/*.mjs | wc -l   # 11
```

### 5.4 最重的一处：core 里执行 shell

`finishTask`（`src/core/project.mjs:1853`）把验证命令**真的跑起来**：

```
src/core/project.mjs:1888   if (process.platform === 'win32') {
src/core/project.mjs:1892   await fs.writeFile(batch, `@echo off\r\n${run}\r\n`, 'utf8');
src/core/project.mjs:1893   shell = process.env.ComSpec || 'cmd.exe';
src/core/project.mjs:1896   shell = '/bin/sh';
src/core/project.mjs:1900   const child = spawn(shell, args, { cwd: root });
```

一个名为"纯领域"的模块里，同时存在：`spawn`、`process.platform`、`process.env.ComSpec`、临时 `.cmd` 文件写入、`setTimeout` + `SIGKILL`、stdout/stderr 聚合、退出码转证据。而这条路径产出的 **evidence 是 `done` 转换的阻塞前提**——也就是说**最关键的阻塞检查，其证据来自 core 内部的任意 shell 执行**。

这一处让 `AGENTS.md` 的 "pure domain" 与 `mutations.mjs` 的 "core modules stay pure and lock-free" 双双失效。**它不是 bug（功能正确、有测试），但它把"纯"这个可用作推理前提的属性彻底拿掉了**：任何"core 是无副作用的、可以在沙箱里跑"的假设都不成立。

### 5.5 其他污染

| 污染 | 处数 | 位置 |
|---|---:|---|
| `process.env` 读取 | 10 | `board`（2，字节阈值）、`identity`（2，`TRELLIS_AGENT`/`TRELLIS_SESSION`）、`lease`（1）、`project`（5，含 `TRELLIS_STRICT`/`TRELLIS_NO_TAKEOVER`/`ComSpec`） |
| `Math.random()` | 4 | `evidence.mjs:250`（EV id）、`lease.mjs:107`（L id）、`store.mjs:117` + `compact.mjs:50`（临时文件名） |
| `console.*` | **0** | ✅ 终端输出确实只在 `cli.mjs` |
| `process.exit` | **0** | ✅ |

**判断**：A1/A3/A6 三条成立，说明作者是**有意识地**守住"网络、退出、依赖"三条线；A2/A4/A5 三条失守，说明**没有被门禁盯住的那几条线就守不住**——这正好是 §6 的论点。

---

## 6. 结构性防腐：一条门禁都没有

| 检查项 | 存在？ | 证据 |
|---|---|---|
| lint（eslint / oxlint / biome） | ❌ | `ls -a \| grep -icE "eslint\|biome\|oxlint"` → 0 |
| 类型检查（tsconfig / jsconfig + checkJs） | ❌ | `find . -maxdepth 2 \( -name "tsconfig*.json" -o -name "jsconfig*.json" \)` → 空 |
| 格式化（prettier / editorconfig） | ❌ | `ls .prettierrc* .editorconfig` → 0 个 |
| 重复度门禁（jscpd / 自制） | ❌ | 无 |
| 死导出检测（knip / ts-prune） | ❌ | 无 |
| devDependencies | ❌ | `null`（**一个都没有**） |
| 分层规则测试（core 不许 import fs） | ❌ | `grep -rn "node:fs" test/*.mjs \| grep -c "src/core"` → **0** |
| CI 跑什么 | — | `node --test` + 覆盖率门禁（80/60/70，仅 ubuntu+node22）+ `--version` 冒烟 |

```
node -p "require('./package.json').devDependencies"   # null
ls -a | grep -icE "eslint|prettier|tsconfig|biome|jscpd|knip"   # 0
grep -rn "node:fs" test/*.mjs | grep -c "src/core"     # 0
```

**这是本报告最重要的一条**，因为它解释了 §2/§3/§5 的每一项：

`AGENTS.md` 开篇写的是 **"A rule that cannot fail is not a rule. Every blocking check in `src/core/` needs a negative control in `test/`."** —— 这条原则只被用在了**协议规则**上（很好，319 个用例 / 993 条断言），**没有被用在项目自己的结构规则上**。结果是：

- `no clock` 规则写了，但没测 → 19 处漂移
- "只有 3 个模块碰 `.trellis`"写了，但没测 → `backup.mjs` 直接写它
- "core 尽量不碰 FS"写了，但没测 → 15/31
- "core 是 pure domain"写了，但没测 → 它 spawn shell

**修复成本极低**：一个 20 行的测试就能把 A2/A4/A5 变成永远红/绿：

```js
// 概念示意（未落地，仅说明代价）
test('core stays fs-free where the ledger is concerned', () => {
  for (const f of fs.readdirSync('src/core')) {
    if (f === 'store.mjs' || f === 'evidence.mjs' || f === 'lease.mjs') continue;
    assert.equal(/from 'node:fs/.test(fs.readFileSync(`src/core/${f}`, 'utf8')), false, f);
  }
});
```

它会立刻变红（15 个违例），于是有两个诚实的选择：**修代码**，或**改文档**。现在这个仓库选了第三条路：两边都不动。

---

## 7. 扣分点 → 证据 → 修复代价（决策视图）

| 优先级 | 扣分点 | 证据（一行命令） | 修法 | 代价 | 收益 |
|---|---|---|---|---|---|
| **P0** | 结构规则无门禁（扣5） | `grep -rn "node:fs" test/*.mjs \| grep -c "src/core"` → 0 | 加 ~20 行结构测试 + 把附录 A 收成 `npm run health`；先让测试红，再二选一（改代码 or 改文档） | **S**，2–4h | 让 §5 的腐化**停止增长**；之后每次评审都有机器依据 |
| **P1** | CLI/MCP 双写漂移（扣2） | `grep -n "const card = {" src/cli.mjs src/mcp/server.mjs` | core 增 `page()` + `taskCard()`，两适配器改调用 | **S–M**，0.5–1d | 消 4 处分页 + 2 处截断 + 1 处已发生的契约分歧 |
| **P1** | 导出面泄漏（扣3） | 附录 A `exports.mjs` | 删 5 个死导出；30 个 B 类改本地 `const` | **S**，1–2h | 公共面从 243 降到 ~208，无风险 |
| **P2** | core 纯度表述失真（扣4 的一半） | 附录 A `graph.mjs` | 改 `AGENTS.md` 3 处措辞 + `mutations.mjs` 头注释；**不要**急着搬 fs | **S**，0.5h | 文档与现实一致；后续评审不再被误导 |
| **P2** | 规模集中（扣1） | `wc -l src/core/project.mjs src/cli.mjs` | 拆 `project.mjs` → `bootstrap` / `status` / `report` / `mutations`；`dispatch` → 命令表（`Map<command, handler>`） | **M–L**，2–4d | 变更风险下降；单文件可读性提升 |
| **P3** | core 真解耦（扣4 的另一半） | `graph.mjs` → 23/31 | 把 fs 原语从 `util` 抽出为 `fsx.mjs`，core 其余模块只依赖纯 util | **L**，3–5d | 可测性提升（现在 **76/80** 个测试文件需要真实临时目录）；**但收益递减，不建议本轮做** |

### 不建议做的事

- **不要为了"core 不许碰 fs"去重写证据/存储层**。`store`/`evidence`/`lease`/`records`/`reports` 的 fs 使用是**本体的**（JSONL 就是存储），把它们搬到 adapter 只会把 IO 逻辑复制到两个 adapter（正是扣2 的成因）。
- **不要加 eslint 全家桶**。项目显式零依赖；把本报告的 4 个脚本变成 `npm run health`（~80 行，零依赖）已经覆盖 lint 抓不到的真正问题（分层、重复、死导出）。

---

## 8. 未测 / 边界

| 项 | 状态 | 说明 |
|---|---|---|
| 实测覆盖率 | **未测** | 按票据要求没跑 `npm test`/`coverage`。`map.md` 记的"行 89% / 分支 76% / 函数 80%"是基线转述，未复核 |
| 测试有效性 / negative control 完备性 | **交给票据 02** | 本报告只统计了测试规模（80 文件 / 319 用例 / 993 断言 / 76 of 80 需要真实临时目录），未评估断言质量 |
| 运行时性能与规模 | **交给票据 04** | 分页默认 200 的现象在此只作为重复点记录，未做基准 |
| 契约一致性 | **交给票据 03** | §2 的 R3（card 字段差异）是**代码健康视角**的"双写漂移"；它是否构成契约缺陷由 03 判定 |
| 模块规模阈值 | **判断，非测量** | "500 行/模块"、"200 行/函数"是行业经验值，不是本项目写下的标准。若维护者认为 2,000 行可接受，扣1 的权重应下调 |
| `git` 起子进程（`git.mjs`） | 记录，不扣分 | 它被 `evidence` 用于取 HEAD，属于"域需要"，且失败被容忍；只作为"8 个 fs-free 模块里 3 个其实不纯"的注脚 |

---

## 附录 A — 提取脚本（零依赖，只读）

四个脚本，无需安装任何东西，`node ≥20` 直接跑。参数是仓库路径。

### A.1 模块规模 / 函数 / 最长函数 / 导出数

```bash
cat > /tmp/srcstat.mjs <<'EOF'
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(process.argv[2] || '.');
const walk = (d, o = []) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.mjs$/.test(e.name) ? [path.join(d, e.name)] : []));
const strip = (s) => { let o = '', i = 0; while (i < s.length) { const c = s[i], n = s[i + 1];
  if (c === '/' && n === '/') { while (i < s.length && s[i] !== '\n') { o += ' '; i++; } }
  else if (c === '/' && n === '*') { o += '  '; i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) { o += s[i] === '\n' ? '\n' : ' '; i++; } o += '  '; i += 2; }
  else if ("'\"`".includes(c)) { const q = c; o += q; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') { o += '  '; i += 2; continue; } o += s[i] === '\n' ? '\n' : ' '; i++; } o += q; i++; }
  else { o += c; i++; } } return o; };
const lineOf = (t, i) => t.slice(0, i).split('\n').length;
const close = (s, b) => { let d = 0; for (let i = b; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && !--d) return i; } return -1; };
const rows = [];
for (const f of walk(path.join(ROOT, 'src')).sort()) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  const raw = fs.readFileSync(f, 'utf8'), code = strip(raw), defs = [];
  for (const m of code.matchAll(/(?:^|\n)(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    const b = code.indexOf('{', m.index + m[0].length - 1); if (b < 0) continue; const e = close(code, b); if (e > 0) defs.push({ n: m[1], s: lineOf(code, m.index), e: lineOf(code, e) }); }
  for (const m of code.matchAll(/(?:^|\n)(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{/g)) {
    const b = m.index + m[0].length - 1, e = close(code, b); if (e > 0) defs.push({ n: m[1], s: lineOf(code, m.index), e: lineOf(code, e) }); }
  const d = defs.map((x) => ({ ...x, len: x.e - x.s + 1 })).sort((a, b) => b.len - a.len);
  const ex = new Set([...raw.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
  rows.push({ rel, lines: raw.split('\n').length - 1, fns: d.length, max: d[0]?.len ?? 0, at: `${d[0]?.n ?? '-'}:${d[0]?.s ?? 0}`, ex: ex.size });
}
for (const r of rows.sort((a, b) => b.lines - a.lines)) console.log(`${r.lines}\t${r.fns}\t${r.max}\t${r.at}\t${r.ex}\t${r.rel}`);
const L = rows.map((r) => r.lines).sort((a, b) => a - b);
console.log(`files=${rows.length} lines=${L.reduce((a, b) => a + b, 0)} mean=${(L.reduce((a, b) => a + b, 0) / L.length).toFixed(0)} median=${L[L.length >> 1]} p90=${L[Math.floor(L.length * 0.9)]} max=${L.at(-1)}`);
console.log(`functions=${rows.reduce((s, r) => s + r.fns, 0)} exports=${rows.reduce((s, r) => s + r.ex, 0)}`);
EOF
node /tmp/srcstat.mjs .
# 列: 行数  函数数  最长函数行数  最长函数名:起始行  导出数  路径
# 注意：起始行因正则吞掉前导换行会比实际少 1（dispatch 显示 668，声明在 669）；
#       函数计数是启发式的（正则 + 花括号配对），误差 ±1。
```

### A.2 依赖图 / 环 / 分层 / 传递 FS / 纯度计数

```bash
cat > /tmp/graph.mjs <<'EOF'
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(process.argv[2] || '.');
const walk = (d, o = []) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.mjs$/.test(e.name) ? [path.join(d, e.name)] : []));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const files = walk(path.join(ROOT, 'src'));
const deps = new Map(), direct = new Set(), count = new Map();
for (const f of files) {
  const r = rel(f), s = fs.readFileSync(f, 'utf8'), d = new Set();
  if (/from 'node:fs/.test(s)) direct.add(r);
  for (const m of s.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) if (m[1].startsWith('.')) d.add(rel(path.resolve(path.dirname(f), m[1])));
  count.set(r, { clock: (s.match(/Date\.now\(|new Date\(/g) || []).length, exit: (s.match(/process\.exit/g) || []).length,
    env: (s.match(/process\.env/g) || []).length, console: (s.match(/console\./g) || []).length,
    spawn: (s.match(/node:child_process/g) || []).length, fs: (s.match(/\bfs\.[a-zA-Z]+/g) || []).length });
  deps.set(r, d);
}
const fanIn = new Map();
for (const d of deps.values()) for (const t of d) fanIn.set(t, (fanIn.get(t) || 0) + 1);
console.log('edges=' + [...deps.values()].reduce((s, d) => s + d.size, 0));
console.log('fan-in:'); for (const [k, v] of [...fanIn].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${v}\t${k}`);
const color = new Map(), cyc = [];
const dfs = (u, st) => { color.set(u, 1); st.push(u);
  for (const v of deps.get(u) || []) { if (!deps.has(v)) continue;
    if (color.get(v) === 1) cyc.push([...st.slice(st.indexOf(v)), v].join(' -> ')); else if (!color.get(v)) dfs(v, st); }
  st.pop(); color.set(u, 2); };
for (const f of deps.keys()) if (!color.get(f)) dfs(f, []);
console.log('cycles=' + (cyc.length ? '\n' + cyc.join('\n') : 'none'));
const cross = [];
for (const [f, d] of deps) for (const t of d) if (f.startsWith('src/core/') !== t.startsWith('src/core/')) cross.push([f, t]);
console.log(`cross-layer edges=${cross.length}; core-imports-adapter=${cross.filter(([f]) => f.startsWith('src/core/')).length}`);
const core = [...deps.keys()].filter((f) => f.startsWith('src/core/'));
console.log('core importing node:fs directly: ' + core.filter((f) => direct.has(f)).length + '/' + core.length);
let taint = new Set(direct), changed = true;
while (changed) { changed = false; for (const [f, d] of deps) if (!taint.has(f) && [...d].some((x) => taint.has(x))) { taint.add(f); changed = true; } }
console.log('core reaching node:fs transitively: ' + core.filter((f) => taint.has(f)).length + '/' + core.length);
console.log('fs-free core: ' + core.filter((f) => !taint.has(f)).join(' '));
const tot = { clock: 0, exit: 0, env: 0, console: 0, spawn: 0, fs: 0 };
console.log('\ncore purity counters (clock exit env console childproc):');
for (const [f, c] of [...count].filter(([f]) => f.startsWith('src/core/'))) {
  tot.clock += c.clock; tot.exit += c.exit; tot.env += c.env; tot.console += c.console; tot.spawn += c.spawn; tot.fs += c.fs;
  if (c.clock || c.exit || c.env || c.console || c.spawn) console.log(`  ${f.replace('src/core/', '')}\t${c.clock}\t${c.exit}\t${c.env}\t${c.console}\t${c.spawn}`);
}
console.log('  TOTAL\t' + [tot.clock, tot.exit, tot.env, tot.console, tot.spawn].join('\t'));
console.log('  fs call sites in core=' + tot.fs);
EOF
node /tmp/graph.mjs .
```

### A.3 死导出 / 导出面泄漏

```bash
cat > /tmp/exports.mjs <<'EOF'
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(process.argv[2] || '.');
const walk = (d, o = []) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? (['node_modules', '.git', 'dist'].includes(e.name) ? [] : walk(path.join(d, e.name))) : /\.mjs$/.test(e.name) ? [path.join(d, e.name)] : []));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const src = walk(path.join(ROOT, 'src')), all = [...src, ...walk(path.join(ROOT, 'test')), ...walk(path.join(ROOT, 'bin')), ...walk(path.join(ROOT, 'scripts'))];
const exp = new Map();
for (const f of src) {
  const s = fs.readFileSync(f, 'utf8'), names = new Set();
  for (const m of s.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const p of m[1].split(',')) {
    const t = p.trim().split(/\s+as\s+/).pop().trim(); if (/^[A-Za-z_$][\w$]*$/.test(t)) names.add(t); }
  exp.set(rel(f), names);
}
const importers = new Map();
for (const f of all) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]*)['"]/g))
    for (const p of m[1].split(',')) {
      const n = p.trim().split(/\s+as\s+/)[0].trim(); if (!/^[A-Za-z_$][\w$]*$/.test(n)) continue;
      if (!importers.has(n)) importers.set(n, new Set()); importers.get(n).add(rel(f)); }
}
const pub = new Set();
{ const s = fs.readFileSync(path.join(ROOT, 'src/index.mjs'), 'utf8');
  for (const m of s.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const p of m[1].split(',')) {
    const t = p.trim().split(/\s+as\s+/).pop().trim(); if (t) pub.add(t); } }
const rows = [];
for (const [mod, names] of exp) { if (mod === 'src/index.mjs') continue;
  const s = fs.readFileSync(path.join(ROOT, mod), 'utf8');
  for (const n of names) {
    const rest = s.replace(/^export\s+\{[^}]*\};?$/gm, '').replace(new RegExp('^export\\s+(?:async\\s+)?(?:function|const|let|var|class)\\s+' + n + '\\b', 'gm'), '');
    rows.push({ mod, n, local: (rest.match(new RegExp('\\b' + n.replace(/\$/g, '\\$') + '\\b', 'g')) || []).length,
      ext: (importers.get(n) || new Set()).size, public: pub.has(n) }); } }
const A = rows.filter((r) => !r.ext && !r.local), B = rows.filter((r) => !r.ext && r.local && !r.public);
console.log('A. truly dead:'); for (const r of A) console.log(`  ${r.mod}\t${r.n}`); console.log(`  count=${A.length}`);
console.log('B. over-exported (used only inside its module):');
for (const r of B.sort((a, b) => b.local - a.local)) console.log(`  ${r.mod}\t${r.n}\tlocalRefs=${r.local}`); console.log(`  count=${B.length}`);
console.log('total exported symbols=' + rows.length);
EOF
node /tmp/exports.mjs .
```

### A.4 跨文件重复检测（行窗口）

```bash
cat > /tmp/clones.mjs <<'EOF'
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(process.argv[2] || '.'), MIN = Number(process.argv[3] || 8);
const walk = (d, o = []) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.mjs$/.test(e.name) ? [path.join(d, e.name)] : []));
const norm = (l) => l.trim().replace(/\s+/g, ' ').replace(/[;,]$/, '');
const shape = (l) => norm(l).replace(/'[^']*'/g, 'S').replace(/`[^`]*`/g, 'S').replace(/"[^"]*"/g, 'S')
  .replace(/\b\d+(\.\d+)?\b/g, 'N')
  .replace(/\b[A-Za-z_$][\w$]*\b/g, (w) => (/^(const|let|var|function|return|if|else|for|of|in|await|async|new|throw|typeof|import|export|from|class|try|catch|finally|while|switch|case|break|continue|default|delete|void|yield|null|undefined|true|false|this)$/.test(w) ? w : 'ID'));
const lines = new Map();
for (const f of walk(path.join(ROOT, 'src')).sort()) {
  const r = path.relative(ROOT, f).split(path.sep).join('/');
  lines.set(r, fs.readFileSync(f, 'utf8').split('\n').map((raw, i) => ({ rel: r, n: i + 1, norm: norm(raw), shape: shape(raw) })));
}
const detect = (key, label) => {
  const idx = new Map();
  for (const [rel, arr] of lines) for (let i = 0; i + MIN <= arr.length; i++) {
    const win = arr.slice(i, i + MIN);
    if (win.filter((x) => x[key].length > 2 && !/^[}{]$/.test(x[key])).length < MIN) continue;
    const h = win.map((x) => x[key]).join('\n');
    if (!idx.has(h)) idx.set(h, []); idx.get(h).push({ rel, line: arr[i].n }); }
  const groups = [...idx.entries()].filter(([, v]) => new Set(v.map((x) => x.rel)).size > 1);
  groups.sort((a, b) => b[0].length - a[0].length);
  console.log(`\n### ${label}: ${groups.length} cross-file clone groups (window=${MIN})`);
  for (const [h, v] of groups.slice(0, 12)) {
    const places = [...new Map(v.map((x) => [x.rel + ':' + x.line, x])).values()];
    console.log(`- [${places.length}] ${places.map((p) => p.rel.replace('src/', '') + ':' + p.line).join(' | ')}`);
    console.log('  ' + h.split('\n').slice(0, 2).map((x) => x.slice(0, 90)).join(' ⏎ ')); }
  const cov = new Set();
  for (const [, v] of groups) for (const p of v) for (let k = 0; k < MIN; k++) cov.add(p.rel + ':' + (p.line + k));
  console.log(`  covered source lines: ${cov.size}`); return cov.size; };
const a = detect('norm', 'exact-line clones'), b = detect('shape', 'shape clones');
console.log(`\nexact=${a} shape=${b}`);
EOF
node /tmp/clones.mjs . 8
```

---

## 附录 B — 复现配方

工作区会被并发修改，所以要钉住 commit：

```bash
# 1. 解出干净快照（只读仓库，不写仓库）
rm -rf /tmp/trellis-at-head && mkdir -p /tmp/trellis-at-head
git -C /Users/micoshowtime/Documents/trellis archive 63ac4c1 | tar -x -C /tmp/trellis-at-head
cd /tmp/trellis-at-head

# 2. 校验基线（应打印 35 / 9193 / 20 / 37）
find src -name '*.mjs' | wc -l
find src -name '*.mjs' -print0 | xargs -0 wc -l | awk '$2!="total"{s+=$1}END{print s}'
cat bin/*.mjs | wc -l
find src bin -name '*.mjs' | wc -l

# 3. 跑四个脚本（附录 A 落盘后）
node /tmp/srcstat.mjs .    # §1
node /tmp/graph.mjs .      # §4 §5
node /tmp/exports.mjs .    # §3
node /tmp/clones.mjs . 8   # §2

# 4. 单点核对（不需要脚本的几条）
grep -rn "Date\.now()\|new Date()" src/core/*.mjs | wc -l                 # 18 行 / 19 次
grep -rn "process\.exit" src/core/*.mjs | wc -l                          # 0
grep -rn "spawn(" src/core/*.mjs | wc -l                                 # 1
grep -rn "'\.trellis'" src/core/*.mjs                                    # 6
grep -l "from './store.mjs'" src/core/*.mjs | wc -l                      # 11
grep -n "=== undefined ? 200" src/cli.mjs src/mcp/server.mjs             # 4 处
grep -n "slice(0, 160)" src/cli.mjs src/mcp/server.mjs                   # 2 处
grep -n "const card = {" src/cli.mjs src/mcp/server.mjs                  # 1173 / 150
awk 'NR>=669 && NR<=1687' src/cli.mjs | wc -l                            # 1019
node -p "require('./package.json').devDependencies"                      # null
grep -rn "node:fs" test/*.mjs | grep -c "src/core"                       # 0

# 测试对真实文件系统的依赖（§7 P3 的 76/80）
( grep -l "mkdtemp" test/*.test.mjs; grep -l "from './helpers.mjs'" test/*.test.mjs ) | sort -u | wc -l
```

若要复核**当前工作区**（含并发修改），把第 1 步换成 `cd /Users/micoshowtime/Documents/trellis`，
但请注意 `src/cli.mjs` 在 2026-12-14 10:20 之后已比 `63ac4c1` 多 7 行（另 `test/task-list-shape.test.mjs` +27 行），
`srcstat` 的输出会与本文差 7。

---

## 附：与 `map.md` 基线的对账

| 项 | `map.md` 记 | 本文实测（`63ac4c1`） | 一致 |
|---|---|---|---|
| 源文件 | 37 | 37（src 35 + bin 2） | ✅ |
| 源码行 | 9,213 | 9,213（src 9,193 + bin 20） | ✅ |
| `project.mjs` | 2,029 行 | 2,029 | ✅ |
| `cli.mjs` | 1,740 行 | 1,740 | ✅ |
| 测试 | 80 文件 / 320 用例 / 7,246 行 | 80 / **319** / 7,246 | ⚠️ 用例数差 1（`^\s*(test\|it)\(` 口径；`test(` 出现 324 次，含嵌套与 `describe`） |
| 未使用导出 | 4 个 | **5 个**（A 类）+ 30（B 类） | ⚠️ 口径不同：map 可能只数函数，本文含 `const` |
| 分页/截断双写 | 存在 | 确认：4 处分页 + 2 处截断 + 1 处已漂移的 card | ✅ 且已量化 |
| 覆盖率 89/76/80 | 已测 | 未复核（按票据未跑 test） | — |
| TODO 0 | 0 | 0 | ✅ |
