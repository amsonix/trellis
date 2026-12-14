# 11 — 读命令的重复解析成本

Type: research
Status: resolved

## Question

`status` 在 4.41 MB 板子上耗时 0.65 s，而单次 `parseTasks` 只要 38.9 ms——整表在一次调用里被解析约 16 次，其中多数来自 `gateDigest` 对每个已批准 gate 各算一次。这类重复解析应如何消除：一次解析多处复用、按内容哈希缓存、还是把 digest 改成惰性/增量计算？在"无依赖、可 diff、状态文件可被外部修改"的约束下，缓存的失效条件是什么（mtime 不可靠、文件可能被手工编辑）？修这个与压缩板子哪个收益更高、能否叠加？请给出可量化的判据与负控制（缓存失效后必须重算，不能读陈旧 digest）。

## Answer

**决策：按请求复用 `gateChanges` 的结果，不建缓存；`parseTasks` 加内容哈希 memo；明确不做持久 digest 缓存与增量 digest。**

1. **重复的最小单元不是 `parseTasks`，是 `gateChanges`**：一次 `status` 里被调 5 次（`project.mjs:228/:239/:486/:604/:605`），每次都重算 current + legacy 两份 digest。一次 `status` 共 **99 次 `readFile`**：`TASKS.md` 13 次（12 次解析）、`ROADMAP.md` 24 次、`RESEARCH.md` 11 次（425 KB × 11）。只修 `parseTasks` 会留下另外 87 次冗余工件读。
2. **解析次数有闭式公式**：`parses = 2 + 10·N`（N = 既 passed 且依赖 TASKS 的 gate 数）。mote 现 N=1 → 12 次；G3+G4 passed → 22 次；G6 也 passed → 32 次 ≈ 1.15 s 纯解析。我先前说的"约 16 次"是状态相关的中间值，**改用公式**。注意 waived 的 gate 被 `gates.mjs:149` 整段跳过（G4 既不花钱、也永不 stale）。
3. **复用单元选 `gateChanges`**：按请求传值、不建缓存，天然没有失效问题（580 → ~215 ms）；`parseTasks` 再加内容哈希 memo（580 → ~150 ms）。合计约 110–150 ms。
4. **内容哈希基本免费，所以不要用 stat 启发式**：读 4.41 MB 0.56 ms + sha256 1.36 ms = 1.92 ms，是解析 35.8 ms 的 5.4%。仓库已有同款先例：`evidence.mjs:79-86` 用刚读到 text 的 sha256 当 shard 缓存键。
5. **纠正票据 03 的一个错误**：其 D5 写的失效键 "root + mtime/size" 不成立——构造出 size 与 mtimeMs 完全相同、sha256 不同、`parseTasks` 结果不同的文件（`fs.utimes` 固定 mtime + 等长字节替换），stat 方案必然返回陈旧 digest。mtime 两个方向都不成立：证明陈旧时会漏判，`git checkout`/`cp -p` 后又全量误算。MCP 长驻进程必须用内容哈希（`server.mjs:69` 每次工具调用都跑 `projectStatus`）；CLI 请求级 memo 则根本不需要失效键。
6. **明确不做**：持久 digest 缓存（键要覆盖全部工件字节，漏一个即陈旧；收益仅 36 ms）、增量 digest（没有比读全文件更便宜的可信信号）。
7. **与压缩板子可叠加，但去重是乘数项**：去重 580 → 150 ms（3.9×），压缩 523 → 154 ms（3.4×），叠加约 90–105 ms；去重后再压缩只剩 ~20–25% 边际。判据：冗余度 8.3、解析占比 74% → **先去重**；去重后解析占比降至 24%，低于 30% 阈值。
8. **澄清一个易错点**：压缩**不会**让已批 gate 变 stale，只会 drift（结构摘要不含散文，`gates.mjs:158-165`）。真实代价是"守卫面缩小"——acceptance 变成指针后，改报告文件不再触发 `GATE_CONTENT_DRIFT`。
9. **六条负控制**，最关键两条：一次 `status` 必须 `parseTasks === 1`；等字节 + 恢复 mtime 的手改必须让 gate 判 stale。
