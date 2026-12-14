# 11 — 读命令的重复解析成本：一次复用、内容哈希，还是惰性 digest

调研日期：2026-12-12。版本：Trellis 0.9.47。方法：只读检视源码 + 在 **mote 的 `.trellis/`** 上只读实测（不修改 mote，不修改仓库其他文件，不跑测试）；另在 `/tmp` 副本上做一次针对失效条件的对照实验。外部结论只引一手来源（官方文档 / 上游仓库），每条带 URL；本地结论给 `文件:行` 或实测数字。置信度只针对"该不该这么做"，并逐条给推翻条件。

测量快照：`TASKS.md` **4,416,373 B**，本轮解析出 **1,412** 个任务（票据记 1,411；板子在测量期间仍在增长，见 03 号报告同款提醒）。`state.json` 264,830 B，已批 gate 4 个（G0–G3），G4 为 **waived**，`taskGates` 68 条。

---

## 0. 结论先行

1. **主因不是"parseTasks 被调了 16 次"，是 `gateChanges` 被调了 5 次。** 一次 `status` 共 **99 次 `readFile`**，其中 `TASKS.md` 13 次（12 次是解析）、`ROADMAP.md` 24 次、`RESEARCH.md` 11 次（425 KB × 11 = 4.7 MB）。解析只占这 99 次里的 12 次，其余 87 次是**同样冗余的工件重读**。只修 `parseTasks` 会留下另外 87 次。→ §1.2
2. **解析次数有闭式公式：`parses = 2 + 10·N`**，N = 既 passed 又依赖 TASKS 的 gate 数（`gateChanges` 5 个触发点 × 每点 current+legacy 2 份）。mote 现在 N=1 → 12 次；G3+G4 都 passed 时 N=2 → 22 次（与 03 号报告的 23 次总读一致，其中 1 次是工件读）；G6 也 passed 时 N=3 → **32 次 ≈ 1.15 s 纯解析**。**这个成本随审批进度变差**，不是稳定的常数。→ §1.3
3. **选"一次解析多处复用"，但复用单元是 `gateChanges`，不是 `parseTasks`。** 以显式参数把一次 `gateChanges` 的结果传给 `runChecks` / `projectStatus` / `computeNext` —— **这是传值，不是缓存**，天然没有失效问题。→ D1
4. **唯一需要缓存的只有 `parseTasks`，键必须是全文 sha256，且这个缓存已经在仓库里存在同款实现**（`evidence.mjs:79-86` 用刚读到的 `text` 的 sha256 当 shard 缓存键）。读一遍 4.41 MB + sha256 只要 **1.92 ms**，是解析（35.8 ms）的 **5.4%**——所以**没有任何理由用 mtime/size 这类启发式**。→ D2、§3.1
5. **mtime 在两个方向上都不成立**：作为"有效性证明"会读陈旧 digest（我构造了 size 与 mtimeMs 完全相同、内容不同、解析结果不同的文件，见 §3.1 实验）；作为"失效信号"又会在 `git checkout` / `cp -p` 后过度重算（Bazel 官方文档明说"同步到旧版本会让 mtime 变小"）。内容哈希没有这两个毛病：切分支回到相同内容时 digest 不变，缓存**仍然有效**。→ §3
6. **与压缩板子：两者作用在不同项上，可以叠加，但去重是更大的杠杆，且压缩的边际收益在去重后塌缩。** 去重把整表解析从 `12 × 35.8 ms` 变成 **1 次真解析 + 11 次哈希查表**（430 → 57 ms，解析项 7.6×；整条命令 580 → ~150 ms，3.9×），压缩把 `35.8 ms` 变成 `5.3–11 ms`（3.3–6×）；先做去重后压缩只剩 ~20–25% 的边际收益，而压缩会让 digest 不再覆盖散文（守卫面缩小）+ 一次性 drift。**先去重。** → §4、D4

---

## 1. 成本结构：一次 `status` 到底读了什么

### 1.1 测量装置

- `node --import /tmp/fs-count.mjs bin/trellis.mjs status --dir /Users/micoshowtime/Documents/mote --json`：替换 `node:fs/promises` 的 `readFile`，按路径计数，并用 `new Error().stack` 归因到调用点。**只读**——`projectStatus` 路径上没有 `saveState`/`writeText`/`appendAudit`（`src/core/project.mjs:583-640` 内无写调用），所以可以放心在 mote 上跑。
- 单函数计时用 `process.hrtime.bigint()`，取 3–5 次中位数。
- 冷启动对照：`/usr/bin/time -p` 连跑 3 次 `status --json`，real = 0.57 / 0.60 / 0.58 s，与票据的 0.65 s 同量级（本轮机器更空）。

### 1.2 一次 `status` 的完整账单

