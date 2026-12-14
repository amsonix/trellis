# 02 — 性能与一致性的第二轮实测（R2 / R5 / R6）

Type: research
Status: answered
Scope: 只读测量。不改仓库文件，不写 `~/Documents/mote`，不跑会写仓库的脚本；所有项目都造在 `/tmp/qr2/`。

- 仓库：`/Users/micoshowtime/Documents/trellis`
- **测量树 = 提交 `2d06c42`（v0.9.73）**，工作树干净（`git status` 只有未跟踪的 `.scratch/`）
- 采样：2026-12-14 18:10–18:45（Asia/Shanghai）；Node `v26.5.0`
- 第一轮判据：`.scratch/quality-assessment/research/04-performance-scaling.md`（executing 态 `status --json` 1,386,169 B / `next --json` 905,367 B；`cli.mjs` 分支覆盖 36–44%）

---

## 0. 结论先行

整改的原话（`CHANGELOG.md:65-69`，v0.9.69，"Read commands now answer inside a payload budget"）：

> On a 1,400-task board with 200 open records, `status --json` was 1.39 MB and `next` 905 KB; both are now under 100 KB and 60 KB.
> — 同一句还写着 "A test builds that board and asserts the budget, so the numbers cannot creep back unnoticed."

**这句话点名的板子（1,400 任务 + 200 open 记录）就是本轮的 `exec1400`。** 实测：

| 整改声称 | 实测 | 判定 |
|---|---|---|
| `status --json` 从 1.39 MB 降到 **<100 KB** | **122,723 B**（119.8 KiB）在 4.50 MB / 1,400 任务 / 200 open 记录 / G4 passed 的板上 | **未达标**：是 1,386,169 B 的 8.9%，但超 100 KiB 预算 20,323 B（**1.20×**）。达到第一轮 §7 的 ≤150 KB 达标线，未达到自己新立的 <100 KB |
| `next --json` 从 905 KB 降到 **<60 KB** | **35,597 B**（34.8 KiB） | **达标**：905,367 B 的 3.9%，用掉预算的 59% |
| 覆盖率地板之后 `cli.mjs` 分支覆盖 | **47.29%**（第一轮 36–44%） | **改善 +3.3～+11.3 pp**；地板 38% 在脚下 **9.29 pp** |
| CLI / MCP 卡片统一 | task 卡 11 键、record 卡 9 键，**200/200 张逐字段深等** | **成立**（两侧同引 `src/core/page.mjs`，单一实现） |

四条要点：

1. **`status --json` 的预算没守住，原因不是分页没做，而是分页只封"条数"不封"每条正文"。** 122,723 B 里 **82,493 B（67%）是 50 条 attention**（每条内嵌整段记录正文，1,650 B/条），**35,109 B（29%）是内嵌的 10 个 next 任务**（3,455 B/任务，含完整 Acceptance）。固定开销只有约 5 KB。→ §4.2
2. **载荷是"常数"但不是"有界"**：同一块板把 open 记录从 200 加到 500，`status --json` 只变 **+6 B**（122,723 → 122,729）；任务数从 100 加到 1,400（0.32 MB → 4.50 MB），也只变 122,559 → 122,723 B。封顶逻辑是真的，但它封的是 `50 × 平均记录正文 + 10 × 平均 Acceptance`，字节数仍随"每项多长"线性长。→ §4.3
3. **`test/payload-bounds.test.mjs` 的 <100 KB 断言能过，是因为它的 fixture 比票面那块板小一个数量级**：它造的行是 193 B（正文 `accept 1234`，真板 3,213 B → 小 16.6 倍），记录正文约 180 B（真板 1,509 B → 小 8.4 倍）。同一断言在真尺寸下是 122,723 B。测试绿 ≠ 预算成立。→ §4.4
4. **R2 的覆盖改善是真的，但地板贴的不是 `cli.mjs`**：`cli.mjs` 分支 47.29% 对地板 38%，余量 9.29 pp；全表最紧的是 `examples/spec-kit/sync.mjs` 的行覆盖 **63.30% 对默认地板 60%，只有 3.30 pp**，其次是 `bin/trellis.mjs` 的函数 50.00% 对 45%（5.00 pp）。随机红风险在默认地板，不在具名地板。→ §2.3

---

## 1. 方法

### 1.1 三项测量的做法

| 项 | 做法 | 装置 |
|---|---|---|
| (a) 覆盖率 | 在仓库根跑 `node --test --experimental-test-coverage`，取 V8 表的逐文件行/分支/函数百分比；再用 `scripts/coverage-gate.mjs` **导出的** `parseFileRows` / `evaluateFileFloors` / `evaluateCoverage` 复算地板，避免手抄阈值 | 无（只用仓库自己的 gate） |
| (b) 卡片一致性 | 真起一个 MCP stdio 服务（`bin/trellis-mcp.mjs`，NDJSON 帧，`initialize` → `tools/call`），与 CLI `--json` 各取一份；对**每张卡按 id 做 JSON 全等**，并取键集并集 | `/tmp/qr2/mcp-client.mjs`、`compare.mjs` |
| (c) 载荷与耗时 | `trellis init` + 重写 `docs/TASKS.md`（1,400 行、恒定 3,213 B/行）+ 重写 `.trellis/records.jsonl`（200 条 open、1,509 B/条）+ `gate G0..G4 --approve` 进 executing 态；测 stdout 字节与 wall time | `/tmp/qr2/gen.mjs`、`bench.mjs`、`interleave.mjs` |

