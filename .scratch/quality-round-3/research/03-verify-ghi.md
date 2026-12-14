# 03 — G/H/I 复核：文档、身份棘轮、evidence 分页

Type: research · Status: done
基线：`/Users/micoshowtime/Documents/trellis` @ `347b049`（v0.9.80，385 tests）
约束：只读仓库；所有会改源码的 health 实验都在 `/tmp/q3-03/repo`（`cp -R` 的完整副本）里做，仓库 `git status` 只有 `?? .scratch/quality-round-3/`。

---

## 0. 结论

| 问题 | 实测 | 判定 |
|---|---|---|
| G：文档语义同步 | 第二轮 10 处中 **8 处已消除、2 处残留**（#8 `record answer` 别名仍未文档化、#9 docs-consistency 测试仍不守语义）；本轮另发现 **2 处**（HELP 还写 `task answer <Q-NNN>`、CHANGELOG 0.9.78 把 9 个测试契约写成 10 个） | **部分**，当前合计 **4 处** |
| H：health 身份棘轮 | 基线是文件集合（15 fs / 11 store / 33 dead），health 用 `Set.has` 比较；往 `hints.mjs` 加 `node:fs` → exit 1；删 `adr.mjs` 的 fs 再加到 `hints.mjs`（数量仍是 15）→ 仍 exit 1 | **真修好** |
| I：`evidence list` 分页 | 205 条 evidence：默认 200 条、`total:205`、`truncated:true`；`--limit 0` → 205 条、`truncated:false`；MCP schema 有 `limit`（integer, minimum 0）且默认/传 2 的行为一致 | **真修好** |

抽取脚本本身（`node .scratch/quality-assessment/research/extract-contract.mjs`，exit 0）词汇层仍干净：dispatch 31 个命令、HELP 无悬空命令、SPEC/README/SKILL 的未解析命令均为 0、MCP 40 个工具无悬空引用、4 个文档一致性测试 4/4 通过。

---

## 1. (a) G：文档一致性的逐条复核

### 1.1 重跑抽取脚本

```bash
node .scratch/quality-assessment/research/extract-contract.mjs   # exit 0
```

| 检查 | 结果 |
|---|---|
| CLI dispatch | 31 个命令；HELP 有而 dispatch 无：0 |
| SPEC.md 命令引用 | resolved 14，unknown command 0，unknown subcommand 0 |
| README.md 命令引用 | resolved 21，unknown command 0，unknown subcommand 0 |
| skills/trellis/SKILL.md | 40 mentions，unresolved 0 |
| MCP | declared 40，dangling 0 |
| `--flag` 词汇 | SPEC 6/6、README 10/10、SKILL 20/20、HELP 73/73 均被解析器接受 |
| HELP 重复键 | 0（`grep -c "'task:reports':" src/cli.mjs` = **1**） |
| `test/docs-consistency.test.mjs` | **4/4 pass** |

抽取脚本仍提示的 `report-save`/`report-show`/`set-status`/`board stats`/`guard commit`/`skill sync` 等“无 HELP 条目”，是第二轮已确认的**带连字符子命令正则盲区**，实测帮助页可渲染，不计入矛盾。`--help` 里 `trellis task list` 出现两次（`src/cli.mjs:274` 与 `:288`，后一条带 `--status/--role/--ready/--limit/--full`）是提示级重复，不是本轮 10 条之一。

### 1.2 第二轮 10 条逐条核对

