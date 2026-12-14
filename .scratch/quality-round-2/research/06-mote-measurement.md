# 06 — mote 只读实测（第二轮）

Type: research
Status: answered
Scope: 只读。不写 `/Users/micoshowtime/Documents/mote`，不改 `/Users/micoshowtime/Documents/trellis`。唯一写入是 `/tmp/trellis-r2/` 下的测量装置与 mote 的副本。

- 仓库（被测 CLI）：`/Users/micoshowtime/Documents/trellis` @ `2d06c42`（v0.9.73，369 测试）
- 真项目：`/Users/micoshowtime/Documents/mote`（kinemo，library profile）
- 采样：2026-12-14 18:10–18:24（Asia/Shanghai）。**mote 是活的**：18:14:50 另一个 agent 认领了 4 个任务（todo 11→7、in_progress 0→4、板子 4,512,440→4,512,468 B）。本文所有数字取自 18:15 之后的稳定快照，18:22 复跑字节逐字相同。
- 机器：macOS，Node v26.5.0。W1 时段负载较低；W2（18:23）`load averages: 22.20 12.48 9.64`。

---

## 0. 结论先行

1. **mote 上的默认载荷（W1 第 2 次，字节两次完全一致）**：`status` 6,577 B、`status --json` 24,611 B、`next` 1,149 B、`next --json` 6,720 B、`task list` 50,704 B、`task list --json` 209,897 B、`record list` 53,963 B、`record list --json` 145,547 B。相对第一轮：`status --json` 56×↓、`next --json` 135×↓（这两个**不同口径**）；`task list --json` 29.5×↓、`record list --json` 3.6×↓（这两个同口径）。详见 §7。
2. **发布说明的两个数在 mote 上可复现**：旧形态 `task list --json --limit 0 --full` = 6,262,063 B（1,448 任务 → 4,324 B/行），说明写 6.19 MB@1,424 任务（4,347 B/行，差 0.5%）；旧形态 `record list --json --full --limit 0` = 531,227 B（318 条 → 1,670 B/条），说明写 524 KB@315 条（1,664 B/条，差 0.4%）。新形态 209,897 B = 210 KB、145,547 B = 146 KB，与说明逐字吻合。**第一轮 `07-recent-debt.md:266` 的"不可复现"可以撤回**，复现口令就是 `--limit 0 --full`。
3. **`next --json` 的结论通道（`records`）在 ready 分支上确实工作**，JSON 有 `{open, conclusions, openTotal}`，人类输出也打缩进的 `open R-xxx [gap]` / `settled R-xxx: <resolution>`（副本正控，§4.2）。
4. **但 mote 线上 6/6 空**：ready 集（T-1463/1464/1196/1084/1086/1447）与"被记录点名的 332 个任务"交集为空，`openTotal` 全 0。原因不是代码，是数据形状——记录点名的是 **done 的前序任务**，ready 的是「承接/剩余」任务（例：R-317 点 T-1441，承接它的 T-1447 没被点名）。
5. **真缺陷：in_progress 兜底分支不发 `records`**（`src/core/project.mjs:542–564`，对比 ready 分支 `:531`）。副本上把 6 个 ready 全 claim 后，`next` 返回 10 个 in_progress，**没有一个带 `records` 字段**；T-1455 明明被 open R-318 点名。⇒ 一旦 agent 认领完任务（正常流程），结论就消失。
6. **`record list --related` 可用**：按正文点名匹配，和核心 regex 逐条一致（T-1046：related 5 / from 0；T-1350：3/0；T-1314：3/1；T-971：3/1；T-1428：2/1）。覆盖率：`fromTask` 13/318 = **4.1%**，正文点名 281/318 = **88.4%**，`--from` 漏掉 273 条正文点名记录（85.8%）。
7. **`board stats`**：4,512,468 B / 1,448 行 / 最大行 20,893 B（line 344 = T-382）。列占比：**出处 49% + Acceptance 38.2% = 87.2%**；Title 5.1%、Verification 2.8%、Scope 2.5%、Role 0.3%、其余 ≤0.2%。两条 warning：BOARD_LARGE、ROW_TOO_LARGE。
8. **耗时的大头不是任务板，是 checks + docs**：`check --json` 单独 0.40 s CPU ≈ 整个 `status`（0.43 s）；`doc list --json` 0.20 s；1,448 行任务板解析 ~0.14 s。第一轮"status/next ≈ 20 ms/MB 板子"的模型在真项目上不成立（§3.3）。
9. **顺手发现 4 个缺陷**（不在票面，但与本轮 02/03/04 相关）：`status` 人类输出的 "records 0 open" 永远是 0（`src/cli.mjs:544` 读 `data.records`，`projectStatus` 从不返回）；in_progress 分支丢 `records`（第 5 条）；`task show` 与 `record list --from` 用窄通道（只认 `fromTask`），而 `next`/`task claim`/`record list --related` 用宽通道（正文点名也算）——**同一个 T-1428，`task show` 只看得到 1 条，`--related` 有 2 条**；`evidence list --json` 1,343,512 B / 2,041 条，无 `meta`、无分页——**mote 上当前最大的默认 JSON 载荷**（task list 默认的 6.4 倍、record list 默认的 9.2 倍、`status --json` 的 54.6 倍）。