### 1.2 板子形状（对齐第一轮判据）

| 项 | 第一轮 `clean1400`/`exec1400` | 本轮 `exec1400` |
|---|---|---|
| `docs/TASKS.md` | 4,499,650 B / 3,214 B 每行 | **4,498,323 B / 3,213 B 每行**（差 0.03%） |
| 任务状态分布 | todo 15% / ready 3% / in_progress 4% / done 75% / canceled 3% | todo 202 / ready 46 / in_progress 31 / done 1,053 / canceled 67（共 1,399，模板 T-001 在内） |
| ready（可领取） | 260 | **248** |
| `records.jsonl` | 593,237 B / 315 条（63 条已 resolve） | **333,759 B / 200 条，全 open，1,509 B/条** |
| 门禁 | G4 waived（stage=executing） | **G0–G4 全部 `--approve` 通过**，`stage=executing`，G5–G7 pending |
| attention 总数 | 257 | **205**（200 记录 + 5 个 gate/task 项），截断到 50 |

附加三块对照板（同 1,400 任务，只改一个旋钮）：

- `exec1400toy`：行 193 B、记录约 180 B —— 复刻 `test/payload-bounds.test.mjs` 的 fixture 尺寸
- `exec1400rec500`：500 条 open 记录（其余同主板）—— 测 attention 封顶是否真的封住
- `exec1400spread`：200 条记录挂在任务上（`fromTask` 分散）—— 测 `next` 的每任务记录载荷
- `ex100` / `ex1000`：同形板 100 / 1,000 任务 —— 测斜率

### 1.3 只读证明

```bash
cd /Users/micoshowtime/Documents/trellis && git status --porcelain
# ?? .scratch/quality-round-2/        ← 本轮唯一新增（本文件与并行任务的文件）
git diff --stat                        # 空：src/ test/ scripts/ 一个字节没动
```

未访问 `~/Documents/mote`。所有会写的命令（`init`、`gate --approve`、`gen.mjs`）都只对 `/tmp/qr2/*` 执行。

### 1.4 噪声口径与一处必须说明的偏差

- 字节数**逐字节可复现**：`status --json` 在不同批次里三次都是 **122,723 B**；`next --json` 在 1,400 板上每次都 **35,597 B**（100 任务板 35,595 B）。本报告的载荷结论不受负载影响。
- **耗时受宿主机负载影响很大，且本轮采样窗口正好撞上高负载**：Node 启动地板（`trellis --version` 中位数）第一轮是 **39–48 ms**，本轮实测 **89.8 / 92.0 / 106.0 ms**（三个批次）。因此：
  - 给出两次口径：**轻载批次**（首轮 bench，启动地板未同批测）与**聚焦批次**（同批测地板 92.0 ms）；
  - 跨尺寸比较一律用**同一批次内轮转（interleaved）**的测量，让负载漂移平均到每个尺寸上；
  - 最可靠的时间证据是**与负载无关的读次数**（§4.6 的 `records.jsonl` 1–3 次 vs 第一轮 260 次）。

---

## 2. (a) 逐文件覆盖率与地板余量

### 2.1 套件与总计

```bash
cd /Users/micoshowtime/Documents/trellis
node --test --experimental-test-coverage > /tmp/qr2/cov-plain.txt 2>&1
# tests 369 / pass 369 / fail 0 / duration 57922 ms
# all files: lines 92.00%  branches 78.31%  functions 86.88%
```

同一条命令经 gate 跑（`--test-concurrency=4`）：

```bash
node scripts/coverage-gate.mjs
# coverage-gate: ok (lines 92.38%, branches 78.4%, functions 86.88%;
#                41 modules, lowest branch coverage cli.mjs 47.29%)
```

**注意一个复现性细节**：总计在两种并发度下不同（92.00/78.31 vs 92.38/78.40，差 +0.38/+0.09 pp），`cli.mjs` 分支两次都是 47.29%。总计不是逐位可复现的，判定不受影响（两种都远高于 80/60/70）。

### 2.2 `cli.mjs` 的分支覆盖率：47.29%（第一轮 36–44%）

| 维度 | 第一轮 | 本轮 | 变化 | 地板 | 余量 |
|---|---|---|---|---|---|
| `cli.mjs` 分支 | 36–44% | **47.29%** | **+3.3 ～ +11.3 pp** | 38% | **+9.29 pp** |
| `cli.mjs` 行 | — | 90.55% | — | 85% | +5.55 pp |
| `cli.mjs` 函数 | — | 83.93% | — | 78% | +5.93 pp |

未覆盖行（V8 原样）里，属于"agent 会直接敲的那条路径"的至少有：

