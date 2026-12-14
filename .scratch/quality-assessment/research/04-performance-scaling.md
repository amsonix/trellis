# 04 — 性能与规模的实测

Type: research
Status: answered
Scope: 只读测量。不改仓库文件，不写 `~/Documents/mote`，不跑 `npm test`。

- 仓库：`/Users/micoshowtime/Documents/trellis`
- 采样日期：2026-12-14，首轮 10:20–10:35，复验 10:45–10:47（Asia/Shanghai）
- **测量树 = 提交 `e51aee3`**（v0.9.62 的代码内容，与 `eb0d6d8`/v0.9.62 只差版本号与 CHANGELOG；`task list` 修复已在其中）。用 `git archive` 冻结到 `/tmp/trellis-perf.ZkYsH0/pin`，避免仓库在测量期间被改动。
- **复验树 = 提交 `5ef21d1`**（v0.9.63 的代码内容：`5ef21d1..432e492` 只改 `package.json` 与 `PROTOCOL_VERSION`）。复验结果：所有 stdout 字节数**逐字节相同**，耗时在噪声内（见 §2.3）。
- Node `v26.5.0`；测量期间仓库被并发编辑过（`63ac4c1` → `e51aee3` → `eb0d6d8` → `5ef21d1` → `432e492`），故一律在冻结树上测，文中每个数都注明树。

---

## 0. 结论先行

1. **七个命令的耗时全部是 O(板子字节)，不是 O(任务数)，斜率干净：19–21 ms/MB（`status`/`status --json`/`next`/`next --json`）、17 ms/MB（`search`）、8–9 ms/MB（`task show`/`plan coverage`/`task list --json`）、0（`record list` 不读板子）。** 没有一条是超线性的。4.50 MB 板子上，纯命令成本 75–120 ms，外加 ~40 ms Node 启动。→ §3.1
2. **真正破防的是"执行态"的 `next`/`status`：斜率从 20 ms/MB 变成 78–86 ms/MB（约 4 倍），1,400 任务时 0.41–0.45 s。** 原因是每个 ready 任务都要重读一遍 `records.jsonl`：一次 `next` 读 **260 次 × 593 KB = 154 MB**。→ §3.1、§5.6
3. **整张表上最陡的曲线不在票面的七个命令里，是 `report`：每完成一个任务一个 `git rev-parse` 子进程（3.85 ms/次），1,038 个 done = 4.0 s。** 实测 4.21–4.55 s，微基准预测 4.00 s。→ §3.3
4. **载荷（stdout 字节）分两族。受保护族：`task list`（200 卡 + `truncated` + `(200 of N)` 提示）、`record list`（200 条 + 160 字截断 + `textTruncated`）、`search`（默认 10 命中）。不受保护族：`next`、`status --json`、`plan coverage`；它们的体量随数据线性甚至更快地长。** → §4
5. **最坏的单个载荷：`status --json` 在执行态 1,386,169 B（1.39 MB）**，其中 850 KB 是内嵌的 `next.tasks`（260 个 ready 任务 × 3,271 B 正文），451 KB 是 257 条 attention（每条内嵌整段记录正文，1.7 KB）。**`next --json` 单发 905,367 B。** 一个 agent 在真规模项目开局跑这两条，等于把 1.4 MB 灌进上下文。→ §3.2、§4.2
6. **载荷唯一超线性的曲线：`status --json` 在 scope 重叠的板子上按 findings 数涨，findings ∝ active²。** active 65→199→286 时 findings 160→1,628→3,418，JSON 541 KB→1.20 MB→2.01 MB；耗时只涨 83→168 ms（便宜的是判断，贵的是把 findings 全序列化）。→ §3.2
7. **测量途中撞到 4 个默认路径缺陷**（全部不在本票范围，但直接决定"默认路径有没有被测试覆盖"）：v0.9.61 的 `task list` 人类输出崩溃（已在 `e51aee3` 修）、`doc show` 被死分支劫持（已在 `5ef21d1` 修）、`doc derive` 曾是隐藏写路径（已在 `5ef21d1` 修）、`search <query>` 不给 `--dir` 时静默查错根（已在 `5ef21d1` 修，help 也从 `[dir]` 改成 `[--dir <dir>]`）。四个都是"默认路径 + 全绿 CI"。→ §5
8. **评分 3/5。** 时间维度是及格的（线性、常数小、解析缓存已落地）；扣分全在载荷与两处"每项一个子进程/一次重读"的放大器上，修起来都不贵（合计约 100 行 + 1 个性能预算测试）。→ §7

---

## 1. 方法：合成板与测量装置

### 1.1 板子怎么造的（对齐票据前提）

票据前提是"1,400+ 任务、4.4 MB 板子、315 条记录"（mote 真实值：1,411 行 / 4.41 MB / 314 条 / 平均 3,126 B/行）。合成板按同一形状生成，**行宽与记录体量对齐，只改行数**：

| 合成板 | 任务数 | TASKS.md | B/行 | records.jsonl | 备注 |
|---|---|---|---|---|---|
| `clean100` | 100 | 322,601 B | 3,226 | 593,623 B / 315 条 | 唯一 scope、合法 Source、0 孤儿 |
| `clean1000` | 1,000 | 3,216,993 B | 3,217 | 593,053 B / 315 条 | 同上 |
| `clean1400` | 1,400 | 4,499,650 B | 3,214 | 593,237 B / 315 条 | 同上（= 票据规模） |
| `shared300/1000/1400` | 300/1,000/1,400 | 0.97 / 3.23 / 4.51 MB | 3,214–3,226 | 593 KB / 315 条 | 共享 23 个写域，用来逼出 `TASK_SCOPE_OVERLAP` 洪峰 |
| `exec100/1000/1400` | 同 clean | 同上 | 同上 | 同上 | `clean*` 的副本 + `gate G4 --waive`，进入 executing 态 |

- 生成器：`trellis init` 出模板，再整体重写 `docs/TASKS.md`（13 列，和模板同表头）与 `.trellis/records.jsonl`；每行把 Acceptance 用固定句式填充到目标宽度，行宽恒定 → 板子字节与任务数严格成正比。
- 状态分布：todo 15% / ready 3% / in_progress 4% / done 75% / canceled 3%（约 22% 未关闭）。**这是对真实板子的高估**（mote 只有 ~1% 未关闭），对 `next` 载荷是有利上限，见 §8 推翻条件。
- 记录：315 条 add（其中 63 条 resolve），正文 ~1.5 KB/条 → 593 KB，与 mote 的 524 KB/314 条同量级。
- 门禁：主曲线全部在 `trellis init` 的原始状态（G0–G7 全 pending，stage=intake）下测；另设"执行态"一组（G4 waived、stage=executing），因为 `next` 在这两个状态走完全不同的分支（契约 `src/core/project.mjs:429` 起）。