---

## 1. 只读保证与方法

**只运行读命令**：`status`、`status --json`、`next`、`next --json`、`task list`、`record list`、`search`、`task show`、`record show`、`board stats`、`plan coverage`、`evidence list`、`lease status`、`brief`。

**先读代码确认没有写路径**：`saveState` 只在 mutate 分支调用（`src/cli.mjs` 里唯一一处是 `lease release`，`:1396`）；`appendAudit` 只跟着 `saveState` 走（`src/core/store.mjs:95–121`）；读命令不触发 lease reap。

**事后证据**：测量窗口 18:15:29–18:24 内，`.trellis/` 下 `find -newermt '2026-12-14 18:15:00'` **为空**；`state.json` / `audit.jsonl` / `leases.json` / `docs/TASKS.md` 的 mtime 都是 **18:14:50**（并发 agent 的写，早于我的测量窗口），`records.jsonl` 停在 13:07:35。

**两次取第二次（W1）**：25 个读命令（外加 `node -e ''` 地板）各跑 2 次、stdout 写 pipe，取第 2 次；两次字节 **完全一致**。wall 除冷缓存/抖动外差值多在 3–15%（`evidence list` 首跑 395→139 ms、`search --json` 141→203 ms 是明显的冷读与抖动）。窗口 18:15:29–18:16:57。

**另一组 3 次 CPU（W2）**：同一批命令各跑 3 次，`/usr/bin/time -p` 取 user+sys 的最小值。原因见 §3.2：18:23 系统负载升到 22，wall 不可比。

**副本正控**：`cp -R mote/.trellis /tmp/trellis-r2/mote-copy{,2}`，只在副本上 `record add` / `task claim`，用来验证 `next` 的 `records` 通道与兜底分支。**mote 本体一个字节没写**（§1 证据）。

---

## 2. 体积（W1，第 2 次；两次字节相同）