- `:580-593` —— 人类 `next` 打印 ready 任务附带记录（`open` / `settled` 两段）。也就是说**默认人类路径里"任务带记录"这一支没有任何测试**，而这正是本轮 R6 改动所在的函数。
- `:1022-1032` —— `task add --from <file|->`（JSON 导入的 CLI 入口，含 stdin 分支）。
- `:1354-1358` —— `verify <task>` 的 CLI 外壳。
- `:1559-1577` —— `a2a serve`（长驻进程，预期不可测）。

### 2.3 地板余量（用 gate 自己的函数复算，单位 pp）

**全表最紧的 10 个余量**（`margin = 实测 − 地板`）：

| 模块 | 维度 | 实测 | 地板 | 余量 |
|---|---|---|---|---|
| **`examples/spec-kit/sync.mjs`（默认地板）** | **行** | **63.30%** | **60%** | **+3.30** |
| `text.mjs` | 函数 | 100.00% | 95% | +5.00 |
| `bin/trellis.mjs`（默认地板） | 函数 | 50.00% | 45% | +5.00 |
| `project.mjs` | 行 | 93.49% | 88% | +5.49 |
| `cli.mjs` | 行 | 90.55% | 85% | +5.55 |
| `cli.mjs` | 函数 | 83.93% | 78% | +5.93 |
| `text.mjs` | 行 | 91.35% | 85% | +6.35 |
| `records.mjs` | 行 | 96.55% | 90% | +6.55 |
| `docs.mjs` | 函数 | 92.31% | 85% | +7.31 |
| `project.mjs` | 函数 | 87.50% | 80% | +7.50 |

具名地板（`FILE_FLOORS`）全部有余量，最紧的三条是 `text.mjs` 函数 +5.00、`project.mjs` 行 +5.49、`cli.mjs` 行 +5.55；`cli.mjs` 分支 +9.29。

**判定：地板既不贴 `cli.mjs`，也不贴任何一个具名模块。** 贴的是 `MODULE_FLOORS` 的默认行地板：一个 examples 里的辅助脚本 `sync.mjs` 只有 3.30 pp 缓冲。一次示例同步脚本的重构就能让它红灯，而 `cli.mjs`（P0 发生地）还能再掉 9 pp。若目标是"防随机红"，该做的是把 `sync.mjs` 纳入豁免或把默认行地板降到 60 以下 / 给它具名地板。

### 2.4 逐文件覆盖率（`node --test --experimental-test-coverage` 原表）

**bin**

| file | line % | branch % | funcs % |
|---|---|---|---|
| trellis.mjs | 84.62 | 100.00 | 50.00 |

**examples / spec-kit**

| file | line % | branch % | funcs % |
|---|---|---|---|
| sync.mjs | 63.30 | 78.95 | 57.14 |

**scripts**

| file | line % | branch % | funcs % |
|---|---|---|---|
| coverage-gate.mjs | 55.32 | 88.89 | 40.00 |
| health.mjs | 71.24 | 90.00 | 86.67 |

**src/a2a** 与 **src 根**

| file | line % | branch % | funcs % |
|---|---|---|---|
| server.mjs (a2a) | 93.39 | 66.67 | 100.00 |
| cli.mjs | 90.55 | 47.29 | 83.93 |
| index.mjs | 100.00 | 100.00 | 100.00 |

**src/core**

| file | line % | branch % | funcs % |
|---|---|---|---|
| adr.mjs | 94.19 | 66.67 | 100.00 |
| artifacts.mjs | 97.65 | 92.19 | 100.00 |
| backup.mjs | 95.65 | 66.67 | 100.00 |
| board.mjs | 95.76 | 76.74 | 90.91 |
| checks.mjs | 78.79 | 93.33 | 87.50 |
| compact.mjs | 86.93 | 83.72 | 84.21 |
| constants.mjs | 100.00 | 100.00 | 100.00 |
| coverage.mjs | 100.00 | 88.24 | 100.00 |
| docs.mjs | 94.33 | 56.25 | 92.31 |
| doctor.mjs | 95.59 | 66.67 | 100.00 |
| errors.mjs | 100.00 | 100.00 | 100.00 |
| evidence.mjs | 98.01 | 92.36 | 100.00 |
| export-a2a.mjs | 100.00 | 100.00 | 100.00 |
| frontmatter.mjs | 96.00 | 70.00 | 100.00 |
| gates.mjs | 96.35 | 87.16 | 100.00 |
| git.mjs | 100.00 | 100.00 | 100.00 |
| hints.mjs | 100.00 | 100.00 | 100.00 |
| identity.mjs | 100.00 | 71.43 | 100.00 |
| lease.mjs | 97.86 | 80.65 | 100.00 |
| lock.mjs | 98.90 | 87.50 | 87.50 |
| milestones.mjs | 94.96 | 78.57 | 100.00 |
| mutations.mjs | 100.00 | 100.00 | 100.00 |
| page.mjs | 97.44 | 94.12 | 90.91 |
| profiles.mjs | 96.36 | 80.00 | 100.00 |
| project.mjs | 93.49 | 79.04 | 87.50 |
| records.mjs | 96.55 | 83.53 | 100.00 |
| release.mjs | 100.00 | 83.33 | 100.00 |
| reports.mjs | 98.19 | 93.85 | 100.00 |
| scope.mjs | 100.00 | 75.00 | 100.00 |
| search.mjs | 100.00 | 92.59 | 90.91 |
| store.mjs | 93.33 | 72.97 | 100.00 |
| tasks.mjs | 99.37 | 87.45 | 100.00 |
| text.mjs | 91.35 | 55.81 | 100.00 |
| util.mjs | 93.18 | 76.32 | 90.00 |