| # | 第二轮位置 | 当前状态 | 证据 |
|---:|---|---|---|
| 1 | SPEC 说 `task report --state pending` 释放租约 | **已消** | `SPEC.md:287` 明确拒绝 legacy 状态；`SPEC.md:457` 只保留 “`task finish` releases the lease”。实测 `task report T-001 --state pending` → exit 3 `TASK_STATE_LEGACY`，`lease status` 仍为 `T-001:held`，任务仍 `in_progress` |
| 2 | README 说 ask 把决策移入 `pending` | **已消** | `README.md:137` 改为 “record a decision request without changing the task”；实测 `task ask` 后 `T-001` 仍 `in_progress`，租约仍在 |
| 3 | README 说 `task finish` “ends at pending” | **已消** | `README.md:338` 现为 `# ends at done`；实测 finish 后 `T-001: done` |
| 4 | README 的 `--state` 列表含 `pending` | **已消** | `README.md:353` 现为 `<todo\|ready\|in_progress\|done>` |
| 5 | README 把 A2A 的 `pending` 当活状态、教迁移到 pending | **已消** | `README.md:281-282` 对 `pending`、`review`、`blocked` 都标 `(legacy)`，且只教迁往 `todo`/`in_progress`；与 `SPEC.md:190` 的 legacy 说法一致 |
| 6 | README 的 `task answer <Q-NNN>` | **README 已消，但 HELP 仍残留** | `README.md:335` 已是 `<R-NNN>`；**`src/cli.mjs:283` 的 `usage()` 仍写 `task answer <Q-NNN>`**，与 `src/cli.mjs:392` 的 `<R-NNN>` 自相矛盾。实测 `task answer R-001` 成功、`task answer Q-001` → `RECORD_UNKNOWN` |
| 7 | HELP `task:reports` 重复键 | **已消** | 抽取脚本 0 duplicate；`grep -c "'task:reports':"` = 1；新增的 `test/docs-consistency.test.mjs` 最后一条测试专门守重复键 |
| 8 | `record show`/`record answer` 不在 SUBCOMMANDS，且无 help | **部分**：`record show` 已修，`record answer` 未修 | `src/cli.mjs:170` = `record: ['list', 'show', 'add', 'resolve']`；`help record show` 有独立帮助（`src/cli.mjs:404`），`help record` 的 Usage 也列 `show`。但 dispatch 仍接受 `record answer`（`src/cli.mjs:931`，作为 `resolve` 的别名），`SUBCOMMANDS` 与 HELP 仍都不列 `answer`；`trellis record nope` 的报错也不列它 |
| 9 | CHANGELOG 称 docs-consistency 测试使漂移“不能悄悄回来” | **未消** | 测试仍只查 README 工具名集合、family 级 `--help`、每页无 `undefined`、HELP 键不重复；**不查子命令是否列全、也不查同一状态/ID 在不同表面是否同向**。上表 #8 与 HELP 的 `Q-NNN` 都 4/4 通过。`CHANGELOG.md:161-162` 的说法仍过强 |
| 10 | CHANGELOG 称 `pending` 已从所有 live-status 列表消失 | **已消** | `grep -n pending README.md` 只剩 `README.md:281` 的 `pending` **（legacy）** 投影；无 live 教学 |

**原 10 条：8 条消除，2 条残留（#8 部分、#9）。**

### 1.3 本轮新发现的两处

| # | 位置 | 矛盾 |
|---:|---|---|
| 11 | `src/cli.mjs:283` | `usage()` 仍写 `trellis task answer <Q-NNN>`，而真实记录 id 是 `R-NNN`（`src/cli.mjs:392`、`README.md:335`、代码都如此）。第二轮清单只点了 README，这一处从 v0.9.73（同在第 283 行）就在，整改只修了 README。`CHANGELOG.md:44-48` 的 “SPEC/README/HELP agree … `task answer <Q-NNN>` are gone” 因而不成立 |
| 12 | `CHANGELOG.md:35` | 0.9.78 条目说 `deadExports` 从 44 降到 33 是因为 “ten were test contracts, and page.mjs#scopeOf … deleted”。实测：**9 个**测试契约 + 删除 `scopeOf` + `page.mjs#clampText` 因被 `project.mjs` 真正引用而变活，三者合计才 11。把测试条注记口径说错会掩盖真正的原因 |

**当前文档语义矛盾合计 = 4 处**（原 #8、原 #9、新 #11、新 #12）。另外，`CHANGELOG.md:161-162` 的测试覆盖率自述是 #9 的下游，不另计。

### 1.4 显式回答题面四问