| 命令 | stdout | wall(ms) | 备注 |
|---|---:|---:|---|
| `status` | 6,577 B | 369.0 | 19 条 attention、Next 6 行 |
| `status --json` | 24,611 B | 412.5 | 无 `meta`；`attentionTotal` 19、未截断 |
| `next` | 1,149 B | 419.4 | 6 个 ready |
| `next --json` | 6,720 B | 497.6 | `tasksTotal` 6、`truncated` false |
| `task list` | 50,704 B | 133.1 | `(200 of 1448; …)` |
| `task list --json` | 209,897 B | 143.3 | `total` 1448、`truncated` true、200 卡 |
| `task list --json --limit 0` | 1,333,180 B | 158.4 | 1,448 卡（仍无 acceptance） |
| `task list --json --full` | 1,337,200 B | 149.8 | 200 行完整字段 |
| `task list --json --limit 0 --full` | **6,262,063 B** | 143 | **旧形态**（对照 6.19 MB） |
| `record list` | 53,963 B | 72.9 | `(200 of 318; …)` |
| `record list --json` | 145,547 B | 80.2 | `meta.total` 318、`truncated` true |
| `record list --json --limit 0` | 235,906 B | 58.7 | 318 卡（正文仍截断到 160 字） |
| `record list --json --full` | 313,398 B | 61.4 | 200 条完整正文 |
| `record list --json --full --limit 0` | **531,227 B** | ≤100 | **旧形态**（对照 524 KB） |
| `search provisioning` | 496 B | 139.2 | 2 命中（R-312 记录、T-915 任务） |
| `search provisioning --json` | 2,884 B | 203.1 | 每命中带正文 |
| `task show T-1428` | 1,393 B | 159.5 | 只带 1 条（R-312，fromTask）；正文点名的 R-315 不在 |
| `task show T-1428 --json` | 2,374 B | 117.7 | `records` 数组长度 1 |
| `task show T-1428 --context --json` | 3,047 B | — | 加了 read/leases，`records` 仍是 1 |
| `task show T-1314` | 1,907 B | 108.8 | 3 条记录 |
| `task show T-1314 --json` | 2,941 B | 110.6 | |
| `task show T-1046 --json` | 1,576 B | 105.0 | 5 条记录 |
| `task show T-1350 --json` | 1,878 B | 108.4 | 3 条记录 |
| `record show R-312 --json` | 750 B | 67.5 | |
| `board stats` | 350 B | 96.8 | |
| `board stats --json` | 1,575 B | 103.8 | |
| `plan coverage --json` | 64,571 B | 113.1 | |
| `evidence list --json` | **1,343,512 B** | 138.7 | 2,041 条，无 meta/分页 |
| `lease status --json` | 1,481 B | 46.7 | 4 个 held |
| `brief --json` | 5,147 B | 308.5 | |
| `node -e ''`（地板） | 0 B | 25.4 | Node 启动 |

单位成本：task 卡 1,049 B/行（209,897/200），完整行 4,324 B/行（6,262,063/1,448）；record 卡 728 B/条（145,547/200），完整记录 1,670 B/条（531,227/318）；`next` 1,120 B/ready 任务（6,720/6，records 为空）。

---

## 3. 耗时

### 3.1 W2：3 次取 CPU 最小值（18:23–18:24，load 22）

| 命令 | CPU s | wall s（min–max） |
|---|---:|---:|
| `status` | 0.43 | 1.62–2.21 |
| `status --json` | 0.38 | 1.11–2.04 |
| `next` | 0.54 | 0.92–1.44 |
| `next --json` | 0.53 | 0.95–1.25 |
| `task list --json` | 0.17 | 0.27–0.76 |
| `record list --json` | 0.08 | 0.09–0.12 |
| `search provisioning` | 0.22 | 0.20–0.27 |
| `task show T-1314` | 0.17 | 0.17–0.19 |
| `board stats` | 0.10 | 0.10–0.14 |
| `record list --related T-1046 --json` | 0.05 | 0.05–0.06 |
| `brief --json` | 0.42 | 0.41–0.54 |
| `plan coverage --json` | 0.16 | 0.15–0.32 |

### 3.2 为什么同时给 W1 wall 和 W2 CPU

W1（18:15）`status` 的 wall 是 369 ms，而 W2（18:23）同一命令的 CPU 就有 0.43 s——**不是数据变了，是负载变了**（load 22 vs 低负载）。同一窗口内 CPU 三次重复的极差 ≤ 10%，比 wall 稳定；但负载下 CPU 也偏高（缓存争用），因此 W2 的 CPU 应读作**上界**，W1 的 wall 读作**安静机器参考值**。跨轮比较只用 CPU / 字节，不用 wall。

### 3.3 成本归因：真项目的钱花在 checks 和 docs，不在任务板

同一时段另跑一批（18:24，与 §3.1 是不同批次，重复间差 ≤10%）的最小 CPU：

| 命令 | CPU s | 输出 |
|---|---:|---:|
| `check --json` | 0.40 | 22,534 B |
| `status --json` | 0.37 | 24,611 B |
| `next --json` | 0.49 | 6,720 B |
| `doc list --json` | 0.20 | 4,614 B |
| `task list --json --limit 0` | 0.14 | 1,333,180 B |
| `record list --json` | 0.05 | 145,547 B |
| `evidence list --json` | 0.14 | 1,343,512 B |