**src/mcp**

| file | line % | branch % | funcs % |
|---|---|---|---|
| server.mjs | 75.21 | 77.78 | 7.84 |

**all files**：lines 92.00 / branches 78.31 / functions 86.88。

> `COVERAGE_EXEMPT` 只豁免 `server.mjs` 与 `coverage-gate.mjs` 两个 basename；因此 `src/mcp/server.mjs` 的 **7.84% 函数覆盖**不进判定。它靠 stdio 测试在子进程里覆盖，V8 看不见——第一轮 §4.3 已把这个盲区记为"MCP 与 CLI 各写一遍"的风险来源；R5 之后两侧共享 `page.mjs`，但 `trellis_status` / `trellis_next` 仍是两份实现（见 §3.4）。

### 2.5 复现命令

```bash
cd /Users/micoshowtime/Documents/trellis
node --test --experimental-test-coverage            # 57.9 s，369 tests，见 §2.1 总计
node scripts/coverage-gate.mjs                      # 判定 + lowest branch coverage

# 余量（用 gate 自己的函数，不手抄阈值）
node -e '
import("./scripts/coverage-gate.mjs").then((g)=>{
  const rows=g.parseFileRows(require("node:fs").readFileSync("/tmp/qr2/cov-plain.txt","utf8"));
  for(const [name,v] of [...rows.entries()].sort()){
    if(g.COVERAGE_EXEMPT.has(name)) continue;
    const f=g.FILE_FLOORS[name]??g.MODULE_FLOORS;
    for(const d of ["lines","branches","functions"])
      console.log((v[d]-f[d]).toFixed(2), name, d, v[d], "vs", f[d]);
  }
});' | sort -n | head -10
```

---

## 3. (b) CLI 与 MCP 的卡片字段是否真的相等

### 3.1 结论：**相等，且是"单一实现"意义上的相等**

`src/cli.mjs:17` 与 `src/mcp/server.mjs:28` 都从 `src/core/page.mjs` 导入 `taskCard` / `fullTask` / `recordCard` / `paginate`，且两侧传进 `taskCard` 的 options 完全一样（`effectiveSource: sourceMap(tasks).get(id)`、`children: childrenOf(tasks, id)`）。逐字对照：

```js
// src/cli.mjs:1112-1119              // src/mcp/server.mjs:145-152
const options_ = {                    const options = {
  effectiveSource: sources.get(t.id),   effectiveSource: sources.get(t.id),
  children: childrenOf(tasks, t.id)     children: childrenOf(tasks, t.id)
};                                    };
return options.full                    return args.full
  ? fullTask(task, options_)             ? fullTask(task, options)
  : taskCard(task, options_);            : taskCard(task, options);
```

### 3.2 实测（1,400 任务板，200 张卡各取一页）

```bash
node /tmp/qr2/compare.mjs /tmp/qr2/exec1400 board1400
```

```text
board=board1400
task cards: cli=200 mcp=200 keysEqual=true notDeepEqual=[]
  cliKeys=children,effectiveSource,id,milestone,openChildren,parent,priority,role,source,status,title
  mcpKeys=children,effectiveSource,id,milestone,openChildren,parent,priority,role,source,status,title
record cards: cli=200 mcp=200 keysEqual=true notDeepEqual=[]
  cliKeys=createdAt,fromTask,id,kind,resolution,severity,status,text,textTruncated
  mcpKeys=createdAt,fromTask,id,kind,resolution,severity,status,text,textTruncated
```

- **task 卡 11 个键，两侧键集相同；200 张卡按 id 逐张 `JSON.stringify` 全等（`notDeepEqual=[]`）。**
- **record 卡 9 个键，两侧相同；200 张全等。**
- `--full` 变体同样一致：`task list --json --full` 与 `full:true` 各 22 键、逐卡全等（`cardsEqual:true`）；`record list --json --full` 与 `full:true` 各 **13** 键、逐条全等。
- 空项目 / 单任务项目（`probe`）结果相同，说明不是"只有大板才对齐"。

### 3.3 仍不一致的是**信封**，不是卡片

| 面 | CLI | MCP |
|---|---|---|
| `task list` 信封键 | `items`, `projected`, `tasks`, `total`, `truncated` | `tasks`, `total`, `truncated` |
| `record list` 信封 | `{ok, command, data, meta:{total,truncated}}` | `{items, total, truncated}` |
| `total` 语义 | 过滤后计数（`--status done` → `total:1053`，`--limit` 不影响） | 全板计数（无过滤参数 → 1399） |