| 指标 | 实测值 |
|---|---|
| `readFile` 总次数 | **99** |
| `TASKS.md` 读入次数 | **13**（12 次 `parseTasks` + 1 次 `checkArtifact` 当工件读） |
| 其中来自 `gateDigest` | **10** |
| `gateChanges` 执行次数 | **5** |
| `ROADMAP.md` 读入次数 | **24**（66 KB/次） |
| `RESEARCH.md` 读入次数 | **11**（425 KB/次 = 4.7 MB） |
| 其余工件 | PROJECT 11、ARCHITECTURE 11、VERIFICATION 11、ADR 10、state 2、leases 2 |

五个 `gateChanges` 触发点（源码可核对）：`project.mjs:228`、`:239`（`runChecks` 里的 drift + stale）、`:486`（`computeNext` 的 stale）、`:604`、`:605`（`projectStatus` 的 stale + drift）。`docs.mjs:26`、`gates.mjs:379` 是另外两条路径，本命令未触发。

`gateChanges`（`gates.mjs:144-168`）对每个 `status === 'passed'` 且有 digest 的 gate 各算 **两份** digest：

```js
const current  = await gateDigest(root, gateId);
const previous = await gateDigest(root, gateId, { legacy: true });  // 每次都算
```

而 `gateDigest` 对 `TASKS` 走的是 `parseTasks`（`gates.mjs:64`）。**这就是全部重复的来源：5 × 2 = 10 次解析；连同 `projectStatus` 与 `runChecks` 两条直调，12 次解析里 11 次是多余的。**

### 1.3 闭式公式：`parses = 2 + 10·N`

N = 既 passed、且 `GATE_DEPENDENCIES` 里有 `TASKS` 的 gate 数（G3、G4、G6）。

| 状态 | N | 解析次数 | 纯解析耗时 @35.8 ms | 与 03 号报告的读数 |
|---|---|---|---|---|
| 只有 G3 passed（mote 现状，G4 waived 被跳过） | 1 | **12** | 430 ms | 13 次整表读 ✓ |
| G3 + G4 passed | 2 | **22** | 788 ms | 23 次整表读 ✓ |
| G3 + G4 + G6 passed | 3 | **32** | 1,145 ms | — |

注意两件事：

- **票据里的"约 16 次"是状态相关的中间值，不是常数。** 任何引用这个数的地方都应该改成公式。
- **`waived` 的 gate 被 `gateChanges` 整个跳过**（`gates.mjs:149` 要求 `gate.status === 'passed'`），所以 mote 的 G4 既不贡献成本、也**永远不会因为板子变化而被判 stale**。这是另一个问题（附录 B），但解释了为什么现状是 N=1 而不是 2。

### 1.4 单次成本分解：解析是大头，但不是全部

| 操作 | 中位耗时 | 说明 |
|---|---|---|
| `parseTasks`（4.41 MB / 1,412 行） | **35.8 ms** | 票据为 38.9 ms，同量级 |
| `gateDigest(G3)`（含一次解析 + 投影 + 两次 sha256） | **41.5–44.0 ms** | 比解析多 ~6–8 ms |
| `gateChanges`（一次完整，5 个 gate） | **81.7 ms** | 2 × `gateDigest(TASKS)` + 廉价 gate |
| `gateDigest(G0/G1/G2)` | 0.2 / 2.6 / 0.4 ms | 非 TASKS 依赖 |
| 读 4.41 MB（`readFile`，Buffer） | **0.56 ms** | 页缓存热态，~7.9 GB/s |
| 全文 sha256（4.41 MB） | **1.36 ms** | ~3.2 GB/s（SHA-NI） |
| **读 + 哈希合计** | **1.92 ms** | = 解析的 **5.4%** |

`gateDigest` 里解析之外的那 6–8 ms 是：把 1,412 行投影成 JSON（**2.28 MB 字符串**，每次重新 `JSON.stringify`）、按 id 排序（`localeCompare` × 1,412）、再对 2.28 MB 和 0.26 MB 各做一次 sha256。**这 2.28 MB 的字符串化每命令要发生 10 次（22.8 MB 分配）**，也是 D1 要一并消除的东西。

解析后的板子在堆上占 **3.2 MB**——这是"能不能常驻内存"的判据：常驻完全可行，但见 §2.2 的进程寿命问题。

---

## 2. 三种机制，逐个判定

### 2.1 一次解析多处复用 —— **采用，但复用单元是 `gateChanges`**

关键判断：**重复的最小单元不是 `parseTasks`，而是 `gateChanges`。** 修 `parseTasks` 的 memo 只能消掉 12 次解析里的 11 次，剩下的 `ROADMAP` 24 次、`RESEARCH` 11 次照旧。修 `gateChanges` 一次性把它们全消掉。