`check` 一项就吃掉 `status` 的全部 CPU；`docs/` 目录 4.8 MB、`evidence/` 5.2 MB、1,378 个 `.trellis` 文件——第一轮在合成板上拟合出的"status/next ≈ 20 ms/MB 任务板"在真项目上不成立：4.5 MB 板子按该斜率只该 90 ms（+25 ms 地板），实测 0.37–0.53 s CPU。**第一轮的斜率是"板子相关项"，不是"status 的全部成本"**，报告里应把 docs/checks 单列。

---

## 4. `next` 是否把结论带出来

### 4.1 mote 实况：0/6

`next --json`（6,720 B）的每个 task 都有 `records` 字段，但：

| ready task | records.open | records.conclusions | openTotal |
|---|---:|---:|---:|
| T-1463 / T-1464 / T-1196 / T-1084 / T-1086 / T-1447 | 0 | 0 | 0 |

交叉核对（用 `--full --limit 0` 的 318 条全量记录离线复算 `namesTask`，再与 CLI 结果逐条对齐）：6 个 ready 任务**没有任何一条记录在正文或 fromTask 里点名**。全板 7 条 open 记录点名的任务：T-994/995/1273/1283/1438/1432/1437/1433/1416/1435/1436/1441/1453/1451/1452/1223（全部 done），只有 R-318 点到 T-1455（in_progress）。ready 集与记录集不相交是**数据形状**，不是字段缺失。

反面证据（承接口径）：R-317 说「iOS 系统级内存压力路径未验（T-1441 之后…）」，承接它的 T-1447 标题写着「R-317 承接」，但 R-317 正文只点名 T-1441 —— 于是 T-1447 ready 时，结论带不过来。

### 4.2 副本正控：ready 分支的通道是真的

在 mote 副本（`/tmp/trellis-r2/mote-copy2`）上：

1. 加一条 open gap，正文点名 T-1447（不加 `--from`，纯正文）→ `next --json` 的 T-1447 出现 `records.open = [{id:"R-319", kind:"gap", text, status:"open"}]`，`openTotal` 1；人类 `next` 打 `      open R-319 [gap] …`。
2. 加一条 decision 点名 T-1086 并 `record resolve --follow-up none` → `records.conclusions = [{id:"R-320", text, resolution}]`；人类 `next` 打 `      settled R-320: R2 probe conclusion: resolved for surfacing test`。

⇒ JSON 与人类两条路径都能带出 open 与 settled，**功能在**；mote 线上没有可带的东西。

### 4.3 兜底分支不发 `records`（真缺陷）

同一副本把 6 个 ready 全部 claim（T-1463 coordinator、T-1196 architect、其余 executor）后，`next` 落入 in_progress 分支：

- `kind: tasks`、`note: in progress`、`tasksTotal: 10`、10 个 task 里 **`records` 字段整个不存在**；
- T-1455（被 open R-318 点名，`record list --related T-1455` = 1 条）什么都不显示；
- 人类输出也只打标题，没有 `open`/`settled` 行。

代码位置：ready 分支在 `src/core/project.mjs:513–540`（`recordRefsForTask` + `records:` 在 `:531`）；in_progress 分支 `:542–564` 的 task 映射**没有 records 键**。这不是"数据没有"，是这一支漏了。

### 4.4 `next` 里的记录正文不截断

在副本上加一条 3,634 B（1,451 字符）的记录点名 T-1447：`next --json` 从 6,720 B → 10,508 B（+3,788 B），ref 里是全文（1,458 字符）。`record list` 的卡会截到 160 字（`textTruncated` true），`next` 不截。上界 = 10 任务 ×（3 open + 3 conclusions）× 记录全长；mote 现有 open 记录最长是 R-318（531 字 / 1,033 B UTF-8），最坏 60 × 1,033 ≈ 62 KB，不是灾难，但**没有上限**。

---

## 5. `record list`：meta、fromTask 覆盖率、`--related`