### 1.2 只读证明

测量前后对 `.trellis/` 全目录做 sha256 快照：

```bash
cd /tmp/trellis-perf.ZkYsH0/clean1400 && find .trellis -type f | sort | xargs shasum > before.txt
# 跑完全部读命令（status/next/task list/task show/search/plan coverage/record list/report/check/brief/doc…）
find .trellis -type f | sort | xargs shasum > after.txt
diff before.txt after.txt    # 空 = 14 个文件一个字节都没动
```

未通过验证的只有明确会写的命令，全部在 `/tmp` 的副本上执行：`gate G4 --waive`（造执行态）、`doc derive`（证实隐藏写路径）。仓库本身：只 `git archive` 读、只 `git log/status/diff` 读。

### 1.3 噪声与口径

- 每例 **1 次预热 + 5 次测量取中位数**；另有 2–3 次隔离复测校对（差异 ≤15%）。
- 机器在测量期间被其他 agent 并发使用（仓库同时在改），因此**绝对耗时按 ±20% 读**；曲线形状与斜率按同一批数据比较，不受影响。
- wall time 由父进程 `spawnSync` 的 `hrtime` 取，含子进程 Node 启动：**启动地板 39–48 ms**（`trellis --version` 中位 39.2–47.9 ms）。§3 的斜率用"中位 − 40 ms"拟合，绝对值仍给原始中位。
- stdout 字节数 = 真实写入 pipe 的字节（`--json` 是 `JSON.stringify(envelope, null, 2)`，2 空格缩进；minified 会小 ~30%，实测 1.39 MB 的 `status --json` minified 为 1.30 MB）。

---

## 2. 三档实测：耗时与 stdout 字节

### 2.1 票面命令（测量树 `e51aee3`；G0–G7 全 pending）

| 命令 | 100 任务 | 1,000 任务 | 1,400 任务 | stdout 100 / 1,000 / 1,400 |
|---|---|---|---|---|
| `status` | 66.9 ms | 144.3 ms | 157.3 ms | 21,131 / 21,129 / 21,268 B |
| `status --json` | 64.4 ms | 145.0 ms | 161.8 ms | 471,056 / 470,320 / 470,812 B |
| `next` | 58.2 ms | 137.1 ms | 148.7 ms | 253 / 250 / 250 B |
| `next --json` | 57.5 ms | 126.7 ms | 157.0 ms | 933 / 929 / 929 B |
| `task list` | 46.5 ms | 85.8 ms | 94.8 ms | 8,174 / 16,477 / 16,477 B |
| `task list --json` | 47.5 ms | 83.3 ms | 97.9 ms | 76,669 / 153,303 / 153,303 B |
| `task show T-001` | 53.2 ms | 77.3 ms | 92.4 ms | 3,176 / 3,176 / 3,176 B |
| `search "tenant digest" --dir <板>` | 68.1 ms | 123.5 ms | 139.7 ms | 17,129 / 17,107 / 17,255 B |
| `plan coverage` | 47.9 ms | 78.8 ms | 98.2 ms | 1,116 / 7,417 / 10,617 B |
| `plan coverage --json` | 48.8 ms | 75.2 ms | 93.7 ms | 4,173 / 24,878 / 34,479 B |
| `record list` | 47.4 ms | 57.7 ms | 56.6 ms | 36,648 / 36,648 / 36,648 B |

补充（同批测量，供比较）：

| 命令 | 100 | 1,000 | 1,400 | stdout 100 / 1,000 / 1,400 |
|---|---|---|---|---|
| `task list --full` | 47.3 ms | 86.6 ms | 98.0 ms | 325,283 / 650,343 / 650,343 B |
| `task list --full --limit 0` | 47.2 ms | 96.3 ms | 111.8 ms | 325,283 / 3,248,806 / 4,544,469 B |
| `task list --json --limit 0` | 47.8 ms | 82.8 ms | 102.4 ms | 76,669 / 766,536 / 1,074,766 B |
| `task show T-NNN --context`（T-1000 / T-1400） | — | 135.9 ms¹ | 165.5 ms | — / 3,667 / 3,446 B |
| `search --json --dir` | 68.3 ms | 114.1 ms | 142.4 ms | 35,868 / 35,824 / 36,120 B |
| `search --limit 50 --dir` | 69.8 ms | 112.1 ms | 132.1 ms | 85,465 / 85,106 / 85,915 B |
| `record list --json` | 48.4 ms | 58.2 ms | 53.2 ms | 85,459 / 85,469 / 85,464 B |
| `record list --limit 0` | 53.0 ms | 52.6 ms | 61.4 ms | 57,678 ×3 |
| `record list --limit 0 --json` | 48.2 ms | 49.2 ms | 56.8 ms | 134,539 ×3 |
| `record list --full` | 49.3 ms | 53.6 ms | 69.0 ms | 340,682 / 340,074 / 340,366 B |
| `check` | 54.8 ms | 109.5 ms | 140.2 ms | 686 / 1,045 / 1,100 B |
| `brief` | 56.1 ms | 111.6 ms | 198.9 ms | 368 / 369 / 369 B |
| `status --panel` | 79.0 ms | 133.9 ms | 167.1 ms | 1,831 ×3 |
| `report` | 0.33 s | 3.13–3.47 s | 4.21–4.55 s | 34,840 / 34,671 / 34,865 B |

¹ `--context` 比基础 `task show` 贵约一倍（1,400 时 165.5 vs 89.9 ms）：它多跑一遍 `agentBrief`（内含 `runChecks`）并读 evidence/lease。斜率与板子同阶（8–10 ms/MB），载荷仍是常数。

**`search` 的表格一律带 `--dir`。** 在测量树 `e51aee3` 上，不带 `--dir`（`cd 板子 && trellis search tenant digest`）实测恒定 53 B / 42–44 ms —— 它去查了一个名叫 `tenant digest` 的目录（§5.4）；`5ef21d1` 起该缺陷已修，但本表数字来自带根的调用，两种树可比。

### 2.2 执行态（G4 waived，stage=executing；其余同上）