落地形态（不改语义、不加文件、不加锁）：

- `gateChanges(root, state)` 在**整条命令里只算一次**，把结果作为参数传给需要它的地方。`runChecks` 目前内部自己算（`:228`、`:239`），`projectStatus` 又算一遍（`:604`、`:605`），`computeNext` 再算一遍（`:486`）——三个入口共用一份结果。
- **这是传值，不是缓存**：值在请求内创建、在请求内丢弃，没有"失效"这个概念，也就不需要 mtime、不需要哈希、不需要失效规则。
- 前提已核实：`projectStatus` 路径只读不写（§1.1）。写命令（`gate approve`、`task add`）必须先读后写，读阶段结束后才 `saveState`，所以按读阶段取值是安全的。

预估（模型，未实现）：580 ms → **~215 ms**（只做 D1，工件重读按原样计入）。

### 2.2 按内容哈希缓存 —— **只在进程比文件活得久时才需要**

`status` 是一个 CLI 进程一条命令，请求级传递就够了。**但 MCP server 不是**：`src/mcp/server.mjs:69` 的 `projectStatus` 是每个工具调用跑一次，进程活到客户端断开。这期间人可能手改 `TASKS.md`（本票据的硬约束就是"状态文件可能被用户手工编辑"）。

所以两类宿主需要不同的键：

| 宿主 | 请求边界 | 正确做法 | 为什么 |
|---|---|---|---|
| CLI（`bin/trellis.mjs`） | 进程 = 一条命令 | 传值 / 路径键 memo | 请求内文件不会变 |
| MCP（`src/mcp/server.mjs`） | 一次工具调用 | **内容 hash 键** | 两次调用之间文件会变 |

而内容 hash 键的实现代价几乎为零，因为**仓库里已经有同款**（`src/core/evidence.mjs:79-86`）：

```js
const digest = crypto.createHash('sha256').update(text).digest('hex');
const cached = shardCache.get(file);
if (cached?.digest === digest) return cached.events;   // 内容相同才复用解析结果
```

同一个形状套到 `parseTasks`（`tasks.mjs:70-75`）上：读字节 → sha256 → Map 命中就复用 `{tasks, error}`，不命中就解析并写回。收益 = `1 - 1.92/35.8` ≈ **94.7%** 的解析成本，且**键与内容一一对应，不存在"陈旧"这个失败模式**。

两个必须注意的实现细节：

1. **`parseTasks` 的返回值是可变对象**。`gates.mjs:71` 用了 `[...parsed.tasks].sort(...)` 复制，但只要有任一调用方原地 `sort`/`push`，memo 就会把污染传播到后续调用。落地时要么返回浅拷贝，要么约定只读（并在负控制里钉住）。
2. **错误结果要不要缓存**：`parseTasks` 会返回 `{tasks: [], error: {code: 'TASKS_MISSING' | 'TASKS_TABLE_MISSING' | 'TASKS_HEADER_INVALID'}}`。这些也是"内容的纯函数"，可以缓存；但**不能把 `TASKS_MISSING` 缓存成永久结论**（文件可能刚被创建），所以 ENOENT 分支不进缓存。

### 2.3 惰性 / 增量 digest —— **惰性做一半，增量不做**

**惰性：有一半是真的。** `gateChanges:151` 的 `legacy` digest 只在 `stored !== current` 时才影响判定：

```js
const changed = Object.keys(...).filter((id) =>
  gate.digest.files[id] !== current.files[id] &&
  gate.digest.files[id] !== previous.files[id]);   // previous 只在这里用
```

即：`stored === current` 时，`previous` 无论取什么值都不会进入 `changed`。所以**可以先把 `legacy` 跳过，只在某个工件 `stored !== current` 时再算**。稳态（刚批完、板子没动）下这直接省掉一半 digest 工作。

诚实说明：**mote 现在四个 gate 全部 stale**（`staleGates = G0/G1/G2/G3`），所以这一条在 mote 当前状态下省不了钱——它是给"正常稳态"和"每个 gate 都要批一次的 CI 流程"准备的。

**增量：不可行。** 理由不是"实现麻烦"，而是**没有比"读全文件"更便宜的可信变更信号**：板子可以被手改成任意形态（改一格、换行序、重写表头、把一行从 `done` 段挪到 `todo` 段），要判断"哪一行变了"必须先解析，而解析就是我们要省的那 35.8 ms。增量状态本身还得持久化，那又违反"可 diff、可被手改"两条约束。

---

## 3. 失效条件：mtime 为什么两个方向都不成立

### 3.1 三个一手来源 + 一个本地实验

**（a）git 自己就不敢用 stat 当证明。** git 的索引缓存了 `lstat(2)` 的结果，但它把 stat 当**快速否定**用，不当**证明**用。racy-git 文档原话：