- CLI 多一个 `projected`（"这是卡片不是全文"的显式位），MCP 没有；调用方只能靠"我知道默认是卡"来判断。
- `record list` 的 `total/truncated` 在 CLI 里在 `meta` 下、在 MCP 里在顶层。两者的**值**相等（`{total:200,truncated:false}`），**位置**不等。
- 能力面不对称：CLI `task list` 有 `--status/--role/--ready/--children-of/--full/--limit`，MCP `trellis_task_list` 只有 `full/limit`。卡片一样，**能问的问题不一样**。

### 3.4 未纳入本票但同源的对称性问题

`trellis_status` / `trellis_next` 不走 `page.mjs`：`projectStatus` 与 `nextAction` 各被 CLI 与 MCP 直接调用一次，上层的三处封顶（`ATTENTION_CAP=50`、`NEXT_TASK_CAP=10`、`taskGates` 只留计数）都在 core 里，所以两侧载荷现在一致；但 MCP 侧没有 `status --json` 与 `plan coverage` 的"分页/摘要"入口差异可测。本轮只按票面测卡片。

### 3.5 复现命令

```bash
# 需要真 MCP 服务：/tmp/qr2/mcp-client.mjs 是 40 行 NDJSON 客户端（源码见附录 A）
node /tmp/qr2/compare.mjs /tmp/qr2/exec1400 board1400   # 200 卡 ×2 类，全等
node /tmp/qr2/compare.mjs /tmp/qr2/probe    probeboard   # 单卡项目，同上
# 单侧手验：
node bin/trellis.mjs task list --json --dir /tmp/qr2/exec1400 | head -30
node /tmp/qr2/mcp-client.mjs /tmp/qr2/exec1400 trellis_task_list '{"limit":2}'
```

---

## 4. (c) 执行态载荷与耗时

### 4.1 字节：`next` 达标，`status` 超预算

主板：1,400 任务 / 4,498,323 B / 200 open 记录 / G4 passed / stage=executing / 248 ready / attentionTotal 205。

| 命令 | 第一轮（`e51aee3`，exec） | 本轮（`2d06c42`，exec） | 变化 | 声称预算 | 判定 |
|---|---|---|---|---|---|
| `status --json` | **1,386,169 B**（1.39 MB） | **122,723 B**（119.8 KiB） | **−91.1%**（÷11.3） | <100 KiB（102,400 B） | **超 20,323 B（+19.8%）** |
| `next --json` | **905,367 B**（0.91 MB） | **35,597 B**（34.8 KiB） | **−96.1%**（÷25.4） | <60 KiB | **达标**，用掉 59% |
| `status`（人类） | 39,753 B | 19,445 B | −51% | — | — |
| `next`（人类） | 21,991 B | 407 B | −98% | — | 只打一行标题 |

补充：若把"100 KB"读作十进制 100,000 B，则超 22,723 B（+22.7%）；无论哪种读法都超。第一轮 §7 给 `status --json`（exec）的达标线是 **≤150 KB**，本轮 122,723 B **满足那一条**——不满足的是整改自己新立的 <100 KB。

字节确定性地复现：`status --json` 在三个不同批次里都是 122,723 B；`next --json` 在 1,400 板上每次都 35,597 B（100 任务板 35,595 B，1,000 任务板 35,597 B）。

### 4.2 逐段归因（为什么 122,723 而不是 15,000）

对 `status --json` 的 `data` 分段序列化（`JSON.stringify(..., null, 2)`）：

| 段 | 字节 | 占比 | 内容 |
|---|---|---|---|
| `attention` | **82,493** | 67.2% | 50 条（`ATTENTION_CAP`），1,650 B/条；每条 `message` 内嵌整段记录正文（1,509 B） |
| `next` | **35,109** | 28.6% | 内嵌 10 个 ready 任务（`NEXT_TASK_CAP`），3,455 B/任务，含完整 Acceptance |
| `gates` | 1,263 | 1.0% | 8 个门 |
| `health` | 444 | 0.4% | board/records 统计 |
| `checks` | 124 | 0.1% | `summary` + `blocking`（干净板，0 条） |
| 其余（project/stage/tasks/taskGates/leases…） | 1,838 | 1.5% | — |
| **`data` 小计** | **121,271** | 98.8% | — |
| 信封（`{ok, command, data}` + 缩进） | 1,452 | 1.2% | — |
| **合计 = stdout 字节** | **122,723** | 100% | — |

也就是说：**预算方程是 `50 × 记录正文 + 10 × Acceptance + ~5 KB`。** 在当前正文尺寸下光 attention 一项就吃掉 82.5 KB，已经超过 100 KiB 的 80%。

### 4.3 "封顶"是真封顶，但封的是条数（三个负对照）