- **SPEC 是否写了 `next` 上限 / `tasksTotal` / `truncated`**：**写了**。`SPEC.md:432-434`：“`next` returns at most 10 tasks by default (`--limit` raises it) and reports `tasksTotal` and `truncated` alongside it”，并说明截断后重跑。代码侧默认上限为 `NEXT_TASK_CAP`（`src/core/project.mjs:514,545` 的 `slice(0, limit ?? NEXT_TASK_CAP)`），字段在 `:521,:555`。
- **README 是否还有 `pending` 教学**：**没有 live 教学**。唯一出现是 `README.md:281` 的 `pending (legacy) | input-required`，显式标 legacy，与 `SPEC.md:190` 一致。
- **README 是否还有 `task answer <Q-NNN>`**：**没有**，`README.md:335` 是 `<R-NNN>`；但 HELP 仍有（见 #11）。
- **HELP `task:reports` 是否还重复**：**不重复**，1 处定义，抽取脚本 0 duplicate。
- **`record show` 是否在 SUBCOMMANDS 且有 help**：**是**。`src/cli.mjs:170` 的 `record` 含 `show`，`src/cli.mjs:404` 有 `record:show` 帮助项；`help record show` 打印独立页面。另见 #8 的 `record answer` 残留。

---

## 2. (b) H：health 身份棘轮

### 2.1 基线是文件集合，health 是集合比较

- `scripts/health-baseline.json` 是三个**文件/符号数组**，不是计数：`fsImporters` 15 个 `src/core/*.mjs`、`storeImporters` 11 个路径、`deadExports` 33 个 `文件#符号`（各自唯一：15/15、11/11、33/33）。
- `scripts/health.mjs:131-137`：`const allowedFs = new Set(baseline.fsImporters)`，对报告到的每个文件 `if (!allowedFs.has(file)) failures.push(...)`；store 同理。`test/health-structure.test.mjs:23-27` 也是 `Set.has`，不再比较 `.length`。
- 实测基线与 `analyze()` 完全一致（`fsImporters`、`storeImporters`、`deadExports` 排序后集合相等为 true）。

### 2.2 仓库副本里的两个实验

复制：`cp -R /Users/micoshowtime/Documents/trellis /tmp/q3-03/repo`。以下都只在副本内修改，仓库未动。

1. **给非基线 core 模块加 `node:fs`**：在 `src/core/hints.mjs` 第 1 行加 `import fs from 'node:fs/promises';`

```text
health: 38 modules, 0 cycle(s), 0 layering violation(s)
health: core imports node:fs in 16 file(s), store in 11 file(s), dead exports 33 (0 new)
health: new core module importing node:fs: src/core/hints.mjs
exit=1
```

2. **移除一个基线文件 + 新增另一个（不是只比数量）**：删 `src/core/adr.mjs` 的 `node:fs` import（基线文件），在 `src/core/hints.mjs` 加同一 import。此时 importers 数量仍是 **15**：

```text
grep -l "from 'node:fs" src/core/*.mjs | wc -l   # 15
health: core imports node:fs in 15 file(s), store in 11 file(s), dead exports 33 (0 new)
health: new core module importing node:fs: src/core/hints.mjs
exit=1
```

**结论：H 的身份棘轮成立**，不是“只比数量”。

### 2.3 33 个死导出口径与 CHANGELOG 的 9/10 差错

- `scripts/health.mjs:48-52` 把 `test/` 与 `scripts/` 的源码拼成 `outsideText`；任何在 src 里未被其他模块引用、但在测试或脚本中被引用的 export，都算“活”，不进 baseline（注释也写明测试/脚本是使用者）。
- 当前 `analyze()` 报 `deadExports: 33`，与 baseline 33 条逐条相等；tests/scripts 关掉后为 **42**，差额 **9** 条（都在 baseline 里，靠测试/脚本引用存活）：
  `compact#compactLogs`、`hints#HINTS`、`milestones#setMilestoneStatus`、`release#releaseProblems`、`release#changelogVersion`、`tasks#clearTaskCache`、`text#displayWidth`、`text#stripMarkdown`、`text#padDisplay`。