> "If some of these 'cached stat information' fields do not match, Git can tell that the files are modified without even looking at their contents."
> "If the modification that follows it happens very fast so that the file's `st_mtime` timestamp does not change, ... the cached stat information the index entry records still exactly match what you would see in the filesystem, **even though the file `foo` is now different**."
> 对策是："it also compares the contents with the object registered in the index entry to make sure they match."
>
> — <https://git-scm.com/docs/racy-git>

同一份文档还解释了为什么连纳秒级 mtime 都不启用：`USE_NSEC` 默认关闭，因为"in-core timestamps can have finer granularity than on-disk timestamps, resulting in meaningless changes when an inode is evicted from the inode cache"，且部分文件系统（CEPH、CIFS、NTFS、UDF）仍然有问题。

`git update-index` 里还有两条旁证：`--assume-unchanged` 的语义是"**用户承诺**不改这个文件"，而不是"git 验证过没改"（"it makes Git to omit any checking and assume it has not changed"）；untracked cache 则明确依赖"文件系统必须在目录增删改时更新 `st_mtime`"，并提供 `--test-untracked-cache` 让你先验证这个前提成立。
— <https://git-scm.com/docs/git-update-index>

**（b）Bazel 把"时间戳单调递增"列为 Make 系的不健全假设。** 原文：

> "Firstly, that timestamps of files increase monotonically. While this is the typical case, it is very easy to fall afoul of this assumption; **syncing to an earlier revision of a file causes that file's modification time to decrease**; Make-based systems will not rebuild."

Bazel 的替代是 action cache + **内容寻址存储（CAS）**："The remote cache stores two types of data: The action cache, which is a map of action hashes to action result metadata. A content-addressable store (CAS) of output files."，请求按 **SHA256** 寻址（`/ac/<sha256>`、`/cas/<sha256>`）。
— <https://bazel.build/run/build#correct-incremental-rebuilds>、<https://bazel.build/remote/caching>

**（c）Node 官方文档自己说 stat 时间精度是平台相关的，且 `fs.watch` 不可靠。** "The `atimeMs`, `mtimeMs`, `ctimeMs`, `birthtimeMs` properties are numeric values ... **Their precision is platform specific.**"；`fs.watch` 的 Caveats："The `fs.watch` API is not 100% consistent across platforms, and is unavailable in some situations."，并且"watching files or directories can be unreliable, and in some cases impossible, on network file systems (NFS, SMB, etc)"；退路 `fs.watchFile()` "uses stat polling"——正是同一个不可靠信号。
— <https://nodejs.org/api/fs.html>

**（d）本地实验：size 与 mtime 完全相同、内容不同。** 在 `/tmp` 副本上（不碰 mote）：把 `TASKS.md` 的 mtime 固定为 `1700000000`，用 Buffer 级替换把第一行的 title 换成**等字节数**的 `X`，再把 mtime 固定回同一个值。

| 观测量 | 修改前 | 修改后 | |
|---|---|---|---|
| `size` | 4,416,373 | 4,416,373 | **IDENTICAL** |
| `mtimeMs` | 1700000000000 | 1700000000000 | **IDENTICAL** |
| `sha256` | `f6921e1bf3cdd2d7…` | `d09de081974868d2…` | differs |
| `parseTasks().tasks[0].title` | `~~**DropShad…` | `XXXXXXXXXX…` | differs |

**结论：任何以 `size + mtime` 为键的缓存，都会在这一步返回陈旧 digest，而且守卫完全不会报警。** 反过来，sha256 抓住了它。

### 3.2 唯一正确的键

```
key = sha256( TASKS.md 的原始字节 ) ‖ parser_version ‖ root
```

- `parseTasks` 是 `(root, 文件字节) → {tasks, error}` 的**纯函数**（`tasks.mjs:70-118`；依赖的常量只有 `HEADER_ALIASES`，`tasks.mjs:35-52`），所以全文 hash 是**完备**的缓存键——同样的字节必然得到同样的解析结果。
- `parser_version` 必须进键：改了 `HEADER_ALIASES` 或切分规则，键必须变，否则"升级 Trellis 之后缓存还是旧的"。
- **不要给 `gateDigest` 的最终结果做持久缓存**：它的键要覆盖 `ROADMAP`、`VERIFICATION`、`ADR/*` 全部字节，一漏一个就变成陈旧 digest。缓存"解析结果"（单文件、键完备），digest 每次从解析结果重算（~6 ms），是更小、更可证明的面。

### 3.3 触发 → 动作