| 变体 | 板子 | 变化 | `status --json` | `next --json` |
|---|---|---|---|---|
| `exec1400` 主板 | 4.50 MB，200 open 记录 | 基线 | **122,723 B** | **35,597 B** |
| `exec1400rec500` | 同板，**500** open 记录 | 记录 ×2.5 | **122,729 B（+6 B）** | — |
| `ex1000` | 3.21 MB，1,000 任务 | 任务 ×0.71 | **122,718 B（−5 B）** | **35,597 B（0）** |
| `ex100` | 0.32 MB，100 任务 | 任务 ×0.07 | **122,559 B（−164 B）** | **35,595 B（−2 B）** |

结论：**载荷与板子大小、记录条数都脱钩了（这是 R6 的真本事）**，剩下唯一的自变量是"每条正文多长"。同一族证据是 `exec1400spread`（记录挂到任务上）：`next --json` 从 35,597 → **43,912 B**（+23%，每个展示任务多带 ≤3 条记录正文），`status --json` 122,723 → 131,168 B。

### 4.4 为什么 `test/payload-bounds.test.mjs` 全绿而预算其实不成立

该测试（本轮 6.5 s 跑通：`✔ status and next stay inside a payload budget on a large board`）造的板子：

```js
rows.push(`| T-${i} | M0 | Task ${i} | executor | bench/t${i} | - | accept ${i} | verify ${i} | todo | ...`);
// → 193 B/行（正文 "accept 1234"），记录 text = `open gap ${i} on T-001`（~25 B，实测约 180 B/条含字段）
```

同一条断言在两块板上：

| 板 | 行宽 | 记录正文 | `status --json` | `< 100 KiB`? |
|---|---|---|---|---|
| 测试 fixture（`exec1400toy`） | 193 B | ~180 B | **17,834 B** | 过（还有 5.7× 余量） |
| 第一轮真板形状（`exec1400`） | 3,213 B | 1,509 B | **122,723 B** | **不过** |
| 同一 fixture 的 `next --json` | 193 B | — | 5,374 B | 过（真板 35,597 B，也过） |

`17,834 × 6.9 = 122,723`。**测试与它引用的事故数字（1.39 MB）之间差了 16.6 倍的行宽和 8.4 倍的记录正文**，所以它测的是"封顶代码存在"，不是"预算成立"。这与 `AGENTS.md` 的"a rule that cannot fail is not a rule"是同一类问题：这条断言能红，但只在正文尺寸是玩具尺寸时才可能红到；正文一变长，它先红的是真板而不是它自己。

**要把 <100 KiB 变成真规则，最省的做法**（数字来自上面的归因）：

1. `buildAttention` 里把记录正文按 `clampText(record.text, 160)` 截断（`src/core/page.mjs:16` 已有这个函数，`recordCard` 在用）→ attention 从 82.5 KB 降到 **~15.0 KB**（50 × (160 + 141)）；
2. `next.tasks` 改成卡片投影（`taskCard` + `acceptanceSummary`）→ 35.1 KB 降到 ~4 KB；
3. 合计 `status --json` ≈ **25 KB**，`next --json` ≈ 4 KB，测试的 100 KiB / 60 KiB 预算就有 4–15 倍余量，也才对得上"1.39 MB 事故"的量级。

### 4.5 耗时

**字节是确定的，耗时不是。** 本轮采样窗口宿主机负载高（启动地板 89.8–106.0 ms，第一轮 39–48 ms），所以给两次口径：

| 口径 | 启动地板（同批） | `status --json` | `next --json` | 说明 |
|---|---|---|---|---|
| 第一轮 `e51aee3`（exec） | 39–48 ms | 454.6 ms | 409.2 ms | 判据基线 |
| 本轮首轮 bench（负载较低，地板未同批测） | ~45–50 ms（推定） | **192.1 ms**（min 180.3） | **255.3 ms**（min 244.3） | 1 预热 + 5 取中位 |
| 本轮聚焦批次（地板 92.0 ms） | 92.0 ms | 509.5 ms（min 369.9） | 496.7 ms（min 299.6） | 4 次中位，干扰大 |
| 本轮轮转批次（地板 106.0 ms，100/1000/1400 交替） | 106.0 ms | 100→263 / 1000→694 / 1400→1,173 ms | 100→575 / 1000→983 / 1400→1,779 ms | 只用于看形状 |

读法：

- **轻载下约快 2 倍**：`status --json` 192 ms vs 454.6 ms，`next --json` 255 ms vs 409.2 ms；把启动地板扣掉后，4.50 MB 板的净成本约 **147 ms（33 ms/MB）**，第一轮执行态斜率是 **78–86 ms/MB**。→ 与"每 ready 任务重读一遍 `records.jsonl`"被修掉是一致的。
- **轮转批次显示没有超线性**：板子 0.32 MB → 4.50 MB（14×），`status --json` 净时间 157 → 1,067 ms（6.8×），`next --json` 469 → 1,673 ms（3.6×）。高负载下小板的固定成本被放大，比率不可当真，但**没有出现 ready² 那种爆发**。
- 最可靠的一条（与负载无关）：**`records.jsonl` 的读次数从 260 次变成 1–3 次。**