- v0.9.73 到现在的 baseline 差集是 11 条：上述 9 条测试契约 + `page#scopeOf`（删除）+ `page#clampText`（0.9.76 起被 `src/core/project.mjs:6,280,528,562,876` 真正使用，不再是 dead）。CHANGELOG 0.9.78 的 “ten were test contracts” 不正确，实际是 9。

---

## 3. (c) I：`evidence list` 分页

在 `/tmp/q3-03/evproj` 建一个 generic 项目并 `addEvidence` 205 条（`taskId=T-001, kind=test, verdict=pass`），跑：

```bash
node bin/trellis.mjs evidence list --dir /tmp/q3-03/evproj --json
node bin/trellis.mjs evidence list --dir /tmp/q3-03/evproj --limit 0 --json
node bin/trellis.mjs evidence list --dir /tmp/q3-03/evproj --limit 2 --json
```

| 调用 | `data.items` 条数 | `total` | `truncated` | `meta` |
|---|---:|---:|---|---|
| 默认 | **200** | **205** | **true** | `{total:205, truncated:true}` |
| `--limit 0` | **205** | 205 | **false** | `{total:205, truncated:false}` |
| `--limit 2` | **2** | 205 | true | `{total:205, truncated:true}` |

代码路径：`src/cli.mjs:1334-1355` 用 `evidenceFor` + `paginate(all,{limit})`，`src/core/page.mjs:16-19` 定义默认 200、`limit>0` 切片。测试 `test/evidence-pagination.test.mjs:22-39` 覆盖了 200/205/true、0 → 205 和 2 → 2。

**MCP**：`src/mcp/server.mjs:171-181` 的 `trellis_evidence_list` schema 含 `limit: { type:'integer', minimum:0, description:'Items to return; 0 for all (default 200).' }`。实际调用该 tool：

```text
argLimit=(omitted)  items=200 total=205 truncated=true
argLimit=2          items=2   total=205 truncated=true
```

---

## 4. 边界外的附见（不计入 G/H/I 判定）

`task answer` 的人类输出会打印 `T-001 is undefined`（`src/cli.mjs:1204` 读 `data.task.status`，但 `answerTask` 只返回 `task:{id: record.fromTask}`，见 `src/core/project.mjs:1721`）。`task answer` 的 JSON 也只有一个 `task.id`，没有状态。该形状在 v0.9.73 已存在；不属于本票 G/H/I，但它是用户可见输出，记录供父票据取舍。

---

## 5. 复现索引

| 结论 | 命令 / 文件 |
|---|---|
| 抽取脚本 | `node .scratch/quality-assessment/research/extract-contract.mjs`（输出 `/tmp/extract-r3.txt`） |
| docs 测试 4/4 | `node --test test/docs-consistency.test.mjs` |
| 残余 HELP Q-NNN | `src/cli.mjs:283` vs `src/cli.mjs:392`；实测 `task answer Q-001` → exit 3 `RECORD_UNKNOWN` |
| `record answer` 缺失 | `src/cli.mjs:170`、`:931`；`help record` 输出只列 list/show/add/resolve |
| SPEC next 文档 | `SPEC.md:432-434` |
| health 基线/比较 | `scripts/health-baseline.json`；`scripts/health.mjs:48-52,131-137`；`test/health-structure.test.mjs:23-27` |
| health 实验 | `/tmp/q3-03/repo`；日志 `/tmp/q3-03/health-A.out`、`/tmp/q3-03/health-B.out` |
| 33 dead exports | `node -e` 调 `analyze()` → 33；关掉 test/scripts → 42，差 9 |
| evidence 分页 | `/tmp/q3-03/evproj`；`/tmp/q3-03/ev-default.json`、`ev-all.json`、`ev-two.json` |
| MCP schema/行为 | `src/mcp/server.mjs:171-181`；直接调 `readTools` 中 `trellis_evidence_list` |
| 只读确认 | `git status --short` 只有 `?? .scratch/quality-round-3/` |