| 触发 | stat 方案 | 内容哈希方案（采用） |
|---|---|---|
| 手工改一格（字节数可能不变） | ❌ 可能漏判（§3.1d） | ✅ hash 变 → 重算 |
| 手工改但字节数与 mtime 都不变 | ❌ 漏判 | ✅ 重算 |
| `git checkout` 切到别的分支 | ⚠️ mtime 全变 → **全量重算**（噪声） | ✅ 内容真变才重算 |
| `git checkout` 切回同一内容 | ⚠️ 仍全量重算 | ✅ **hash 相同 → 缓存继续有效** |
| `cp -p` / `rsync -t` / `tar -x` 保留旧 mtime | ❌ 新内容 + 旧 mtime → 漏判 | ✅ 重算 |
| `touch`（内容不变） | ⚠️ 无谓重算 | ✅ 不重算 |
| 升级 Trellis 改了表头别名 | ❌ 不变 | ✅ `parser_version` 变 → 重算 |
| 缓存文件被手改 / 截断 / 换 JSON | — | ✅ 校验失败 → 丢弃重算（缓存是**不可信输入**） |
| 同进程内 `appendTask` / `updateTaskStatus` 写盘 | — | ✅ 写后 hash 变；**并且写路径要显式失效**（见负控制 4） |

一句话：**内容哈希在"会漏判"的每一格都是对的，在"会误判"的每一格也更省。**

### 3.4 不落盘，就没有第二个真相源

本票据的约束是"本地文件、无依赖、可 diff、状态可被手改"。这三条同时成立时，**最省事的答案是"不要有持久缓存文件"**：

- 不产生 `.trellis/cache.json` → 不需要 `gitignore`、不需要考虑它进 diff、不需要处理"用户手改了缓存"。
- 派生数据只活在进程内存里 → 进程一退，缓存归零，**不存在跨版本陈旧**。
- 代价：MCP 每次工具调用付 1.92 ms（读+hash）。这个代价低于一次 `status` 的 0.3%。

**只有一种情况值得落盘**：`parseMs > 10 × (readMs + hashMs)` **且** `parseMs × 每会话调用数 > 500 ms` **且** 没有更便宜的调用图修法。当前 35.8 / 1.92 = 18.6×，但第三条不成立（D1 就是更便宜的修法），所以不落盘。

---

## 4. 与"压缩板子"比较：作用在不同项上，能叠加但边际收益塌缩

### 4.1 两个杠杆

`status` 的解析总成本 = **解析次数 × 单次解析毫秒**。

- 去重（D1/D2）打的是**乘数**：12 → 1。
- 压缩（03 号报告的 D1）打的是**被乘数**：35.8 ms → 5.3–11 ms（他们实测 32 → 5.3 ms，板子 4.41 MB → 0.442 MB）。

两者独立，所以可以叠加，但**叠加后的复合收益不是相加**：

| 方案 | 整表解析 | 整表耗时 | `status` | 语义代价 |
|---|---|---|---|---|
| 现状（实测） | 12 次真解析 | 430 ms | **580 ms** | — |
| **仅去重**（D1+D2，估算） | **1 次真解析 + 3 次哈希查表** | **42 ms** | **~150 ms** | **无**（digest 值不变） |
| 仅压缩（03 号实测，基线 523 ms） | 13 次真解析 | 69 ms | **154 ms** | 一次性 drift；digest 不再覆盖散文 |
| 去重 + 压缩（估算） | 1 次真解析 + 3 次查表 | 8–14 ms | **~90–105 ms** | 同上 |

注：压缩那一行的基线是 03 号报告同日的快照（523 ms / 13 次读），与我这里的 580 ms / 12 次读差 ~10%（板子在增长、机器负载不同）。跨基线比较只看方向与量级，不要把 154 与 150 当成"压缩和去重一样快"——两者是**乘数**与**被乘数**的关系，叠加后才是 90–105 ms。

### 4.2 谁先做

- **去重：整表解析 430 → 57 ms（7.6×），整条 `status` 580 → ~150 ms（3.9×），零语义变更，约 30 行代码。**
- **压缩：3.3–6×（35.8→5.3–11 ms），但要改板子形态、改 digest 的覆盖范围、每个关闭的任务多写一个报告文件。**
- **去重后再压缩的边际收益：~20–25%。**

判据（可量化，可复跑）：

| 判据 | 式子 | 当前值 | 阈值 | 触发什么 |
|---|---|---|---|---|
| 冗余度 | `reads / distinctFiles` | 99 / 12 ≈ **8.3** | > 2 | 去重 |
| 解析占比 | `parses × parseMs / wall` | 12×35.8/580 = **74%** | > 25% | 去重 |
| 哈希是否便宜 | `(readMs + hashMs) / parseMs` | 1.92/35.8 = **5.4%** | < 10% | 用内容哈希，不用 stat |
| 压缩是否还值得 | `parseMs_after / statusMs_after` | 估算 35.8/150 ≈ **24%** | > 30% | 压缩 |