| 命令 | 100 | 1,000 | 1,400 | stdout 100 / 1,000 / 1,400 |
|---|---|---|---|---|
| `status` | 105.8 ms | 335.7 ms | 451.0 ms | 22,545 / 33,756 / 39,753 B |
| `status --json` | 86.9 ms | 311.9 ms | 454.6 ms | 545,992 / 1,106,331 / 1,386,169 B |
| `next` | 90.2 ms | 326.8 ms | 412.8 ms | 3,222 / 16,123 / 21,991 B |
| `next --json` | 85.7 ms | 310.3 ms | 409.2 ms | 75,002 / 629,381 / 905,367 B |
| `next --limit 5` | 83.1 ms | 323.7 ms | 405.6 ms | 2,107 / 361 / 372 B |

`next --limit 5` 在 100 任务时 2,107 B 是因为前 5 个 ready 任务里有一个带 open record，`printNext` 会把整段记录正文打出来（1.7 KB）；**limit 只封任务条数，不封每条附带的记录正文**。

### 2.3 复验（`5ef21d1`，v0.9.63 代码）

在 1,400 任务上重跑 §2.1/§2.2 的关键行（`clean1400` / `exec1400`，2 次）：

| 命令 | 字节 | 耗时 |
|---|---|---|
| `status` | 21,268（同） | 0.14 / 0.14 s（同） |
| `status --json` | 470,812（同） | 0.15 / 0.13 s（同） |
| `next` | 250（同） | 0.16 / 0.14 s（同） |
| `next --json` | 929（同） | 0.13 / 0.13 s（同） |
| `task list` | 16,477（同） | 0.09 / 0.10 s（同） |
| `task list --json` | 153,303（同） | 0.08 / 0.08 s（同） |
| `task show T-1400` | 3,160（同） | 0.08 / 0.07 s（同） |
| `plan coverage` / `--json` | 10,617 / 34,479（同） | 0.08–0.10 / 0.07–0.08 s（同） |
| `record list` | 36,648（同） | 0.04 / 0.04 s（同） |
| `search … --dir` | 17,255（同） | 0.12 / 0.12 s（同） |
| `next`（exec） | 21,991（同） | 0.38 / 0.37 s（同） |
| `status --json`（exec） | 1,386,169（同） | 0.44 / 0.39 s（同） |

结论：`e51aee3` → `5ef21d1` 只删了 `doc` 派发块里的 56 行死代码、修了 `search` 取根（4 行）、改版本号并补测试，对本章所有数字无影响。`doc show PROJECT` 在 `5ef21d1` 已返回正文（673 B，exit 0）；`search tenant`（不带 `--dir`）也恢复命中。

### 2.4 人类输出 vs `--json`：从几乎相同（1.2×）到差 41 倍

`--json` 是 `JSON.stringify(envelope, null, 2)`（2 空格缩进，比 minified 大 ~30%）。1,400 任务时同一命令的两条输出路径：

| 命令 | 人类输出 | `--json` | 倍数 | 差异来源 |
|---|---|---|---|---|
| `status` | 21,268 B | 470,812 B | 22× | JSON 带全量 `attention`（257 条 × 1.7 KB）、`checks`、`gates`、`next`；人类只打 12 条 attention |
| `status`（exec） | 39,753 B | 1,386,169 B | **35×** | JSON 额外内嵌全量 `next.tasks`（850 KB） |
| `next`（pending） | 250 B | 929 B | 3.7× | JSON 多 `needsUser`/`reason`/`checks` |
| `next`（exec） | 21,991 B | 905,367 B | **41×** | 人类只打一行标题；JSON 每任务带完整 Acceptance（3.27 KB） |
| `task list` | 16,477 B | 153,303 B | 9.3× | 人类一行一卡；JSON 每卡还带 milestone/source/children/effectiveSource |
| `task list --full` | 650,343 B | （同形，未单测） | 39×（= 650 KB / 默认人类 16.5 KB） | 人类 `--full` 也吐 200 行完整正文 |
| `task show T-001` | 3,176 B | 3,837 B | 1.2× | JSON 多 records/reports/effectiveSource/children 字段 |
| `task show --context` | 3,446 B | 4,435 B | 1.3× | 同上 + evidence/read/leases |
| `search`（10 命中） | 17,255 B | 36,120 B | 2.1× | JSON 每命中带 `text`（记录正文）而不只是标题 |
| `plan coverage` | 10,617 B | 34,479 B | 3.2× | JSON 带 `criteria[]`/`orphans[]`/`milestoneLevel[]` 全结构 |
| `record list` | 36,648 B | 85,464 B | 2.3× | JSON 带 `meta.total`/`meta.truncated` 与每项字段名 |

**要点**：分页保护（`task list`/`record list`）对两条路径**同时**生效；但"无保护"的三个命令里，人类路径看起来很小（`status` 21 KB、`next` 22 KB），**JSON 路径才是爆炸的那条（35–41 倍）** —— 而 agent 用的正是 JSON 路径。反过来，`search`/`task show` 的人类路径并不省多少，因为人类输出也在打整段正文。

---

## 3. 曲线形状与斜率

### 3.1 时间：全部 O(板子字节)，斜率 8–21 ms/MB；执行态 78–86 ms/MB

拟合口径：`y = a + b·(TASKS.md MB)`，y = 中位耗时 − 40 ms（Node 启动地板）；7 个尺寸（100/300/600/900/1,000/1,200/1,400），R² 见表。

| 命令 | 形状 | 斜率（ms/MB） | 截距（ms） | R² | 4.50 MB 时的命令成本 |
|---|---|---|---|---|---|
| `status` | O(n)，线性 | **19.6** | 25.3 | 0.895 | ~117 ms |
| `status --json` | O(n)，线性 | **20.4** | 19.2 | 0.988 | ~111 ms |
| `next` | O(n)，线性 | **19.9** | 13.4 | 0.983 | ~103 ms |
| `next --json` | O(n)，线性 | **20.8** | 12.6 | 0.989 | ~106 ms |
| `status --panel` | O(n)，线性 | 20.7 | 31.1 | 0.994 | ~124 ms |
| `check` | O(n)，线性 | 20.2 | 7.4 | 0.997 | ~98 ms |
| `search`（含 `--dir`） | O(n)，线性 | **17.5** | 23.6 | 0.993 | ~102 ms |
| `task list --json` | O(n)，线性 | 9.0 | 8.3 | 0.879 | ~49 ms |
| `task show`（单任务） | O(n)，线性 | **8.4** | 12.3 | 0.886 | ~50 ms |
| `plan coverage --json` | O(n)，线性 | 9.4 | 6.5 | 0.966 | ~49 ms |
| `record list` | **常数**（不读板子，只读记录） | 0 | ~10 | — | ~40 ms |
| `next`（执行态） | O(n) + O(ready×记录) | **78.0** | 27.6 | 0.998 | ~379 ms |
| `status`（执行态） | O(n) + O(ready×记录) | **82.1** | 37.4 | 0.999 | ~407 ms |
| `status --json`（执行态） | 同上 + 内嵌 next | **86.3** | 13.2 | 0.992 | ~402 ms |
| `next --json`（执行态） | 同上 | **77.5** | 20.8 | 1.000 | ~370 ms |
| `report` | **O(done 任务)，每任务一个 git 子进程** | —（见 §3.3） | — | — | **4.0–4.5 s** |