- `record list --json`：`meta.total` **318**、`meta.truncated` true、200 条卡、正文截 160 字。`meta.total` 是**过滤后的总数**（`--related T-1046` 时 meta.total = 5），不是板子总数。
- 覆盖率（318 条全量）：

| 指标 | 数量 | 占比 |
|---|---:|---:|
| `fromTask` 非空 | 13 | **4.1%** |
| 正文点名 T-#### | 281 | **88.4%** |
| 两通道都有 | 8 | 2.5% |
| 仅正文（`--from` 找不到） | 273 | 85.8% |
| 仅 fromTask（正文不回声） | 5 | 1.6% |
| 被点名的不同任务 | 332 | — |
| fromTask 的不同任务 | 9 | — |

`status --json` 的 `health.records` 自己就报了这组数：`{total:318, open:7, fromTask:13, linkable:281, fromTaskCoverage:4}`（`fromTaskCoverage` 是百分数整数）。第一轮 `records.mjs` 注释里的"292/309 点名、12 带 fromTask"仍然成立（mote 现在是 281/318 点名、13 条 fromTask）。

- `--related` 验证（全部与离线复算的 id 逐条一致）：

| 任务 | `--related` | `--from` | related 命中 |
|---|---:|---:|---|
| T-1314 | 3 | 1 | R-235、R-236、R-261 |
| T-1046 | 5 | **0** | R-089、R-091、R-093、R-096、R-097 |
| T-1350 | 3 | **0** | R-265、R-267、R-268 |
| T-971 | 3 | 1 | R-001、R-026、R-088 |
| T-1428 | 2 | 1 | R-312（open，fromTask）、R-315（正文） |

⇒ `--related` 是**并集**通道（`src/core/records.mjs:77–84`：先看 `fromTask`，再跑正文 regex），这才是 agent 该用的；`--from` 只认显式字段，会漏 85.8%。

### 5.1 同一个任务，四个入口、两种口径

| 入口 | 匹配方式 | T-1428 的结果 |
|---|---|---:|
| `next --json` → `records` | 宽（`namesTask`，`recordRefsForTask`） | 2（把它构造为 ready 时） |
| `task claim` → `work.records` | 宽（`recordRefsForTask`，`project.mjs:1174`） | 2 |
| `record list --related T` | 宽（`namesTask`） | **2**（R-312、R-315） |
| `task show T` / `--context` | **窄**（`listRecords {fromTask}`，`project.mjs:1518`） | **1**（R-312） |
| `record list --from T` | 窄（`fromTask` 精确） | 1 |

这不是理论差异：T-1428 的 R-315 是一条已解决的结论，正文点名 T-1428、`fromTask` 为空，于是 `task show T-1428` 与 `--context` 都看不到它（实测 `records` 数组长度 1）；而在副本上 `task claim T-1447` 的 `work.records.open` 能带出正文点名的 R-319（宽通道）。**agent 在 claim 时看到结论、事后 `task show` 又看不到**——同一个任务的"结论"取决于你问哪条命令。

---

## 6. `board stats`

`.trellis/docs/TASKS.md`：**4,512,468 B / 1,448 行 / 最大行 20,893 B（line 344）**。

| 列 | 字节 | 占比 |
|---|---:|---:|
| 出处 | 2,210,841 | **49%** |
| Acceptance | 1,725,885 | **38.2%** |
| Title | 227,998 | 5.1% |
| Verification | 124,134 | 2.8% |
| Scope | 111,670 | 2.5% |
| Role | 11,747 | 0.3% |
| ID | 7,707 | 0.2% |
| Priority | 7,297 | 0.2% |
| Depends on | 7,150 | 0.2% |
| Status | 5,984 | 0.1% |
| Milestone | 2,896 | 0.1% |
| source | 136 | 0% |