按这张表：**冗余度 8.3、解析占比 74% → 先做去重。** 去重后解析占比掉到 ~24%，**在压缩阈值下方**——也就是说去重做完，压缩对延迟已经不是主要矛盾了（它仍然是 diff 可读性的主要矛盾，那是 03 号票据的事）。

### 4.3 一个必须澄清的点：压缩**不会**让已批 gate 变 stale

`gateChanges` 把变化分成两类（`gates.mjs:158-165`）：结构摘要（`id/milestone/role/scope/dependsOn/parent/source`）变了 → **stale**（fail，要重批）；只有内容摘要变了 → **drift**（warn，仅提示）。压缩只动 `title/acceptance/verification` 的散文，不动图字段，所以是 **drift 不是 stale**（03 号报告实测：`structure SAME`、`drift=G3`）。

**真实代价不是"要重批"，而是"gate 的守卫面缩小了"**：`acceptance` 一旦变成 `see .trellis/reports/T-xxx.md`，之后有人改那个报告文件，digest **不会**变化，`GATE_CONTENT_DRIFT` 也就不会报。审批时"这段验收标准我看过"的承诺，在压缩之后就不再被 digest 保护了。这条要写进压缩方案的取舍里，不能只说"省时间"。

---

## 5. 决策

### D1（高，先做）一次 `gateChanges`，按请求传值，不建缓存

**做什么**：`projectStatus` 算一次 `gateChanges(root, state)`，把 `{stale, drift}` 显式传给 `runChecks`、`computeNext`；`runChecks` 内部不要再自己调 `driftedGates`/`staleGates`（`project.mjs:228`、`:239`）。

**依据**：5 次 `gateChanges` × 81.7 ms = 408 ms，占 580 ms 的 70%；99 次读里 87 次是重复。

**收益**：580 → **~215 ms**（只做 D1）/ **~150 ms**（D1+D2，工件重读按原样计入）/ **~110–120 ms**（再计入 D1 顺带把 87 次冗余工件读削到 ~25 次）。`TASKS.md` 解析 12 → **1 次真解析 + 3 次查表**（D3 后 → 1 次真解析 + 2 次查表），`ROADMAP` 24 → ~5 次。

**代价**：改 3 个函数签名 + 更新调用点；`runChecks` 的对外契约（返回 checks）不变。

**置信度 0.9。推翻条件**：如果某个调用方需要在**写盘之后**再读一次 gate 状态（例如一次命令里连批两个 gate），传值就会拿到旧值——那种场景必须重新算，不能复用。实现时要把"读阶段"和"写阶段"分开。

### D2（高）`parseTasks` 用全文 sha256 做进程内 memo

**做什么**：`parseTasks` 内部读字节 → `sha256` → `Map<root+version, {digest, tasks, error}>`；命中即返回。**不落盘，不看 mtime。**

**依据**：读+hash = 1.92 ms，解析 = 35.8 ms，比值 5.4%；仓库已有同款实现（`evidence.mjs:79-86`）；`parseTasks` 是文件字节的纯函数。

**收益**：每次省 33.9 ms；MCP 的每次工具调用从 12 次解析降到 0 次解析（1.92 ms）。

**代价**：~15 行；堆上常驻 3.2 MB（可接受）。

**置信度 0.9。推翻条件**：如果有调用方原地修改返回的 `tasks` 数组（`push`/`sort`/改对象字段），memo 会把污染扩散——必须先审计全部 16 个调用点，或返回浅拷贝。这条是 D2 唯一真正的风险，**也是它的负控制**。

### D3（中高）`legacy` digest 惰性化

**做什么**：`gateChanges` 先只算 `current`；只有某工件 `stored !== current` 时，再算 `legacy` 用于判定。

**依据**：`previous` 只在 `changed` 的过滤条件里出现（`gates.mjs:152-156`），`stored === current` 时它不可能改变结果。

**收益**：稳态下 digest 工作量减半（mote 当前全 stale，**本状态无收益**）。

**置信度 0.85。推翻条件**：`stored === current` 但 `legacy` 与 `current` 不同的场景（迁移期的旧 digest）——此时"跳过 legacy"等价于"认为无变化"，而按现有逻辑 `stored === current` 本来也不进 `changed`，所以语义等价。若将来 `changed` 的判定条件改动，此结论失效。

### D4（高）明确不做：mtime/size 键、持久 digest 缓存、增量 digest

- **mtime/size**：§3.1 已证明会漏判；且 `git checkout` 后全量误判。
- **持久 digest 缓存**：键必须覆盖全部工件字节，任何一个漏掉就是陈旧 digest；而收益（省 1 次解析 ≈ 36 ms）+ 代价（新文件、gitignore、手改风险）不成比例。
- **增量 digest**：没有比"读全文件"更便宜的可信变更信号；行级增量需要先解析才能知道哪行变了。