读法：

- 时间主项是"读一遍 4.5 MB 并解析一次"：`parseTasks` 有内容哈希缓存（`src/core/tasks.mjs:82-93`），同一进程内第二次解析只花 sha256，所以 `status` 不再是 0.9.47 时代那种 0.5–1.1 s（对照 ticket 11 的 99 次 readFile / 12 次解析）。**本轮的 `status` 实测 readFile 总数 20 次，`TASKS.md` 被读 3 次、真正解析 1 次**（其余两次命中内容哈希缓存）。
- 40 ms Node 启动在 100 任务时占 60%，在 1,400 任务时占 25%。**"命令太慢"的第一因素永远是进程启动，第二因素才是板子。**
- `record list` 是唯一与板子大小正交的命令（只读 `records.jsonl`），所以它在三档上完全平：这是"把数据搬到另一个文件"能买到什么的现成证据。
- 执行态斜率翻 4 倍不是解析变贵，是每个 ready 任务各触发一次额外工作。把 `next` 放进 `--import` 计数的结果是 **`records.jsonl` 被读 260 次**（260 ready 任务 × 593 KB = 154 MB），另有 `TASKS.md` 3 次、`state.json` 2 次。1,400 任务、22% 未关闭时，260 个 ready 就是 260 次重读：0.41 s 里约 0.26 s 花在这里。

ready 数敏感性实验（固定 1,400 任务，只改未关闭比例）证明这一项是**每 ready 任务线性**，不是别的：

| 未关闭比例 | ready 任务 | `next`（exec） | `next --json` 字节 | 每 ready 任务 |
|---|---|---|---|---|
| 5% | 84 | 0.19–0.20 s | 292,806 B | ~0.97 ms / 3,485 B |
| 20% | 260 | 0.36–0.37 s | 905,367 B | ~1.0 ms / 3,482 B |
| 40% | 498 | 0.59–0.60 s | 1,732,909 B | ~1.0 ms / 3,480 B |

推论：如果一块板子把任务全开着（ready ≈ n），这一项就是 **O(n²)**（ready × 全表）；本次按 22% 未关闭测，所以表里只表现为 4 倍斜率。

### 3.2 载荷：两族，且有一条是超线性的

| 命令 | 形状 | 斜率 | 1,400 任务时 | 说明 |
|---|---|---|---|---|
| `status` | **常数** | 33 B/MB ≈ 0 | 21.3 KB | 人类输出只打前 12 条 attention + "... N more"；但每条是整段记录正文（1.7 KB），12 条就是 21 KB |
| `status --json`（pending） | **常数**（由记录数决定，不由任务数） | −58 B/MB ≈ 0 | 470.8 KB | 257 条 attention × 1.7 KB；3 个尺寸上几乎一字不差 |
| `status --json`（exec） | **O(ready 任务)** | 646 B/任务 | 1,386,169 B | 451 KB attention + 850 KB 内嵌 `next.tasks` |
| `next`（pending） | **常数** | 0 | 250 B | 走 gate 分支 |
| `next`（exec） | **O(ready 任务)** | 13,105 B/1k 任务 | 21,991 B | 每个 ready 一行标题（~80 B/ready） |
| `next --json`（pending） | **常数** | 0 | 929 B | gate 分支 |
| `next --json`（exec） | **O(ready 任务)** | 639 B/任务 | 905,367 B | 3,271 B/ready，含完整 Acceptance |
| `task list` / `--json` | **常数**（封 200） | 18,346 B/MB 到 200 为止 | 16,477 / 153,303 B | 100 任务时 100 卡（76.7 KB），之后封顶 |
| `task list --full` | **常数**（封 200） | 325 KB 起 | 650,343 B | 每行 3.25 KB，无字段截断 |
| `task list --full --limit 0` | **O(n)** | 3,246 B/任务 | 4,544,469 B | = 整块板子再吐一遍 |
| `task show` | **常数** | 0 | 3,176 B | 单任务 |
| `search` | 常数（≤10 命中），**每条不截断** | 0 | 17,255 B | 10 命中 × 1,725 B（记录正文当标题） |
| `search --limit 50` | 随 limit 线性，与 n 无关 | — | 85,915 B | 50 × 1.7 KB |
| `plan coverage` | **O(n)** | 7,256 B/1k 任务 | 10,617 B | 覆盖任务的 id 列表塞在 criteria 行里 |
| `plan coverage --json` | **O(n)** | 23,254 B/1k 任务（23.3 B/任务） | 34,479 B | `criteria[].tasks`、`orphans`、`milestoneLevel` 全量 |
| `record list` | **常数**（封 200 + 160 字截断） | 0 | 36,648 B | 有 `textTruncated` 标记 |
| `record list --full` | 常数（记录数决定） | 0 | 340,366 B | 显式逃逸口 |
| `status --json`（scope 重叠压力板） | **比 O(n) 更差：O(active²)** | — | **2,007,759 B** | 见下 |

**超线性那条曲线。** `validateTasks` 的并发 scope 重叠检查是 active 任务两两比较（`src/core/tasks.mjs:402-433`），每条 finding 都进 `checks.blocking`，而 `status --json` 把 `checks` 全量序列化。共享写域的板子上：

| 板子 | active 任务 | `TASK_SCOPE_OVERLAP` 条数 | `status --json` 字节 | `status --json` 耗时 |
|---|---|---|---|---|
| `shared300` | 65 | 160 | 541,182 B | 83 ms |
| `shared1000` | 199 | 1,628 | 1,200,247 B | 130 ms |
| `shared1400` | 286 | 3,418 | 2,007,759 B | 168 ms |

findings 比 1 : 10.2 : 21.4，active² 比 1 : 9.4 : 19.4 —— **载荷按 active 的平方涨**，而时间几乎不动（重叠检查本身只占 10–20 ms）。这是"算法便宜、序列化贵"的典型：危险不在 CPU，在把 3,418 条 finding 一次写进 agent 的上下文。干净板（唯一 scope、合法 Source）上 `checks.blocking` 是 0，所以 §3.2 表里 `status --json` 是常数 470 KB —— **同一命令的载荷形状取决于板子的"病"，不取决于板子的"大"。**