- 最大行 line 344 = **T-382**（done，P2 tie 规则）。20,893 B 是 board stats 口径（trim 后各 cell 字节之和）；整行 20,929 B（多出的 36 B 是 12 根 `|` 与列间距）。
- warnings：`BOARD_LARGE`（4,512,468 > 1,048,576）、`ROW_TOO_LARGE`（20,893）。
- 状态分布：done 1,396 / canceled 41 / todo 7 / in_progress 4；priority：medium 781 / high 610 / low 57；带 parent 0、带 source 8。
- **两张卡片的体积几乎全由"出处"和 Acceptance 决定（87.2%）**；task list 卡的 1,049 B/行 里，Title 本身在 mote 上常常就是整段判决（最大行就是 Title+出处），所以绝对字节取决于行内容，不能当固定预算。

---

## 7. 与第一轮对照

票面给的四个数混了**两个来源**，必须先拆开：

- `status 1.39 MB`、`next 905 KB`：来自第一轮 `04-performance-scaling.md:152` 的**合成执行态板**（1,400 任务、260 个 ready），不是 mote。
- `task list 6.19 MB→210 KB`、`record list 524 KB→146 KB`：来自 **CHANGELOG 0.9.60/0.9.61**（1,424 任务 / 315 条记录），第一轮 `07-recent-debt.md:266` 明确说仓库里没有对应 fixture、不可复现。

本轮 mote 实测：

| 指标 | 第一轮（v0.9.62 合成板） | 发布说明 | 本轮 mote | 对照 |
|---|---:|---:|---:|---|
| `status --json` | 1,386,169 B | — | 24,611 B | 56×↓，**不同口径**（260 ready vs 6；无 257 条 attention） |
| `next --json` | 905,367 B | — | 6,720 B | 135×↓，**不同口径**（260 ready vs 6；cap 10 未受压） |
| `task list --json` | 153,303 B @1,400 | 6.19 MB → 210 KB @1,424 | 209,897 B @1,448 | 相对 6.19 MB **29.5×↓**；相对第一轮合成板 153 KB，mote 更大（行内容长） |
| `record list --json` | 85,464 B @315 | 524 KB → 146 KB @315 | 145,547 B @318 | 相对 524 KB **3.6×↓**；新形态与 146 KB 逐字吻合 |
| 旧形态（`--limit 0 --full`） | — | 6.19 MB / 524 KB | **6,262,063 B / 531,227 B** | 0.5% / 0.4%，可复现 |

三条结论：

1. **6.19 MB / 524 KB 这两个"不可复现"的数现在可复现**，前提是用 `--limit 0 --full`（task）和 `--full --limit 0`（record）恢复旧形态，且在 1,448 任务 / 318 条记录的真实板上。差异 0.4–0.5% 来自行内容不同，量级完全对得上。
2. **新形态 210 KB / 146 KB 是逐字吻合的**（209,897 / 145,547 十进制 KB），不是近似。
3. **status 与 next 的两轮数字不能直接比**：第一轮是 260 ready 的合成执行态，mote 只有 6 个 ready 且默认 cap 10。要验证 cap 的载荷上界，需要在有 ≥10 个 ready 的板上测（mote 只读做不到，见 §9）。

`next` 的上界（读代码）：10 任务 ×（Acceptance + 3 open + 3 conclusions）+ attention。在 mote 上 1,120 B/ready 任务；第一轮合成板是 3,271 B/ready（因为每条 Acceptance 3.27 KB）。

---

## 8. 顺手发现的四个缺陷

### 8.1 `status` 人类输出永远说 "records 0 open"

```
Tasks:   1448 total | todo 7 | in_progress 4 | done 1396 | records 0 open   ← 人类
health.records: {"total":318,"open":7,...}                                  ← 同一份 JSON
```

`src/cli.mjs:544` 读 `data.records?.open ?? 0`，而 `projectStatus()` 的返回（`src/core/project.mjs:682–700`）根本没有 `records` 键；真正的数在 `data.health.records.open`。`records:` 只在 `projectReport()` 里出现（`src/core/project.mjs:824`、`:914`）。后果：agent 开局读人类 `status`，会得到"0 条 open 记录"的假结论——**这正是本轮主题里"一条不可能失败的规则"**。修法一行：改成 `data.health?.records?.open ?? 0`，并加一条负数测试（有 open 记录时断言非 0）。

### 8.2 `next` 的 in_progress 兜底分支丢 `records`