**置信度 0.9。推翻条件**：如果 `TASKS.md` 涨到 ~40 MB（单次解析 ~360 ms），落盘缓存才跨过 §3.4 的门槛；如果 MCP 被改造成每秒上百次调用，也需要重新算。

### 与 03 号报告 D5 的冲突（必须记录）

03 号报告 D5 写的机制是"请求级记忆化（**按 `root + mtime/size` 失效**）"。**这个失效键是错的**：§3.1d 构造出了 size 与 mtimeMs 完全相同、内容不同、解析结果不同的文件。请求级 memo 的正确形态是**根本不设失效键**（请求内文件不变，靠作用域结束自然失效）；跨请求（MCP）才需要内容哈希。本报告的 D1/D2 是对 D5 的修正，不是复述。

---

## 6. 负控制（每一条都必须能红）

按 `AGENTS.md`："A rule that cannot fail is not a rule."

1. **单次解析计数**：包一层计数器，断言一次 `status` 的 `parseTasks` 调用数 **`=== 1`**。新增任何调用点都会红。这是 D1+D2 的主负控制。
2. **stat 陷阱**：写 fixture → 预热 → 用**等字节 + 恢复 mtime** 改写（§3.1d 的配方：`fs.utimes` + Buffer 级替换）→ 断言 gate 判 `stale`/`drift` 且 digest 变化。任何以 stat 为键的缓存实现都会红。
3. **digest 金标**：对固定 fixture 记录当前实现的 `gateDigest` 十六进制值，重构后必须**逐字节相等**。这是防止"顺手改了投影字段"让全世界已批 gate 变 stale 的唯一保险。
4. **写后失效**：同进程 `appendTask` / `updateTaskStatus` 之后立刻 `parseTasks`，必须看到新行。memo 若不显式失效就会红。
5. **损坏缓存**（仅当 D2 被扩展成落盘）：写入截断/非法 JSON/不匹配 digest 的缓存项 → 必须重算且不抛错。
6. **可变返回**：对 `parseTasks` 的返回做一次 `tasks.sort()`/`tasks[0].title = 'x'`，再取一次，必须仍是原值（或实现明确返回拷贝）。D2 的直接风险点。

---

## 7. 证据缺口

1. **~150 ms 是模型估算，不是实测。** 分解：`other 99.9 ms`（99 次 readFile 里的工件读 + 非解析检查，实测 = 580 − 5×81.7 − 2×35.8）+ `一次真解析 35.8 ms` + `3 次哈希查表 5.8 ms` + `一次 gateChanges 的投影/排序/sha256 ≈ 10.7 ms` ≈ **152 ms**。没有实现，所以没有端到端数字；`other` 里的 87 次冗余工件读会被 D1 顺带削掉，所以 150 是上界而非下界。
2. **`normalizeArtifact` 的实际开销没单独测。** `RESEARCH.md` 425 KB × 11 次的读 + 正则归一化（`gates.mjs:27-35`：3 个全局正则 + split/map/join）是 99 次读里剩下的那部分，我只确认了读次数，没拆出正则耗时。它会被 D1 顺带削掉 ~80%，但不是 D1 的主要理由。
3. **MCP 的真实调用频率未知。** D2 的"必须做"在 MCP 上是**正确性**（跨请求可能陈旧），在 CLI 上是**性能**。如果 MCP 实际极少被调用，D2 的优先级可以降。
4. **没有跑测试**（票据要求），所以 6 条负控制全部只是设计，不是已验证的用例。
5. **mote 是活的**：本轮快照 4,416,373 B / 1,412 行；票据记 4.41 MB / 1,411 行。公式与比值不受影响，绝对值会漂。

---

## 8. 来源

外部（全部一手，均已实际取回）：

- git，racy-git（stat 缓存当快速否定、`st_mtime` 相同但内容不同、纳秒精度默认不开）：<https://git-scm.com/docs/racy-git>
- git，git-update-index（`--assume-unchanged` 是"用户承诺"、untracked cache 依赖目录 mtime、fsmonitor）：<https://git-scm.com/docs/git-update-index>
- Node.js，`fs`（stat 时间精度平台相关、`fs.watch` 不可靠、`fs.watchFile` 是 stat 轮询）：<https://nodejs.org/api/fs.html>
- Bazel，Correct incremental rebuilds（"时间戳单调递增"是不健全假设；同步到旧版本 mtime 会变小）：<https://bazel.build/run/build#correct-incremental-rebuilds>
- Bazel，Remote Caching（action cache + 内容寻址存储 CAS，SHA256 寻址）：<https://bazel.build/remote/caching>
- Nx，How Caching Works（"Nx computes its computation hash"，输入哈希决定复用）：<https://nx.dev/docs/concepts/how-caching-works>
- Nx，Caching Tasks（"Tasks that depend on network state, timestamps, or random values should not be cached"）：<https://nx.dev/docs/getting-started/tutorials/caching>
- Turborepo，Caching（输入被哈希成 fingerprint；"Caching a task is slower than executing the task" 的反例清单）：<https://turborepo.com/docs/crafting-your-repository/caching>