```bash
# 读次数归因（--import 钩子，源码见附录 A）
node --import /tmp/qr2/fs-count.mjs bin/trellis.mjs status --json --dir /tmp/qr2/exec1400
#   FS_TOTAL 46   read:records.jsonl 3   read:state.json 2
node --import /tmp/qr2/fs-count.mjs bin/trellis.mjs next --json --dir /tmp/qr2/exec1400
#   FS_TOTAL 89   read:records.jsonl 1   read:state.json 2
# 第一轮同板 next（exec）：READFILE_TOTAL 275，其中 records.jsonl 260 次 = 154 MB 读放大
```

- 顺带证实：`status` 与 `next` 都**没有** `git` 子进程（用记账 shim 测，两次都是 0 次调用）。第一轮 `report` 的 1,038 次 `git rev-parse` 不在本票范围，本轮未复测。

### 4.6 复现命令

```bash
BIN=/Users/micoshowtime/Documents/trellis/bin/trellis.mjs
# 1) 造板（行宽 3,213 B、200 条 open 记录、1,509 B/条）
node "$BIN" init /tmp/qr2/exec1400 --name exec1400
node /tmp/qr2/gen.mjs /tmp/qr2/exec1400 --tasks 1400 --row-bytes 3214 \
     --open-ratio 0.2 --records 200 --record-bytes 1500
# 2) 进执行态（G4 通过，不是 waive）
for g in "G0 human:alice" "G1 architect:ann" "G2 architect:ann" "G3 human:alice" "G4 coordinator:kim"; do
  set -- $g; node "$BIN" gate "$1" --approve --by "$2" --dir /tmp/qr2/exec1400 >/dev/null
done
node "$BIN" status --json --dir /tmp/qr2/exec1400 | head -4   # stage: executing

# 3) 字节
node "$BIN" status --json --dir /tmp/qr2/exec1400 | wc -c     # 122723
node "$BIN" next   --json --dir /tmp/qr2/exec1400 | wc -c     #  35597
node "$BIN" status       --dir /tmp/qr2/exec1400 | wc -c      #  19445
node "$BIN" next         --dir /tmp/qr2/exec1400 | wc -c      #    407

# 4) 逐段归因
node -e '
const {execFileSync}=require("node:child_process");
const d=JSON.parse(execFileSync(process.execPath,["/Users/micoshowtime/Documents/trellis/bin/trellis.mjs","status","--json","--dir","/tmp/qr2/exec1400"],{maxBuffer:1<<26}));
const b=(o)=>Buffer.byteLength(JSON.stringify(o,null,2));
console.log({envelope:b(d),attention:b(d.data.attention),nAttention:d.data.attention.length,
             next:b(d.data.next),nNext:d.data.next.tasks.length,gates:b(d.data.gates),checks:b(d.data.checks)});'

# 5) 耗时（1 预热 + 5 测量取中位；同批测启动地板）
node /tmp/qr2/bench.mjs '[{"name":"status --json","dir":"/tmp/qr2/exec1400","args":["status","--json"]},
                          {"name":"next --json","dir":"/tmp/qr2/exec1400","args":["next","--json"]},
                          {"name":"floor","dir":"/tmp/qr2/exec1400","args":["--version"]}]'
```

---

## 5. 与第一轮判据的对照

| 第一轮结论 | 第二轮状态 | 证据 |
|---|---|---|
| `status --json`（exec）1,386,169 B | → **122,723 B**（−91.1%），仍超自定 100 KiB 20% | §4.1 |
| `next --json`（exec）905,367 B | → **35,597 B**（−96.1%），达标 | §4.1 |
| `next` 每 ready 任务重读 `records.jsonl`（260 次 / 154 MB） | **已修**：1 次（`records` 提到循环外） | §4.5 |
| `status --json` exec 斜率 86 ms/MB | → 轻载约 **33 ms/MB**；高负载批次不可比 | §4.5 |
| "分页逻辑在 CLI 与 MCP 各写一遍" | **已修**：两侧同引 `src/core/page.mjs`，卡片逐字段全等 | §3 |
| `cli.mjs` 分支覆盖 36–44% | → **47.29%**，地板 38%（+9.29 pp） | §2.2 |
| 没有性能/载荷预算测试 | 有 `test/payload-bounds.test.mjs`，**但 fixture 行宽小 16.6 倍、记录正文小 8.4 倍，预算断言在真尺寸下不成立** | §4.4 |
| `report` 每 done 任务一个 git 子进程 | 不在本票；本轮未复测（`status`/`next` 的 git 调用数为 0） | §4.5 |

---

## 6. 边界与推翻条件