### 3.3 最陡的曲线：`report`

`report` 不在票面的七个命令里，但它是所有读路径里唯一"每完成一个任务多付一次子进程"的：

```bash
# 1,400 任务板，隔离 3 次
/usr/bin/time -p node bin/trellis.mjs report --dir <板>
# clean100  0.33 s     clean1000  3.13 / 3.40 / 3.47 s     clean1400  4.21 / 4.55 / 4.54 s
```

归因（两条独立证据）：

```bash
# 证据 1：给 PATH 放一个记账版 git，数一次 report 调了几次 git
mkdir -p /tmp/shim && printf '#!/bin/sh\necho "$*" >> /tmp/git-calls.log\nexit 1\n' > /tmp/shim/git && chmod +x /tmp/shim/git
: > /tmp/git-calls.log; PATH=/tmp/shim:$PATH node bin/trellis.mjs report --dir <板> >/dev/null
wc -l < /tmp/git-calls.log     # clean100=70, clean1000=742, clean1400=1038  == 该板的 done 任务数
# 证据 2：单次 git spawn 的成本
# 200 次 `git -C <非仓库目录> rev-parse HEAD` 顺序执行 = 771 ms → 3.85 ms/次
# 1,038 × 3.85 ms = 4.00 s ≈ 实测 4.21–4.55 s
```

机制：`projectReport`（`src/core/project.mjs:811`）对每个 done 任务调 `verifyTaskEvidence`（`src/core/evidence.mjs:321`），后者第一行就是 `await headCommit(root)` → `execFile('git', …)`（`src/core/git.mjs:11`）。**一个 HEAD 在一次命令里不可能变，却取了 1,038 次。**

补充：`report` 里的 `readFile` 总数是 1,063 次 / 1,050 个不同路径（每个 done 任务一次 `listEvidence` 的 per-task 读取，文件不存在即快速失败），这部分只占几毫秒，不是瓶颈。瓶颈 100% 是子进程。

对照（同机、1,400 任务）：`status` 0.14 s、`next`（pending）0.14 s、`next`（exec）0.41 s、`report` 4.4 s。**最陡曲线是 `report`，斜率 3.85 ms/done 任务；它比票面七条命令里最贵的（`status --json` exec，0.45 s）还贵 10 倍。**

---

## 4. 分页 / 截断保护审计

### 4.1 有保护（且提示可见）

| 命令 | 默认上限 | 截断信号 | 全量逃逸 |
|---|---|---|---|
| `task list` | 200 卡 | `truncated` / `total`（JSON），人类末行 `(200 of 1400; --limit 0 for all, --full for detail)` | `--limit 0` |
| `record list` | 200 条 + 正文 160 字 | `meta.total` / `meta.truncated`、每项 `textTruncated`，人类末行 `(200 of 315; --limit 0 for all)` | `--limit 0`、`--full`（无截断） |
| `search` | 10 命中 | 无（`--limit` 只能调大） | 无 `--limit 0` |
| `task show` | 单任务 | n/a | `--context` 加料 |
| `report` | gaps 封 20 | 无显式标记 | 无 |

### 4.2 没有保护（票面要指出的部分）

| 命令 | 无保护的维度 | 实测后果 |
|---|---|---|
| **`next`** | **默认完全不分页**：`limit` 默认 `null`（`src/cli.mjs:721`、`src/core/project.mjs:429`），MCP `trellis_next` 同（默认 null，只给 `minimum: 1`）。执行态把每个 ready 任务连 Acceptance 一起吐 | 260 ready → 905,367 B；498 ready → 1,732,909 B |
| **`status`（JSON）** | `attention` 全量、`checks.blocking` 全量、内嵌 `next.tasks` 全量；人类输出只封"条数"（12），不封单条正文 | exec 1,386,169 B；重叠压力板 2,007,759 B；人类 `status` 21 KB 全是记录正文 |
| **`plan coverage`** | 无任何上限：每个 criterion 的覆盖任务 id 全列、`orphans` 全列、`milestoneLevel` 全列；CLI/MCP 一致 | 23.3 B/任务，1,400 时 34,479 B，且随任务线性长 |
| **`search` 的每个命中** | 命中数封 10，但每条打整段记录正文当标题 | 10 命中 = 17,255 B；`--limit 50` = 85,915 B |
| **`task list --full` 的字段** | 条数封 200，但每行不截断 | 650,343 B；`--limit 0` 4,544,469 B |
| **`task show` 的 `records`** | 该任务的 records 全量正文，无截断 | 本次板子上 1 条记录即 +1.7 KB |
| **`next` 的每条记录** | `--limit` 只封任务条数，附带记录正文全量 | `next --limit 5` 在 100 任务时 2,107 B（其中 1.7 KB 是一条记录） |

### 4.3 MCP 一致性

`src/mcp/server.mjs` 与 CLI 是两份实现，保护面一致但不完全对称：

- 有保护：`trellis_task_list`（默认 200，`limit: 0` 全量）、`trellis_record_list`（默认 200 + 160 字截断）、`trellis_search`（默认 10，`minimum: 1`，无 0）。
- 无保护：`trellis_status`（直接返回 `projectStatus` 全量，含 attention/checks/next.tasks）、`trellis_next`（默认 null）、`trellis_plan_coverage`（无参数）。
- 结论：**"分页逻辑在 CLI 与 MCP 各写一遍"（map 里的既有判断）在本轮仍然成立，且两边的缺口也各写了一遍。**

---

## 5. 测量途中撞到的默认路径缺陷（交叉 ticket 02 / 03）

这些不是本票要评的对象，但都是"默认路径 + 全绿 CI"的组合，直接支撑 ticket 02 的"默认路径是否被测试覆盖"。

### 5.1 `task list` 人类输出在 v0.9.61 崩溃（已修，`e51aee3`）

```bash
node bin/trellis.mjs init /tmp/fresh/p
node bin/trellis.mjs task list --dir /tmp/fresh/p
# T-001  todo         executor   Bootstrap the project
# error INTERNAL: Cannot read properties of undefined (reading 'join')   exit=1
```

`b575265`（"perf: task list returns cards and pages"）把默认载荷改成卡片（无 `scope`/`acceptance`），但 `printTaskList` 仍在 `task.scope.join(...)`。`--json` 与 `--full` 不经过该分支，所以测试与 CI 全绿。修复后（`e51aee3`）人类输出为 16,477 B（200 行）+ 截断提示。