见 §4.3。修法：把 `src/core/project.mjs:513–516` 的 ledger + `recordRefsForTask` 提成 helper，两个分支共用；加负控：ready 全被认领后 `next --json` 仍能带出 open 记录。

### 8.3 `evidence list --json` 1.34 MB，无分页

mote 上 2,041 条 evidence（`.trellis/evidence/` 1,317 个文件），`evidence list --json` = **1,343,512 B**，envelope 只有 `{ok, command, data:{items}}`，**没有 `meta.total`、没有 `page`、没有 truncation**。它现在是 mote 上最大的默认 JSON 载荷（`task list` 默认的 6.4 倍、`record list` 默认的 9.2 倍、`status --json` 的 54.6 倍）。第一轮把 `task list`/`record list` 都分页了，evidence 是同类里唯一漏掉的；agent 只要问一次"证据有哪些"，1.34 MB 直接进上下文。建议与 0.9.60/61 同一处方：卡片 + 200 页 + `meta`，`--full`/`--limit 0` 恢复旧形。

### 8.4 `task show` 用窄通道，与 `next`/`claim`/`--related` 不一致

`taskShow()` 在 `src/core/project.mjs:1518` 用 `listRecords(root, { fromTask: taskId })`，只认显式 `fromTask`；而 `next`（`:516`）、`task claim`（`:1174`）、`record list --related` 都用宽通道 `namesTask`。实测：T-1428 的 `--related` 有 2 条（R-312 + 正文点名的 R-315），`task show` 与 `--context` 都只有 1 条（R-312）；`task claim` 在副本上却能带出正文点名的 R-319。结合 4.1% 的 `fromTask` 覆盖率，等于 **`task show` 默认漏掉 85.8% 的相关记录**。修法：`taskShow` 改用 `recordRefsForTask`（或 `listRecords {related: taskId}`）并保留 `fromTask` 语义的说明；负控：`fromTask` 为空、正文点名一条记录，断言 `task show` 能看到它。

（附注，不算缺陷：`status --json` 的 attention 带全文、未截断，mote 19 条占 6,478 B / 24,611 B = 26%。在"open 记录少而长"的板子上这是第一轮 451 KB 那项的同类放大器，只是 mote 现在只有 7 条 open。）

---

## 9. 局限与推翻条件

1. **mote 是活的**。18:14:50 有并发写（4 个 lease、todo 11→7、in_progress 0→4、板子 +28 B）。本文数字是 18:15 之后的快照，18:22 复跑字节完全相同；若再有人认领，`next` 的 ready 集会变，但字节量级不受影响。
2. **cap 10 没受压**。mote 只有 6 个 ready，`NEXT_TASK_CAP = 10`（`src/core/project.mjs:714`）的上界没测到；要推翻"next 现在有界"需要一张 ≥10 ready 的板子（只读 mote 做不到，mote 副本可以造任务，但那就不再是 mote 数据）。
3. **wall 时间受负载支配**。load 22 时 `status` wall 1.6–2.2 s，低负载 369 ms，差 5×。本文的耗时结论建立在 CPU 上，不是 wall；把 W1 wall 当"典型机器"、W2 CPU 当"上界"。
4. **副本正控只证明机制，不代表 mote 数据**。§4.2/4.3/4.4 的写都在 `/tmp/trellis-r2/mote-copy*`；mote 本体未写（§1 证据）。
5. **未测 MCP 面**。MCP 工具与 CLI 共享 core（`src/mcp/`），但 `trellis_record_list`/`trellis_task_list`/`trellis_next` 的 envelope 未逐个跑；本轮结论只对 CLI 成立。
6. **字节数是 macOS/Node v26.5.0、`JSON.stringify(x,null,2)` 的结果**；minified 会小 ~30%，跨 Node 版本可能因浮点/排序稳定而微变，但量级不变。

---

## 10. 复现命令