- **`status --json` 的 122,723 B 依赖"记录正文 1,509 B"这个尺寸。** 正文更长 → 更大（线性于 50 × 正文）；正文更短 → 更小。用 `record list` 已有的 160 字截断口径，同一块板会落到 ~25 KB（§4.4）。**所以"超预算"不是修不好，是修的地方不对。**
- **"1.20×"是本轮板子的数。** 若第一轮的记录正文（1.7 KB/条）配上本轮的封顶，attention 会是 50 × 1,841 ≈ 92 KB，`status --json` ≈ 132 KB → 仍是 1.3× 超预算。反之若板子记录正文只有 600 B，则 ≈ 37 KB，<100 KiB 成立。**结论方向不受影响，具体倍数随正文尺寸移动。**
- **耗时全部在共享机器上测，且窗口撞上高负载**（启动地板 90–106 ms vs 第一轮 40 ms）。单点耗时可差 2–6 倍；本报告的时间结论只保留"与自身启动地板同批比较"的形状判断与"读次数"这类确定性证据。
- **未测**：`report`（第一轮 4.4 s 的那条曲线）、`plan coverage` 载荷、`a2a serve`、MCP stdio 吞吐、`guard commit`。均不在本票。
- **假阳性的可能**：`ex100`/`ex1000` 与主板的记录条数相同（200 条），因此"任务数增加而 attention 不变"是设计使然，不构成"记录增长不影响载荷"的证明——那一半由 `exec1400rec500`（+300 条记录，+6 B）单独证明。

---

## 附录 A：装置源码（全部在 `/tmp/qr2/`，未进仓库）

### A.1 `gen.mjs`（造板，节选核心）

```js
// node gen.mjs <dir> --tasks 1400 --row-bytes 3214 --open-ratio 0.2 \
//      --records 200 --record-bytes 1500 [--toy] [--record-task none|spread]
const TASKS = +arg('tasks', 1400), ROW = +arg('row-bytes', 3214);
const OPEN = +arg('open-ratio', 0.2), RECORDS = +arg('records', 200);

function row(i) {
  const m = i <= Math.ceil(TASKS * 0.4) ? 'M0' : 'M1';
  const exit = m === 'M0' ? 1 + (i % 3) : 1 + (i % 2);          // 合法 Source，G4 才过得了
  const head = `| T-${pad(i)} | ${m} | Deliver module ${i} | executor | ` +
               `src/module-${pad(i)}, test/module-${pad(i)} | - | `;   // 唯一 scope
  const tail = ` | node --test test/module-${pad(i)}.test.mjs | ${statusFor(i)} | ` +
               `${['high','medium','low'][i%3]} | 2026-01-01 | - | ROADMAP#${m}/exit-${exit} |`;
  const target = ROW - Buffer.byteLength(head) - Buffer.byteLength(tail);
  return head + pad(`Acceptance for T-${pad(i)}:`, target, i) + tail;  // 行宽恒定
}
// 状态分布：todo 15% / ready 3% / in_progress 4% / done 75% / canceled 3%（确定性哈希，不用随机数）
// TASKS.md = init 模板的表头 + rows；records.jsonl = RECORDS 条 {type:'add',status 缺省 open}
```

### A.2 `bench.mjs` / `interleave.mjs`

```js
// bench: 1 预热 + 5 测量，报中位；wall time 用父进程 hrtime，含 Node 启动
for (let i = 0; i < 6; i++) {
  const t0 = process.hrtime.bigint();
  const out = spawnSync(process.execPath, [CLI, ...args, '--dir', dir], { maxBuffer: 256 << 20 });
  if (i > 0) times.push(Number(process.hrtime.bigint() - t0) / 1e6), bytes = out.stdout.length;
}
// interleave: 同一批次里按 100 → 1000 → 1400 轮转，把负载漂移平均到每个尺寸；
// 每轮末尾跑一次 `--version` 记录启动地板，用于扣减。
```

### A.3 `mcp-client.mjs`（NDJSON 帧，40 行）

```js
const child = spawn(process.execPath, [BIN], { stdio: ['pipe','pipe','pipe'],
  env: { ...process.env, TRELLIS_MCP_WRITE: '1' } });
createInterface({ input: child.stdout }).on('line', (line) => { /* match by id */ });
await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {...} });
const reply = await request('tools/call', { name: tool, arguments: { dir, ...extra } });
writeSync(1, JSON.stringify({ result: reply.result.structuredContent ?? reply.result }) + '\n');
process.exit(0);   // 必须 writeSync：console.log + process.exit 会把大 payload 截断
```

### A.4 `fs-count.mjs`（读放大归因）

```js
import fsp from 'node:fs/promises';
const counts = new Map();
const orig = fsp.readFile;
fsp.readFile = async function (file, ...rest) {
  counts.set(String(file), (counts.get(String(file)) ?? 0) + 1);
  return orig.call(this, file, ...rest);
};
process.on('exit', () => { /* 打印 FS_TOTAL + 按路径降序 */ });
```

---

## 附录 B：本轮没改仓库

- 未修改 `src/`、`test/`、`scripts/`、`docs/`、`skills/`、`schema/`、`templates/`、`README*`、`SPEC*`、`CHANGELOG.md`、`package.json`：`git diff --stat` 为空。
- 未写 `~/Documents/mote`（全程未访问该路径）。
- 所有项目、脚本、日志都在 `/tmp/qr2/`（含 4 块 1,400 任务板、2 块小板、1 个 probe 项目）。
- 本文件是本轮由我新增的唯一仓库内文件：`.scratch/quality-round-2/research/02-performance-and-parity.md`。