### 5.2 `doc show <ID>` 被死分支劫持（已修，`5ef21d1`）

```bash
node bin/trellis.mjs doc show PROJECT --dir <板>
# error TASK_UNKNOWN: task PROJECT is not on the task board   exit=3（--json 同样）
```

`if (command === 'doc')` 块（`src/cli.mjs:805`）开头粘了一份 **task** 的 `derive` 与 `show` 分支（`:806-835`），真正的 doc 分支在 `:852-881`；`subcommand === 'show'` 条件重复，前者先命中。修复前 `grep -rln "doc show" test/` = **0** —— 只有 core 层 `showDoc()` 被测（`test/docs.test.mjs:30`、`test/milestone.test.mjs:117`），CLI 路由没人测；`5ef21d1` 补了 `test/doc-drift.test.mjs` 覆盖这条人类路径。

### 5.3 `doc derive` 曾是隐藏写路径（已修，`5ef21d1`）

同一段死代码让一个 help 里只列 `list|show|check|scaffold` 的命令**往板子里写任务**：

```bash
node bin/trellis.mjs doc derive T-001 --title "sneaked in via doc" --scope src \
  --acceptance a --verification v --by executor:bench --dir <临时项目>
# derived T-002 from T-001 (child)   → TASKS.md 18 → 19 行
```

`5ef21d1` 之后同一命令：`error USAGE: unknown doc subcommand 'derive' (list|show|check|scaffold)`，板子不变。

### 5.4 `search <query>` 不给 `--dir` 就静默查错根（已修，`5ef21d1`）

在 `e51aee3` 上：

```bash
cd <板>
node bin/trellis.mjs search tenant          # no matches; try a shorter phrase or a different term   exit=0
node bin/trellis.mjs search tenant --dir .  # 10 条命中
```

`dirOf(args)` 把 `positionals[0]` 当作项目根（`src/cli.mjs:239`），而 `search` 又把所有 positionals 当查询词拼起来（`src/cli.mjs:765`）。于是不带 `--dir` 时根 = `./tenant`（不存在）→ 空语料 → "no matches"（exit 0，**不报错**）。help 里写的是 `trellis search <query> [dir]`，这个写法两种都不成立：给 dir 会把 dir 拼进查询串，不给就查错根。技能/文档若让 agent 直接跑 `trellis search "<term>"`，得到的是一句礼貌的假阴性。

`5ef21d1` 的修法（`git diff e51aee3..5ef21d1 -- src/cli.mjs`）：`searchProject(root, query, …)`，`root` 只从 `--dir`/cwd 取；help 同步改成 `trellis search <query> [--limit <n>] [--dir <dir>]`，把"查询词"和"根"彻底分开。修复后同一调用返回 10 条命中（17,255 B）。

### 5.5 `status` 人类输出恒打 `records 0 open`

`printStatus` 打 `data.records?.open ?? 0`（`src/cli.mjs:538`），而 `projectStatus` 的返回里根本没有 `records` 字段（顶层是 project/stage/gates/staleGates/driftedGates/taskGates/tasks/checks/attention/attentionTotal/health/leases/next）。所以无论板上有多少 open 记录，这一行永远是 `records 0 open`，而紧接着的 Attention 段落会打出 252 条 `GAP_OPEN`。**同一屏自相矛盾**，属于 ticket 03 的契约不一致。

### 5.6 执行态 `next` 的 260 次重读

```bash
# 用 --import 钩子统计 readFile
node --import fs-count.mjs <pin>/bin/trellis.mjs next --dir <exec1400>
# READFILE_TOTAL 275，其中 records.jsonl 260 次、TASKS.md 3 次、state.json 2 次
```

`computeNext` 的执行态分支对每个 ready 任务调 `recordRefsForTask(root, task.id)`（`src/core/project.mjs:513`），后者每次从磁盘重读并重解析整份记录日志。1,400 任务 / 260 ready 时 = 154 MB 的读放大。这是 §3.1 执行态斜率 4 倍的主因（其余是 ready×全表的 `openChildren` 扫描，量级小两个数量级）。

> 追记（2026-12-14 10:53，**不属本报告测量树**）：工作树已出现对应修复 —— `recordRefsForTask(root, taskId, { records = null })` 允许调用方把账本传进来一次，`project.mjs` 不再逐任务重读。该改动不改变本报告任何数字（数字来自冻结的 `e51aee3`/`5ef21d1`），落地后 §3.1 执行态斜率应回落到 pending 的 ~20 ms/MB。

### 5.7 人类路径巡检：31 条非 JSON 读命令，3 条坏

在 `clean1400` 上把**非 JSON** 的读命令全跑一遍（脚本见下），记 exit code / stdout 字节 / stderr 首行；跑前跑后 sha256 不变。

```bash
run() {  # run <命令...>，根固定为 clean1400
  local out err code; out=$(mktemp); err=$(mktemp)
  node /tmp/perf/pin/bin/trellis.mjs "$@" --dir /tmp/perf/clean1400 >"$out" 2>"$err"; code=$?
  printf '%-32s exit=%s out=%sB err=%s\n' "$*" "$code" "$(wc -c <"$out" | tr -d ' ')" "$(head -1 "$err" | cut -c1-70)"
  rm -f "$out" "$err"
}
for c in status "status --panel" check "board stats" next brief report "task list" "task list --full" \
         "task list --ready" "task list --status done" "task show T-001" "task show T-001 --context" \
         "task reports" "doc list" "doc show PROJECT" "doc check PROJECT" "adr list" "milestone list" \
         "plan coverage" "record list" "record list --full" "evidence list" "verify T-001" "lease status" \
         "profile list" doctor "export --a2a" "compact --dry-run" "scope suggest --task T-001" \
         "search tenant digest"; do
  run $c
done
```

结果分类（`e51aee3` 上，共 31 条）：

| 类别 | 命令 | 观察 |
|---|---|---|
| **坏** | `task list`（任何参数组合的默认路径） | exit 1，`INTERNAL … join`（§5.1，`e51aee3` 已修） |
| **坏** | `doc show PROJECT` | exit 3，`TASK_UNKNOWN`（§5.2，`5ef21d1` 已修） |
| **坏** | `search tenant digest`（不带 `--dir`） | exit 0，假阴性 "no matches"（§5.4，`5ef21d1` 已修） |
| 非零但合理 | `verify T-001`（无证据） | exit 3，93 B，检查失败 |
| 非零但合理 | `scope suggest --task T-001`（目录不是 git 仓库） | exit 4，`UNAVAILABLE` |
| 正常 | 其余 26 条 | exit 0；最大的是 `task list --full` 650,343 B、`record list --full` 340,366 B、`report` 34,865 B |