本地（Trellis 0.9.47）：

- `src/core/gates.mjs:53-141` `gateDigest`；`:64` 对 TASKS 解析；`:69-101` 内容投影与结构摘要；`:27-35` `normalizeArtifact`
- `src/core/gates.mjs:144-168` `gateChanges`；`:149` 只处理 `passed`；`:150-151` current + legacy 每次都算；`:152-156` `changed` 过滤；`:158-165` stale vs drift
- `src/core/project.mjs:184` `runChecks` 内解析；`:228`、`:239` drift+stale；`:486` `computeNext` 的 stale；`:596-605` `projectStatus` 的解析与 stale/drift
- `src/core/tasks.mjs:70-75` `parseTasks` 读文件；`:35-52` `HEADER_ALIASES`
- `src/core/evidence.mjs:37`、`:79-86` 内容 digest 作 shard 缓存键（本报告 D2 的同款先例）
- `src/core/util.mjs:20-22` `readText`（`fs.readFile(file, 'utf8')`）
- `src/mcp/server.mjs:69` `projectStatus` 作为工具 handler（长驻进程，每次调用一次）

---

## 附录 A：复跑方法

```bash
# 1) 计数 + 调用点归因（只读，不改 mote）
cat > /tmp/fs-count2.mjs <<'EOF'
import fsp from 'node:fs/promises';
const orig = fsp.readFile; const sites = [];
fsp.readFile = function (f, ...r) {
  if (String(f).endsWith('docs/TASKS.md')) {
    sites.push(new Error().stack.split('\n').slice(2,5)
      .map(s=>s.trim()).filter(s=>s.includes('/src/')).join(' <- '));
  }
  return orig.call(this, f, ...r);
};
process.on('exit', () => {
  process.stderr.write(`\n[probe] TASKS.md reads = ${sites.length}\n`);
  const m = new Map(); for (const s of sites) m.set(s,(m.get(s)??0)+1);
  for (const [s,n] of [...m].sort((a,b)=>b[1]-a[1])) process.stderr.write(`  ${n}x ${s}\n`);
});
EOF
node --import /tmp/fs-count2.mjs bin/trellis.mjs status --dir /path/to/project --json >/dev/null

# 2) 单函数计时
node --input-type=module -e '
import { parseTasks } from "./src/core/tasks.mjs";
import { gateChanges } from "./src/core/gates.mjs";
import { loadState } from "./src/core/store.mjs";
const root="/path/to/project";
const t=async(f,n=3)=>{const xs=[];for(let i=0;i<n;i++){const s=process.hrtime.bigint();await f();xs.push(Number(process.hrtime.bigint()-s)/1e6);}xs.sort((a,b)=>a-b);return xs[1];};
console.log("parseTasks", (await t(()=>parseTasks(root))).toFixed(1));
console.log("gateChanges", (await t(()=>gateChanges(root, await loadState(root)))).toFixed(1));
'

# 3) stat 陷阱（负控制 2 的配方）
#    先 fs.utimes(f, T, T) 固定 mtime；用 Buffer.indexOf 定位等长片段替换；再 fs.utimes(f, T, T)。
#    断言：size 与 mtimeMs 不变、sha256 变、parseTasks 结果变。
```

## 附录 B：顺带发现（不在本票据范围）

1. **`waived` 的 gate 永远不会 stale。** `gateChanges` 只处理 `status === 'passed'`（`gates.mjs:149`），所以一旦豁免，之后 `ROADMAP`/`TASKS` 怎么变都不会再被检查。mote 的 G4 就处于这个状态。这可能是漏洞也可能是设计（"豁免 = 明确放弃这条守卫"），但 SPEC 里没写，值得单独确认。
2. **同一份 `ROADMAP.md` 一次命令读 24 次。** 它被 5 个 gate × 2 份 digest 读，`normalizeArtifact`（3 个全局正则）每次都跑。D1 会顺带把它降到 ~5 次；若要更彻底，`gateDigest` 也应该接受"已读入的工件文本"而不是自己 `readText`。
3. **`gateDigest` 每次重新 `JSON.stringify` 2.28 MB。** 这个投影字符串只依赖解析后的任务；D2 的 memo 顺手缓存它就能再省 ~10 × 4 ms。