```bash
CLI=/Users/micoshowtime/Documents/trellis/bin/trellis.mjs
DIR=/Users/micoshowtime/Documents/mote

# 体积（跑两次取第二次）
node "$CLI" status        --dir "$DIR"        | wc -c   # 6577
node "$CLI" status        --dir "$DIR" --json | wc -c   # 24611
node "$CLI" next          --dir "$DIR" --json | wc -c   # 6720
node "$CLI" task   list   --dir "$DIR" --json | wc -c   # 209897
node "$CLI" record list   --dir "$DIR" --json | wc -c   # 145547
node "$CLI" board  stats  --dir "$DIR" --json | wc -c   # 1575

# 旧形态（发布说明的两个数）
node "$CLI" task   list --dir "$DIR" --json --limit 0 --full | wc -c  # 6262063
node "$CLI" record list --dir "$DIR" --json --full --limit 0 | wc -c  # 531227

# 记录通道
node "$CLI" record list --dir "$DIR" --related T-1046 --json --limit 0   # meta.total 5
node "$CLI" next --dir "$DIR" --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).data;for(const t of d.tasks)console.log(t.id,t.records.open.length,t.records.conclusions.length,t.records.openTotal)})'

# 窄 vs 宽通道
node "$CLI" task show T-1428 --dir "$DIR" --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log("task show records:",JSON.parse(s).data.records.length))'
node "$CLI" record list --dir "$DIR" --related T-1428 --json --limit 0 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log("related total:",JSON.parse(s).meta.total))'

# 归因
node "$CLI" check     --dir "$DIR" --json | wc -c   # 22534 / ~0.40 s CPU
node "$CLI" doc list  --dir "$DIR" --json | wc -c   # 4614  / ~0.20 s CPU

# 只读自证
find "$DIR/.trellis" -newermt '2026-12-14 18:15:00' -print   # 空
```

副本正控（只在 /tmp 写）：

```bash
cp -R "$DIR/.trellis" /tmp/mote-copy/.trellis
node "$CLI" record add --kind gap --text 'T-1447 probe' --by human:probe --dir /tmp/mote-copy
node "$CLI" next --dir /tmp/mote-copy --json          # T-1447.records.open = [R-319]
# 把 6 个 ready 全 claim（按各自角色）：T-1463 coordinator、T-1196 architect、其余 executor
node "$CLI" task claim T-1463 --by coordinator:probe --dir /tmp/mote-copy
node "$CLI" task claim T-1196 --by architect:probe   --dir /tmp/mote-copy
for T in T-1464 T-1084 T-1086 T-1447; do node "$CLI" task claim $T --by executor:probe --dir /tmp/mote-copy; done
node "$CLI" next --dir /tmp/mote-copy --json          # 10 个 in_progress，全部无 records 键
```

---

## 引用

- `.scratch/quality-assessment/research/04-performance-scaling.md` §2.4、§3.1、§4（第一轮 1.39 MB / 905 KB / 153 KB / 85 KB 的口径与合成板）
- `.scratch/quality-assessment/research/07-recent-debt.md:266`（"6.19 MB→210 KB / 524 KB→146 KB 不可复现"的原判据）
- `CHANGELOG.md` 0.9.60 / 0.9.61（发布说明原文：1,424 任务板 6.19 MB→210 KB；315 记录板 524 KB→146 KB）
- `src/core/project.mjs:513–540`（ready 分支带 records）、`:542–564`（in_progress 分支不带）、`:645–700`（`projectStatus` 返回无 records）、`:714`（`NEXT_TASK_CAP = 10`）、`:824/914`（`projectReport` 才有 records）、`:1174`（claim 用宽通道）、`:1518`（`taskShow` 用窄通道）
- `src/core/records.mjs:77–84`（`namesTask`：fromTask 或正文）、`:177–190`（`recordRefsForTask`，open/conclusions 各 3 条）
- `src/core/page.mjs:8`（`PAGE_LIMIT = 200`）、`:48–62`（`recordCard` 截 160 字）
- `src/cli.mjs:544`（`printStatus` 读 `data.records?.open`，永远 0）、`:892–900`（`record list` 的过滤与 meta）
- `src/core/store.mjs:95–121`（只有 `saveState` 会 flush audit；读命令不写）
- mote `.trellis/docs/TASKS.md`（4,512,468 B / 1,448 行 / line 344 = T-382）、`.trellis/state.json`（状态分布）、`.trellis/records.jsonl`（318 条）