结论（给 ticket 02）：**三条坏路径全在"默认参数 + 非 JSON"，而 `node --test` 全绿。** 说明现有测试覆盖的是 core 函数与 JSON 形状，不是"agent 会照着 skill 直接敲的那一行"。

---

## 6. 复现命令

### 6.1 冻结版本

```bash
REV=e51aee3          # 测量树；复验把 REV 换成 5ef21d1
mkdir -p /tmp/perf/pin && cd /Users/micoshowtime/Documents/trellis
git archive --format=tar $REV | tar -x -C /tmp/perf/pin
node /tmp/perf/pin/bin/trellis.mjs --version     # 0.9.61（内容 = v0.9.62）
```

> `gen.mjs`、`bench.mjs`、`fs-count.mjs` 是**仓库外**的一次性装置（当时放在 `/tmp/trellis-perf.ZkYsH0/`），没有进仓库；按附录 A 重建即可，不影响任何结论。

### 6.2 造三档板子（100 / 1,000 / 1,400，行宽恒定 3.2 KB/行，315 条记录）

```bash
PIN=/tmp/perf/pin/bin/trellis.mjs
for n in 100 1000 1400; do
  node "$PIN" init /tmp/perf/clean$n --name clean$n >/dev/null
  node gen.mjs /tmp/perf/clean$n --tasks $n --row-bytes 3120 --open-ratio 0.2 --records 315 --clean
done
# gen.mjs 见附录 A；--clean = 唯一 scope + 合法 Source + 0 孤儿
```

### 6.3 计时与字节（单次手测版，够复核表里的任何一格）

```bash
for n in 100 1000 1400; do
  for cmd in "status" "status --json" "next" "next --json" "task list" "task list --json" \
             "task show T-001" "plan coverage" "plan coverage --json" "record list"; do
    /usr/bin/time -p node "$PIN" $cmd --dir /tmp/perf/clean$n >/tmp/out.txt 2>/tmp/t.err
    printf '%-9s %-20s %6s ms  %8s B\n' "$n" "$cmd" \
      "$(awk '/real/{print $2}' /tmp/t.err)" "$(wc -c </tmp/out.txt | tr -d ' ')"
  done
done
# 本报告的 search 数字一律带根（0.9.61 上必须带；0.9.62 起不带也能命中）：
node "$PIN" search "tenant digest" --dir /tmp/perf/clean1400 | wc -c      # 17255
node "$PIN" search "tenant digest" --dir /tmp/perf/clean1400 --json | wc -c # 36120
```

### 6.4 执行态

```bash
cp -R /tmp/perf/clean1400 /tmp/perf/exec1400
node "$PIN" gate G4 --waive --reason "benchmark" --by human:bench --dir /tmp/perf/exec1400
node "$PIN" next --dir /tmp/perf/exec1400 --json | wc -c        # 905367
node "$PIN" status --dir /tmp/perf/exec1400 --json | wc -c      # 1386169
```

### 6.5 `report` 的归因

```bash
mkdir -p /tmp/perf/shim
printf '#!/bin/sh\necho "$*" >> /tmp/perf/git-calls.log\nexit 1\n' > /tmp/perf/shim/git
chmod +x /tmp/perf/shim/git
: > /tmp/perf/git-calls.log
PATH=/tmp/perf/shim:$PATH node "$PIN" report --dir /tmp/perf/clean1400 >/dev/null
wc -l < /tmp/perf/git-calls.log      # 1038 = done 任务数
# 单次成本：200 次顺序 `git -C <非仓库目录> rev-parse HEAD` ≈ 771 ms → 3.85 ms/次
```

### 6.6 压力板（scope 重叠 → findings 洪峰）

```bash
for n in 300 1000 1400; do
  node "$PIN" init /tmp/perf/shared$n --name shared$n >/dev/null
  node gen.mjs /tmp/perf/shared$n --tasks $n --row-bytes 3120 --open-ratio 0.2 \
       --records 315 --scope-mode shared --orphans-every 0
  node "$PIN" status --dir /tmp/perf/shared$n --json | wc -c   # 541182 / 1200247 / 2007759
done
```

---

## 7. 评分：3 / 5

**口径**：时间维度及格（线性、常数小、解析缓存已落地、guard 有两处真保护）；扣分集中在"入口命令的载荷不设上限"和两处"每项一次子进程/一次重读"的放大器。分数扣到 3.0 = 5 − 2.0，逐项给出处与修复代价。

| # | 扣分点 | 证据 | 修复代价（估算） | 扣分 |
|---|---|---|---|---|
| D1 | `report` 每 done 任务一个 `git rev-parse` 子进程 | 1,038 done → 1,038 次 spawn（记账 shim 实测）；3.85 ms/次；总 4.21–4.55 s | **最小**：`projectReport` 里取一次 `headCommit` 传下去（约 10 行）→ 4.4 s 降到 ~0.15–0.25 s，约 20× | 0.6 |
| D2 | `status --json` 无上限：attention 全量（整段记录正文）+ `checks.blocking` 全量 + 内嵌 `next.tasks` 全量 | exec 1,386,169 B；重叠压力板 2,007,759 B；100 任务板就 471 KB | 小：attention 正文截断/只留 id + `attentionTotal`（已有字段）、checks 只留 summary + 计数、`next.tasks` 改摘要（约 40 行） | 0.4 |
| D3 | `next` 执行态默认不分页；每个 ready 任务 3.27 KB 正文；且每 ready 任务重读 `records.jsonl` | 905,367 B / 412.8 ms @260 ready；498 ready → 1.73 MB；readFile 260 次 = 154 MB | 小：默认 `batch=10` 或摘要投影 + 记录 map 提到循环外（约 20 行） | 0.4 |
| D4 | `plan coverage` 无任何上限；载荷 O(n) | 34,479 B @1,400（23.3 B/任务），且随任务线性长期增长 | 小：`--summary`/`--limit`，JSON 的 `criteria[].tasks` 截断 + `count`（约 20 行） | 0.3 |
| D5 | 没有性能/载荷预算测试：`report` 的 100× 退化、`task list` 崩溃、`doc show` 死路由都能全绿通过 | ticket 02 的"默认路径覆盖率"；本轮四次默认路径事故（§5.1–§5.4） | 中：1,400 行合成板 + 断言 "`status --json` < 200 KB、`next --json` < 50 KB、`report` < 1 s"（约 80 行 + fixture） | 0.3 |

