# 05 — 结构健康的诚实性：R1 棘轮复核

Type: research · Status: draft · Researched: 2026-12-14 18:10–18:35 +08
票据：`.scratch/quality-round-2/issues/05-structural-honesty.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `2d06c42`（v0.9.73）
对照基线：`.scratch/quality-assessment/research/01-code-health.md`（R1，@ `63ac4c1`，v0.9.61）
约束：只读仓库（唯一写入是本文件）；运行了 `npm run health`（纯只读脚本）；未运行 `npm test`。

---

## 结论（先给答案）

**一句话：棘轮是真的、CI 会拦住，但它冻结的是代理指标，不是 AGENTS.md 那句话。整改一轮后 fs 调用点 74 → 74、fs 模块 15 → 15，而"只有 3 个模块碰 `.trellis/`"逐字未改，实测是 20 个。所以它是"诚实的上限 + 不诚实的下限"。**

| 问题 | 答案 | 数字 |
|---|---|---|
| (a) 15 个 fs 使用者 | **10 个合理**（存储/基础设施本体），**4 个可移出**；再加 2 个账本可合并 → 6 个能摘掉 `import fs` | 15 → 9，约 2–3 小时 |
| (b) 11 个 store 使用者 | 5 个真需要写状态，3 个只需要存储布局，3 个只读 | 11 → 10，约 1 小时 |
| (c) 44 个"死导出" | **6 个真死**，9 个假死（测试/脚本在用），29 个是导出面泄漏（代码是活的） | 真死 6 |
| (d) AGENTS.md 那句话 | **保留意图，改写事实，并补一条更要紧的规则** | 改 2 句、加 1 句 |

三条最硬的事实，按对"诚实性"的杀伤力排序：

1. **棘轮不改数字，也没打算改。** `test/health-structure.test.mjs` 断言的是 `<= baseline`，基线写着 `coreFsImporters: 15`、`coreStoreImporters: 11`。27 个版本之后，`node:fs` importers = 15、`fs.*` 调用点 = 74、`Date.now()|new Date()` = 19、`spawn(` = 1——**与 R1 在 `63ac4c1` 上测得的 15 / 74 / 19 / 1 完全一致**。棘轮做到了"不再增长"，但没有一行动力让它下降，也没有一条测试在它下降时要求基线跟着下降。
2. **棘轮测的不是那句话。** AGENTS.md 说的是"谁碰 `.trellis/`"，棘轮测的是"谁 `import node:fs`"。这两个集合不同：`tasks.mjs` 用 `readText()` 读 `.trellis/docs/TASKS.md`（`tasks.mjs:83,87,197,199`），`artifacts.mjs` 用 `listDir()` 列 `.trellis/docs/adr`，两者都**不 import fs、也不在棘轮里**，但它们确实在读写状态目录。三路合并（import fs 15 ∪ 构造 `.trellis` 路径 15 ∪ import store 11）后是 **20/34 个 core 模块碰状态目录**。
3. **棘轮的计数不带身份。** `deadExports` 按 `文件#名字` 钉住（换名会被抓），但 `fsImporters` / `storeImporters` 只比较数组长度。今天把 `adr.mjs` 的 fs 移走（14），明天让 `hints.mjs` 顺手 `import fs`（15），**health 依旧全绿，而性质更差**。两条棘轮用了两种严格度，偏偏较宽松的那条守着较重要的性质。

---

## 0. 口径

- 所有数字在 `2d06c42` 工作区上直接测（无并发写入，`git status` 仅 `?? .scratch/quality-round-2/`）。
- `src/` 38 个 `.mjs`，`src/core/` **34** 个（R1 时 31；新增 `hints.mjs` 128 行、`page.mjs` 78 行、`release.mjs` 27 行）。
- "fs 调用点"沿用 R1 的正则 `(^|[^A-Za-z_$])fs\.[a-zA-Z]+`（避免把 `recordRefs.` 数进去）。
- health 的"导出"只认 `^export (async )?(function|const|class) NAME`，得 **250** 个；`export { … }` 块不算（见 §3.3 盲区 4）。
- 代价用 **S**（≤1h）、**M**（0.5–2d）、**L**（>2d）标记；都是**估算**，不是实测工时。

---

## 1. (a) 15 个 `node:fs` 使用者：10 合理，4 可移出（另 2 可合并）

### 1.1 逐条

| # | 模块 | 行 | fs 点 | 碰什么 | 判定 | 迁移代价 |
|---|---|---:|---:|---|---|---|
| 1 | `store.mjs` | 135 | 2 | `.trellis/audit.jsonl` 追加 | **合理**：AGENTS.md 点名的存储本体 | — |
| 2 | `evidence.mjs` | 403 | 5 | `.trellis/evidence/` 分片读写 | **合理**（点名） | — |
| 3 | `lease.mjs` | 187 | 2 | `.trellis/leases.json` | **合理**（点名） | — |
| 4 | `lock.mjs` | 91 | 7 | `.trellis/.lock`（`open wx`/`utimes`/`rm`/`stat`） | **合理**：它就是那把锁 | — |
| 5 | `util.mjs` | 337 | 10 | 全部原语：`exists/ensureDir/readText/writeText/listDir/syncFile/…` | **合理但危险**：原语层设计对，fan-in 18 让它成了唯一的传染源 | 拆分 **L**，不建议 |
| 6 | `records.mjs` | 203 | 3 | `.trellis/records.jsonl` 追加 | **合理**：与 evidence 同类的账本，只是没被点名 | 可合并 **S** |
| 7 | `reports.mjs` | 166 | 7 | `.trellis/reports/` + 读任意 `source` 文件 | **合理**：账本 + 用户输入文件 | 可合并 **S–M** |
| 8 | `compact.mjs` | 153 | 9 | evidence 目录、审计日志、日志轮转 | **合理**：维护作业，本质是文件手术 | — |
| 9 | `backup.mjs` | 46 | 5 | `cp`/`rm` 整个 `.trellis` | **合理**：批量拷贝，store 表达不了 | — |
| 10 | `doctor.mjs` | 68 | 4 | `leases.json`、`.lock`、`W_OK` | **合理**：诊断探针，只读不写 | 对齐 **S** |
| 11 | `adr.mjs` | 86 | 1 | `readdir .trellis/docs/adr` | **可移出** | **S ~15min** |
| 12 | `gates.mjs` | 493 | 1 | `readdir .trellis/docs/adr`（与 adr 重复） | **可移出** | **S ~15min** |
| 13 | `board.mjs` | 118 | 1 | `writeFile .trellis/TASKS.md` | **可移出** | **S ~10min** |
| 14 | `docs.mjs` | 141 | 3 | `mkdir`+`readdir`+`writeFile` `.trellis/docs/` | **可移出** | **S ~30min** |
| 15 | `project.mjs` | 2043 | 14 | 模板/skill 拷贝、worktree `stat`、`finish` 日志+batch 文件 | **混合**：fs 是职责，但一个模块装四类职责 | 拆分 **M–L** |

**10 个合理 = 3 个点名模块 + 6 个同类基础设施（lock / util / compact / backup / records / reports）+ 1 个诊断探针（doctor）。** 这 6 个不是"顺手读文件"，它们的本职工作就是持久化或文件手术；把它们排除在名单外只是 AGENTS.md 的名单写短了。

按票据的严格口径，**"可移出"只有 4 个**——`adr` `gates` `board` `docs`，它们是纯计算模块顺手做了一次 I/O。`records`/`reports` 属于"合理"（账本），但若存储层补齐一个 `appendJsonl`，它们会退化成纯格式化函数；这条记作**合并**而非移出。两种修法加起来能让 **6 个模块删掉 `import fs`**，这是本文 15 → 9 的算法。

### 1.2 可移出的 4 个 + 可合并的 2 个：代价与做法

**批 1——零新原语，4 个纯计算模块，fs 15 → 11（约 1 小时）**

| 模块 | 改动 | 行数 |
|---|---|---|
| `adr.mjs:16` | `fs.readdir` → `util.listDir` + `.filter(e => e.isFile())` | ~4 |
| `gates.mjs:41` | 同上（这段和 `adr.mjs` 是同一段代码抄的） | ~4 |
| `board.mjs:106` | `fs.writeFile` → `util.writeText`（该文件已 import `readText`/`syncFile`/`syncDirectory`） | ~1 |
| `docs.mjs:95,125` | `fs.mkdir` → `ensureDir`；`fs.readdir` → `listDir` | ~6 |

搬完之后这 4 个模块的 `import fs` 整行删掉，**行为不变**——因为 `util` 里的实现就是它们现在写的那几行。

**批 2——需要 1 个新原语，fs 11 → 9（约 1 小时）**

`records.mjs` / `reports.mjs` 的 `fs.open(file,'a')+write` 需要 `util.appendText()`（约 8 行）。搬完 `records`/`reports` 不再 import fs；它们的账本语义与 `evidence.mjs` 完全同构，长远应与 evidence 合并到同一层。

**批 3——不建议在下一轮做**：`compact` / `doctor` / `project` 需要 `stat`/`remove`/`access` 三个新原语，且 `project.mjs` 的 `spawn`（`project.mjs:1,1914`）不是 fs 问题，是 §4.3 说的纯度问题。把它们塞进 `util` 只是把 74 个调用点换个位置。

### 1.3 正确写法在仓库里已经存在

`artifacts.mjs`（不在 15 里）已经这么写了：

```js
// artifacts.mjs:115
async function adrFiles(root) {
  const dir = path.join(root, META_DIR, 'docs/adr');
  const entries = await listDir(dir);                  // ← util 原语，不碰 fs
  return entries.filter(e => e.isFile() && e.name.endsWith('.md')).map(e => path.join(dir, e.name));
}
```

也就是说，**同一个 `adrFiles` 形状在仓库里有四份**：`artifacts.mjs:115`（正确）、`adr.mjs:12`、`gates.mjs:37`、`docs.mjs:123`（各自 `import fs`）。迁移不是设计问题，是抄写问题——批 1 的成本低到这个程度，正是因为这四份代码互不相同又几乎是同一件事。

### 1.4 顺带暴露的两处重复

- **`.trellis/docs/adr` 路径构造有 4 个来源**：`adr.mjs:8`（`path.join(META_DIR,'docs/adr')`）、`docs.mjs:12`（字面量 `'docs/adr'`）、`gates.mjs:38` 与 `artifacts.mjs:116`（各自 `path.join(root, META_DIR, 'docs/adr')`）。没有单一常量。
- **`doctor.mjs` 绕过现存的门面**：`doctor.mjs:36` 手拼 `path.join(root, STATE_DIR, 'leases.json')`，而 `lease.mjs` 已导出 `leasesPath(root)`（`lease.mjs:12`，且它本身就在"死导出"名单里，说明没人从模块外调用过）；`doctor.mjs:47` 硬编码 `'.trellis/.lock'`，因为 `lock.mjs:13` 的 `LOCK_FILE` 是 `const`，没有导出。**门面存在、消费者绕过去、于是门面变成"死导出"**——这是一条自我实现的死代码。

### 1.5 `util.listDir` 有语义陷阱（迁移前必须决定）

`util.listDir` 吞掉**所有**错误：`catch { return [] }`（`util.mjs:85-92`）。而 `adr.mjs:17-19` 只吞 `ENOENT`，其余重新抛出。直接替换的后果是：一次 `EACCES` 会让 `adr new` 编号从 `0001` 重新开始，而不是报错。

所以批 1 有一个**行为决策**，不是纯机械替换：要么给 `listDir` 加 `{ throwOnError: true }`，要么四个调用点各自保留 try/catch。这是我把批 1 记成 **S** 而不是"S，5 分钟"的原因。

### 1.6 棘轮会挡住 R1 建议的那次拆分（算术，未执行）

R1 的 P2 建议把 `project.mjs` 拆成 `bootstrap` / `status` / `report` / `mutations`。按 `analyze()` 的定义：

```
新的 fs importers = 15 − 1(project 消失) + k(新模块里 import fs 的个数)
```

`project.mjs` 的 14 个 fs 点分布在三处分不开的关注点：模板/skill 写入（`61,71,77,96,108,115,126,145,150,152`）、worktree `stat`（`1816`）、`finish` 的日志目录与 `.cmd` 批处理（`1895,1906,1922`）。`init` 与 `finish` 各自独立就需要 fs，所以 **k ≥ 2**，于是新计数 ≥ 16 > 15 → **`npm test` 变红**。

也就是说：这条棘轮把"不许新增 fs 模块"和"不许拆分上帝模块"绑在了一起。拆 `project.mjs` 是 R1 唯一评为 M–L 的真投资，现在被一个 20 行的测试挡住了。§5 给修法。

---

## 2. (b) 11 个 store 使用者：5 写、3 布局、3 只读

| 模块 | 从 store 拿什么 | 用它做什么 | 判定 |
|---|---|---|---|
| `project.mjs` | `loadState`×19、`saveState`×15、`appendAudit`×22 | 任务/门禁/证据全流程 | **真需要写**；但一个模块占 **56 次**调用 |
| `gates.mjs` | `loadState`/`saveState`/`appendAudit` | 批准门禁要落状态+审计 | **真需要写** |
| `docs.mjs` | 同上 | scaffold 产物 + 审计 | **真需要写** |
| `adr.mjs` | 同上 | 建 ADR + 审计 | **真需要写** |
| `milestones.mjs` | 同上 | 改里程碑状态 + 审计 | **真需要写** |
| `evidence.mjs` | `STATE_DIR` | 证据分片放状态目录下 | **需要布局**（点名） |
| `lease.mjs` | `STATE_DIR` | 租约文件放状态目录下 | **需要布局**（点名） |
| `compact.mjs` | `STATE_DIR`、`AUDIT_FILE` | 知道要压哪些文件 | **需要布局**（维护作业） |
| `backup.mjs` | `loadState` | 只为了把 `schemaVersion`/`project.name` 写进 manifest | **只读**，可传参，收益 ≈ 0 |
| `export-a2a.mjs` | `loadState` | 把 state 投影成 A2A 视图 | **只读投影**，可改成纯函数 **S** |
| `doctor.mjs` | `loadState`、`STATE_DIR` | 报 `STATE_OK` / `STATE_BROKEN` | **只读，但读是承重的**：它必须真的去 load 一次，才能报告"state 坏了" |

**结论**：11 个里 5 个必须写状态、3 个只依赖存储布局、3 个只读。三个只读里**只有 `export-a2a` 值得改**（纯函数化后可以直接喂 fixture 测，省掉一个 `mkdtemp`）；`doctor` 的读不能抽（抽掉就测不出坏 state），`backup` 抽了只省一次调用。所以 **(b) 的天花板是 11 → 10**，且没什么可赚。

真正值得说的是分配极不均匀：`project.mjs` 一个模块 **56 次** store 调用（54 行），其余 10 个合计 **51 次**。**store 的问题不是"11 个模块碰它"，是"一个 2043 行的模块替所有人碰它"。**

---

## 3. (c) 44 个死导出：6 真死、9 假死、29 泄漏

### 3.1 分组（全量，无遗漏）

方法：对 `scripts/health-baseline.json` 的 44 条逐条在**全仓**（`test/` `bin/` `scripts/` `templates/` `skills/` `examples/` `schema/` `*.md`）搜 `\bNAME\b`，并把定义行本身剔除。**`scripts/health-baseline.json` 自身要排除**——它列着全部 44 个名字，否则每条都会被自己"引用"一次（第一遍扫描就踩了这个坑）。

**A. 真死（6）——全仓零引用，删掉零风险**

| 符号 | 位置 | 备注 |
|---|---|---|
| `worstSeverity` | `checks.mjs:28` | R1 已列，整改未处理 |
| `STAGES` | `constants.mjs:5` | R1 已列，整改未处理 |
| `TASK_HEADERS` | `tasks.mjs:23` | R1 已列，整改未处理 |
| `isNonEmpty` | `util.mjs:323` | R1 已列；等价写法在 `src/` 里内联了 **14 次** |
| `toPosix` | `util.mjs:335` | R1 已列；`split(path.sep).join('/')` 在 `src/` 里另外出现 **3 次**（`project:1924`、`reports:95,128`） |
| `scopeOf` | `page.mjs:76` | **R1 之后新增**，见 §3.4 |

**B. 假死（9）——测试或脚本在用，导出是必要的**

| 符号 | 消费者 |
|---|---|
| `compactLogs` | `test/edit.test.mjs` |
| `HINTS` | `test/error-hints.test.mjs` |
| `setMilestoneStatus` | `test/milestone.test.mjs` |
| `clearTaskCache` | `test/blocking-checks.test.mjs`、`test/board.test.mjs`、`test/health.test.mjs` |
| `displayWidth` / `padDisplay` / `stripMarkdown` | `test/panel.test.mjs` |
| `changelogVersion` / `releaseProblems` | `test/release-check.test.mjs` + `scripts/release-check.mjs` |

这 9 个**不能删**：删了测试和发布脚本直接 import 失败。它们进 baseline 纯粹是检测口径问题（见 §3.2）。

**C. 导出面泄漏（29）——代码是活的，`export` 是死的**

只在定义它的模块里被引用，外部零消费者：`agentCard` `createA2AServer`（a2a/server）、`EVIDENCE_FILE` `LEGACY_EVIDENCE_FILE` `RETRACTOR_ROLES` `loadEvidence` `shardPath`（evidence）、`normalizeArtifact` `previousGatePending`（gates）、`LEASES_FILE` `LEASE_ARCHIVE` `leasesPath` `loadLeases` `saveLeases`（lease）、`PAGE_LIMIT` `SUMMARY_CHARS` `clampText`（page）、`PROFILES`（profiles）、`RECORDS_FILE`（records）、`REPORTS_DIR` `REPORT_INDEX`（reports）、`tokenize`（search）、`AUDIT_KEEP` `STATE_FILE` `stateDir`（store）、`clipDisplay`（text）、`ensureDir` `normalizeDomain` `stripHtmlComments`（util）。

这 29 个的修法**不是删除，是把 `export` 去掉**——每个改 1 个关键字，1–2 小时全清，零风险。`page.mjs` 的 `PAGE_LIMIT`/`SUMMARY_CHARS`/`clampText` 是 R1 整改新引入的模块自己带出来的，说明"新代码天然会写 `export`"这个习惯没被约束住。

### 3.2 为什么 R1 数 35，现在数 44

| 口径 | 结果 | 差 |
|---|---|---|
| R1 `exports.mjs`：扫描面含 `test/` `bin/` `scripts/` | A 类 5 + B 类 30 = **35** | — |
| 本轮 `health.mjs`：扫描面**只有 `src/`** | 无外部消费者 44 | **+9** |

35（A 5 + B 30）= 本轮的 6（真死）+ 29（泄漏）；多出来的 **9** 正好是上表 B 组（测试/脚本消费者）。（两轮不是逐条同构：`scopeOf` 是本轮新增，另有 3 个 `export { }` 块里的名字落在检测器视野外，见 §3.3。）**"44"不是新发现的腐化，是检测器把测试消费者当成了不存在。** 这个口径选择本身合理（公共面只对 `src/` 承诺），但名字叫 `deadExports` 就错了：其中 9 个是活的契约，29 个是活的代码。

### 3.3 检测器的 5 个盲区（都会影响"诚实性"结论）

1. **只数模块，不认身份**：`fsImporters`/`storeImporters` 用 `<=` 比长度（`test/health-structure.test.mjs:23-30`）。换一个模块不改变长度 → 静默通过。`deadExports` 反而按 `文件#名字` 钉死，严格得多。
2. **文本匹配 = 注释也算活**：任何别的 `src` 文件里出现一次名字（哪怕在 `//` 里），该导出就"活"了。本轮实测**当前 0 个**导出是靠注释吊命的，所以 44 没有被注水；但它意味着**往注释里写一个名字就能悄悄从 baseline 里退休一个条目**，而代码还在。
3. **`export { … }` 块不可见**：`exportedNames()` 只认 `export function|const|class NAME`。仓库里有 3 个文件用 `export { }`（`project.mjs:55,2043`、`mcp/server.mjs:711`），共 7 个名字（`listProfiles` `approveGate` `waiveGate` `main` `tools` `readTools` `writeTools`）**完全不在棘轮视野内**。本轮逐个查过，7 个都在用（无真死），但一个真·死导出用这种写法就能永久逃逸。
4. **基线不修剪**：`known` 只用来过滤"新增"，删掉 `STAGES` 后它的条目会永远留在 JSON 里，`health` 不会报 stale，`deadExports.length` 悄悄下降也不会要求同步。baseline 的注释写着"Lower them when you remove one"——**正是一条无法失败的规则**。
5. **主指标不含传递可达**：只测直接 importer。`core` 里传递可达 fs 的模块是 **24/34（71%）**（R1 是 23/31 = 74%；绝对值涨了 1 个）。把 4 个模块的 fs 挪进 `util` 后直接计数会从 15 掉到 11，而调用点仍是 74、传递可达仍是 24——**指标变好，性质不变**。

### 3.4 整改自己新增了一个死导出

`page.mjs` 是 R1 整改的核心产物（"单一投影点"，消掉 CLI/MCP 双写）。它 78 行，注释很有说服力，但：

```js
/** Scope helpers used by the task card callers. */
export function scopeOf(task) { return parseScope(task.scope); }
```

`scopeOf` 全仓零引用——`taskCard()` 收的是 `effectiveSource`/`children`，根本不碰 scope。注释"used by the task card callers"**在写下的那一天就是假的**；它唯一的作用是让 `page.mjs:1` 的 `import { parseScope }` 看起来有理由（`parseScope` 在别处另有 6 个真实调用点，删 `scopeOf` 只需连带删这一行 import）。

这条单独拿出来说，是因为它正好是本题的论点：**R1 的 5 个死导出一个没清，整改又添了第 6 个，然后把这 6 个一起写进 baseline 冻结。** 棘轮的净效果是"把 5 个历史死导出合法化 + 为第 6 个提供庇护"。

---

## 4. (d) `AGENTS.md`：保留意图，改写事实

### 4.1 现状：同一件事有三种说法，两个是假的

`AGENTS.md:24-26` 原文：

```
- Keep `src/core/` free of filesystem and terminal concerns where possible.
  The store, evidence and lease modules are the only core modules that touch
  `.trellis/`.
```

| 声称 | 实测 | 谁在维护它 |
|---|---|---|
| "where possible" 地少碰 fs | 15/34 直接、24/34 传递 | `health.mjs`（计数 15，不管传递） |
| "只有 store/evidence/lease 碰 `.trellis/`" | **20/34** 至少一路径碰 | **没有任何机器在管** |

第三处是 `test/health-structure.test.mjs:8-11` 的注释，它诚实地写着"这两条被评估证伪了"——**证伪记录藏在测试注释里，被证伪的断言留在 Agent 打开的第一个文件里**。这是最坏的一种不一致：读文档的人得到假前提，读测试的人才知道真相。

### 4.2 建议的替换文本（两改一加）

```md
- Keep `src/core/` free of filesystem concerns where possible. Filesystem
  access is confined to a ratcheted allow-list recorded in
  `scripts/health-baseline.json`; `npm run health` fails when a core module
  outside it imports `node:fs`. The list is a ceiling, not a target: removing
  a module from it is the required direction.
- Domain modules take data, not paths. A rule that needs a file (a gate that
  reads `ROADMAP.md`, a board that rewrites `TASKS.md`) receives the text or
  goes through `store`; it does not open the file itself. `project.mjs` is the
  one known exception: `init` writes templates and `finish` writes a batch file
  and runs it.
```

关键取舍：**不在文档里复述数字，也不在文档里枚举那 15 个名字**。清单的唯一权威是 `health-baseline.json`（它可执行、可失败），文档只负责指路和给方向——这样它不会随整改漂移，也不会出现"文档说 3、baseline 说 15"的第二份矛盾声明。

批 1+2 迁移完成后（fs = 9），第一句可以升级成可枚举的、届时为真的版本：

```md
...confined to `store`, `evidence`, `lease`, `lock`, `compact`, `backup`,
`doctor`, `util` and `project` — and nothing else may import `node:fs`.
```

要点：**删掉那句假的事实断言**（"only 3"），换成一个可执行的来源（JSON + health）与一条行为规则（"拿数据不拿路径"）。后者比前者重要：判断一条 fs 该不该存在，问的不是"它在不在允许清单里"，而是"这个模块拿到的应该是文本还是路径"。搬 `adr`/`gates`/`board`/`docs` 的依据全部是这一条。

### 4.3 为什么不是"保留原样"，也不是"改成允许"

**不能保留原样**：一条今天就是假的规范性陈述，比一条被标注为理想的陈述危害更大。它是 Agent 的默认前提；既然写着"只有 3 个"，新增第 21 个 `.trellis` 触碰者时没有任何心理阻力。而且棘轮的存在让它更糟——**仓库里现在同时有"文档说 3"和"baseline 说 15"两份互相矛盾的机器可读声明**。

**不能改成"core 可以随便用 fs"**：那会把 `finishTask` 里 `spawn(shell, args)`，`shell = '/bin/sh'`（`project.mjs:1896,1914`）连同 74 个调用点一起合法化。而"core 纯"在这个项目里有一处买得到的实际收益：`done` 的阻塞证据来自 core 自己跑 shell，这一处的可测试性与可审计性全靠"core 应该是可预测的"这个前提撑着。

**该保留意图**：方向是可执行的——**10/34** 模块在任何路径上都碰不到 fs（`checks` `constants` `errors` `frontmatter` `git` `hints` `identity` `profiles` `release` `text`），整改新增的 3 个模块（`hints`/`page`/`release`，共 233 行）**一个都没 import fs**。这说明"尽量不碰"在实践中是可持续的，只是没被要求。把它改成"允许"等于主动放弃一个已经在生效的约束。

**该重新定价目标是 "3"**：要到 3 得把 `lock`/`compact`/`backup`/`doctor`/`util`/`project` 也搬走（移出 4 个 + 合并 2 个只把 15 降到 9），R1 估 3–5 人日且收益递减。把目标写成 9（允许清单）+ 只降不升，是**可达的**；写 3 是**不可达的**，不可达的目标等于没有目标。

### 4.4 代价

| 动作 | 代价 | 收益 |
|---|---|---|
| 改 `AGENTS.md:24-26` 为上述两句 | **S，15 分钟** | 文档与现实一致；"拿数据不拿路径"成为可引用的判据 |
| 删 `test/health-structure.test.mjs:8-11` 的"证伪"注释 | **S，2 分钟** | 真相回到文档，不再藏在测试里 |
| 批 1 迁移（4 模块） | **S，~1h** | fs 15 → 11；4 个模块可用 fake 测 |
| 批 2 迁移（2 模块 + `appendText`） | **S，~1h** | fs 11 → 9，正好等于允许清单 |
| 棘轮修身（见 §5） | **S–M，2–4h** | 指标开始测"性质"而不是"形状" |

---

## 5. 棘轮本身：4 个缺陷 + 4 条修法

| # | 缺陷 | 证据 | 修法 | 代价 |
|---|---|---|---|---|
| 1 | 计数不认身份：换模块不改变长度 | `test/health-structure.test.mjs:23-30` 用 `.length <=` | 改成比对**排序后的集合**：允许条目消失，不允许替换 | S |
| 2 | 只测直接 importer，不测调用点/传递 | 74 调用点、24/34 传递均无门禁 | 加一条 `fs call sites <= 74` 的棘轮（`analyze()` 已遍历全文，加 3 行） | S |
| 3 | `deadExports` 混了三种东西（6 真死 / 9 测试契约 / 29 泄漏） | §3.1 | 拆成 `deadExports`(6) 与 `exportLeaks`(29) 两条，测试消费者不计入 | S |
| 4 | 基线不修剪；`export { }` 不可见 | §3.3 盲区 3、4 | `health` 加 stale 检查（baseline 有、实际没有 → 失败）；`exportedNames` 加 `export { … }` 分支 | S–M |

另外**必须**处理 §1.6：把 `project.mjs` 从"模块计数"里排除（单独给它一个 `fs call sites <= 14` 的预算），否则"拆分 `project.mjs`"和"health 全绿"永远不能同时成立。这一条不改，棘轮就在**主动阻止** R1 判定的唯一真投资。

修完之后，棘轮覆盖的性质是：fs 模块集合、fs 调用点数、store 模块集合、死导出、导出泄漏、环、分层。**仍然不覆盖**：时钟 19 处、`child_process` 2 个模块、`process.env` 10 处、`Math.random` 4 处、`finishTask` 的 shell 执行。这些数字与 R1 完全一致，一个都没动。若"纯域"要作为可推理的前提，这几条也该各有一行棘轮——成本同样是 S。

---

## 6. 给父票据的一句话

**这轮整改把"规则不可失败"补成了"数字不可增长"，但没把"数字"和"规则"接上。** 要判"诚实的棘轮"还是"合法化问题"，只需看两件事：

1. **数字有没有下降的机制？** 没有。fs 模块 15 → 15、fs 调用点 74 → 74、真死导出 5 → **6**（整改还添了一个），而"降低基线"是写在 JSON 注释里的人工纪律——正是 `AGENTS.md` 开篇那句"a rule that cannot fail is not a rule"要防的东西。
2. **数字测的是不是那句话？** 不是。AGENTS.md 说 `.trellis` 触碰者 3 个，实测 20 个；棘轮测的 15 个既不是 3 也不是 20。

所以建议：**保留意图、改写事实、把 6 个能摘掉 `import fs` 的模块改掉（4 移出 + 2 合并，2–3 小时，fs 15 → 9），并把棘轮从"数模块"升级成"钉集合 + 钉调用点"。** 做完之后，`AGENTS.md` 里那句可以变成真的："fs 访问只在这 9 个模块里，其它模块想碰就得先过 health"。**在那之前，它是一句被 baseline 备份的假话。**

---

## 附录 A — 复现命令

```bash
cd /Users/micoshowtime/Documents/trellis      # @ 2d06c42

# 棘轮现状（应打印 15/15、11/11、44 个 dead、failures: []）
npm run health -- --json

# (a) 15 个 fs 使用者 + 每模块调用点
node /tmp/reach.mjs          # fs 15/34 直接、24/34 传递、74 调用点
grep -rn "from 'node:fs" src/core/*.mjs | wc -l                    # 15
grep -ohE '(^|[^A-Za-z_$])fs\.[a-zA-Z]+' src/core/*.mjs | wc -l    # 74

# (b) 11 个 store 使用者
grep -l "from './store.mjs'" src/core/*.mjs | wc -l                 # 11
grep -c "loadState\|saveState\|appendAudit" src/core/project.mjs    # 54 行 / 56 次

# (c) 44 个死导出逐条分类（排除 baseline 自身）
node /tmp/deadcheck.mjs      # 6 真死 / 9 假死 / 29 泄漏
grep -rhoE "^export\s+(async\s+)?(function|const|class)\s+[A-Za-z0-9_]+" src | wc -l   # 250

# (d) AGENTS.md 的断言 vs 实测
sed -n '24,26p' AGENTS.md
# 三路合并：import fs ∪ 构造 .trellis 路径 ∪ import store
grep -l "from 'node:fs" src/core/*.mjs | wc -l                      # 15
grep -l "META_DIR\|'\.trellis'\|\.trellis/" src/core/*.mjs | wc -l   # 17（含 constants/hints 两个非真实触碰）

# 未被棘轮覆盖的纯度指标（与 R1 逐位相同）
grep -o "Date\.now()\|new Date()" src/core/*.mjs | wc -l             # 19
grep -rn "node:child_process" src/core/*.mjs | wc -l                # 2
grep -c "process\.env" src/core/*.mjs | grep -v ':0' | wc -l        # 4 个模块 / 10 处
```

`/tmp/reach.mjs`（可达性）与 `/tmp/deadcheck.mjs`（死导出分类）是本次临时脚本，逻辑分别对应 `scripts/health.mjs` 的 `analyze()` 与"全仓引用计数"；核心片段：

```js
// 传递可达：从直接 import fs 的集合出发，沿相对 import 边做闭包
let reach = new Set(direct);
for (let changed = true; changed; ) {
  changed = false;
  for (const [f, d] of edges) {
    if (!reach.has(f) && [...d].some((x) => reach.has(x))) { reach.add(f); changed = true; }
  }
}
```

## 附录 B — 44 条全量分类

| 组 | 数量 | 符号 |
|---|---:|---|
| A 真死（删） | **6** | `checks#worstSeverity` `constants#STAGES` `page#scopeOf` `tasks#TASK_HEADERS` `util#isNonEmpty` `util#toPosix` |
| B 假死（测试/脚本契约，保留） | **9** | `compact#compactLogs` `hints#HINTS` `milestones#setMilestoneStatus` `tasks#clearTaskCache` `text#displayWidth` `text#padDisplay` `text#stripMarkdown` `release#changelogVersion` `release#releaseProblems` |
| C 导出泄漏（去 `export`） | **29** | `a2a/server#agentCard` `#createA2AServer` `evidence#EVIDENCE_FILE` `#LEGACY_EVIDENCE_FILE` `#RETRACTOR_ROLES` `#loadEvidence` `#shardPath` `gates#normalizeArtifact` `#previousGatePending` `lease#LEASES_FILE` `#LEASE_ARCHIVE` `#leasesPath` `#loadLeases` `#saveLeases` `page#PAGE_LIMIT` `#SUMMARY_CHARS` `#clampText` `profiles#PROFILES` `records#RECORDS_FILE` `reports#REPORTS_DIR` `#REPORT_INDEX` `search#tokenize` `store#AUDIT_KEEP` `#STATE_FILE` `#stateDir` `text#clipDisplay` `util#ensureDir` `#normalizeDomain` `#stripHtmlComments` |

## 附录 C — 15 个 fs 模块的调用点分布

```
project:14  util:10  compact:9  lock:7  reports:7  backup:5  evidence:5
doctor:4  docs:3  records:3  lease:2  store:2  adr:1  board:1  gates:1   合计 74
```

三个被点名的模块（store/evidence/lease）合计 **9/74 = 12%**；剩下 88% 的 fs 表面在名单之外，这是"只有 3 个模块碰 `.trellis`"这句话最直接的墓碑。