**为什么不是 2 分**：时间曲线是真的线性（19–21 ms/MB，R² 0.98–0.99），`parseTasks` 内容哈希缓存把 0.9.47 时代的 12–32 次整表解析压成 1 次；`task list` 与 `record list` 的分页是真保护、提示可见、有 `--limit 0` 逃逸。

**为什么不是 4 分**：agent 开局跑的两条命令（`status --json`、`next --json`）在真规模上分别是 1.39 MB 与 0.91 MB；`report` 是 4.4 s；`plan coverage` 无上限；三者修起来都便宜，但都没有测试拦着。

**达标线（改到 4 分的条件）**：D1+D2+D3 落地，并把 `status --json`（exec）/`next --json`（exec）在 1,400 板上的字节压到 ≤150 KB（`task list` 的 153 KB 就是一个现成的参照）。

---

## 8. 边界与推翻条件

- **`report` 的数字依赖"done 任务数"**。本板 1,038 done；mote 是 ~1,401 done → 预测 5.4 s。若把 CI/机器负载考虑进去，实测区间 4.2–7.5 s 都出现过（同一板子）；机制（每 done 一个 spawn）不受负载影响。
- **`next` 的执行态载荷按"未关闭比例"放大**。本轮用 22% 未关闭（比 mote 的 ~1% 高得多，因此对载荷是上限/悲观假设）；mote 这种 1% 未关闭的板子 260 → ~14 个 ready，`next --json` 会从 905 KB 掉到 ~50 KB。**"next 载荷爆炸"在"板子大且活任务多"时成立，在"板子大但只剩 10 个活任务"时不成立**；但"每个 ready 任务重读记录日志"的成本项在两种情况下都在。
- **时间斜率是 O(板子字节)，不是 O(任务数)**。把行宽压到 1 KB（ticket 03 的摘要方案）会让 4.5 MB 变成 ~0.44 MB，线性项降约 10 倍；**常数项不变**（40 ms 启动、470 KB 记录驱动的 `status --json`、200 条记录的 `record list`）。本票不评价该方案，只给换算：**每 MB ≈ 20 ms（pending）/ 80 ms（exec）。**
- **`status --json` 的常数载荷是记录驱动的**：257 条 attention × 1.7 KB。若把记录正文截断到 160 字（`record list` 已有这个模式），100 任务板上 `status --json` 会从 471 KB 掉到 ~50 KB 量级 —— 这比压板子更划算，因为记录不参与任何 digest。
- **所有耗时都在共享机器上测**（其他 agent 同时在改仓库）：单点 ±20%，斜率在 7 个点上拟合，R² 已给。要更硬的数，需要在空机上重跑 §6.3。
- **未测**：`a2a serve`（长连接）、`guard commit`（git 交互）、MCP 传输层开销（本报告只审了 MCP 的 schema/分页，不测 stdio 吞吐）。这三项不在票面。

---

## 附录 A：装置源码

`gen.mjs`（生成板子 + 记录日志，节选核心）：

```js
// usage: node gen.mjs <dir> --tasks N --row-bytes 3120 --open-ratio 0.2 --records 315
//        [--scope-mode unique|shared] [--orphans-every N]
const TASKS = +arg('tasks', 100), ROW = +arg('row-bytes', 3120);
const OPEN = +arg('open-ratio', 0.2), RECORDS = +arg('records', 315);
const UNIQUE = arg('scope-mode', 'unique') === 'unique';
function row(i, target) {
  const id = `T-${String(i).padStart(3, '0')}`;
  const milestone = i <= Math.ceil(TASKS * 0.4) ? 'M0' : 'M1';
  const scope = UNIQUE ? `src/module-${String(i).padStart(4,'0')}, test/module-${String(i).padStart(4,'0')}`
                       : `src/module-${i % 23}, test/module-${i % 23}`;
  const exit = milestone === 'M0' ? 1 + (i % 3) : 1 + (i % 2);
  const source = `ROADMAP#${milestone}/exit-${exit}`;
  const r = rnd();
  const status = r < OPEN*0.72 ? 'todo' : r < OPEN*0.88 ? 'ready' : r < OPEN ? 'in_progress'
               : r < OPEN + (1-OPEN)*0.94 ? 'done' : 'canceled';
  const head = `| ${id} | ${milestone} | ${title(i)} | ${role(i)} | ${scope} | ${depends(i)} | `;
  const tail = ` | ${verification(i)} | ${status} | ${priority(i)} | ${created(i)} | - | ${source} |`;
  let acceptance = acceptanceHead(i), guard = 0;
  while (Buffer.byteLength(head) + Buffer.byteLength(acceptance) + Buffer.byteLength(tail) < target && guard++ < 400)
    acceptance += ` Step ${guard}: ${prose(28)}.`;
  return head + acceptance + tail;
}
// TASKS.md = 模板前 13 行表头 + 每行 row(i, 3120)
// records.jsonl = 315 条 {type:'add',...}（每 5 条一条 {type:'resolve'}），正文补到 1500 B
```

`bench.mjs`（wall time + stdout 字节）：

```js
for (const c of spec.cases) {
  for (let i = 0; i < 1 + 5; i++) {              // 1 预热 + 5 测量
    const t0 = process.hrtime.bigint();
    const out = spawnSync(process.execPath, [CLI, ...c.args], { cwd: c.dir, maxBuffer: 256 << 20 });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (i > 0) { times.push(+ms.toFixed(3)); bytes = out.stdout.length; }
  }
  // 报中位、min、max、stdout 字节、exit code、stderr 首行
}
```

`fs-count.mjs`（读放大归因）：

```js
import fsp from 'node:fs/promises';
const orig = fsp.readFile; const counts = new Map();
fsp.readFile = async function (file, ...rest) {
  counts.set(String(file), (counts.get(String(file)) ?? 0) + 1);
  return orig.call(this, file, ...rest);
};
process.on('exit', () => { /* 打印总数 + 按路径降序 top 12 */ });
```

---

## 附录 B：本轮没改仓库

- 未修改 `src/`、`test/`、`docs/`、`skills/`、`schema/`、`templates/`、`README*`、`SPEC*`、`CHANGELOG.md`。
- 未写 `~/Documents/mote`（全程未访问该路径）。
- 本报告是本轮唯一由我新增的仓库文件；同一时段 `src/` 的改动与 `research/` 下的其它文件来自并行任务，不是本报告产物。
- 会话期间仓库被其他人推进了 4 个提交（`63ac4c1` → `e51aee3` → `eb0d6d8` → `5ef21d1` → `432e492`），与本报告无关；本报告的数只属于 `e51aee3` / `5ef21d1` 两棵冻结树。
