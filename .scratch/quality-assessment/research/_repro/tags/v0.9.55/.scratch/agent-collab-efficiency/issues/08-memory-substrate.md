# 08 — 长时程记忆的载体选型

Type: research
Status: resolved

## Question

在"本地文件、无运行时依赖、可 diff"的约束下，长时程 Agent 记忆的可行载体有哪些？纯 Markdown + 索引、SQLite、嵌入式图、轻量向量检索各自的成本与收益？是否存在可离线、单文件的嵌入/检索方案（含模型体积与许可证）？如果都不可行，纯文本检索（BM25 / 正则 / 标签）的上限在哪？

## Answer

**决策：不换载体。`records.jsonl` 保持唯一真源，索引在进程内即时构建、不落盘。**

1. **不引入 SQLite 作存储（官方核实）**：`node:sqlite` 在 v22.5.0 需 flag，v22.13/v23.4 去 flag 仍为 1.1 experimental，v24.15.0 与 v25.7.0 才升 1.2 Release candidate；Trellis 的 engines 是 `>=20`，Node 20 根本没有该模块。且 v26 已把 `DatabaseSync` 改为 `Database` 的弃用别名（DEP0210）——作为硬依赖会绑死 API 迁移。将来 >5k 条时可作 gitignore 的派生缓存。
2. **不采用嵌入式图**：Kùzu 已归档（README 原文 "We are archiving the KuzuDB project"，最后 push 2025-10-10）。且实际图只有 309 点 + 1,411 任务行，图结构没有收益。
3. **不采用向量**：`onnxruntime-node` unpacked 307,626,018 B，直接破零依赖；`sqlite-vec` 只有 162 KB/平台但仍是 0.1.x 且需 per-platform 二进制。唯一合规路径是静态嵌入（如 `shimmer-multilingual`，约 3 MB，MIT），但要自写 sentencepiece 并接受二进制权重，不划算。
4. **实测结论**：手写 bigram BM25 与 SQLite FTS5 **召回完全相同**（关键词 8/8，概念 5/8@5、6/8@10，Top-1 全一致）——SQLite 只买到代码量，没买到质量。落盘是 JSONL 的 1.28×，`git diff` 变成 `Bin ... 0 insertions`，git 存储 232 vs 244 KB。
5. **中文是前置条件**：FTS5 默认 `unicode61` 把"五项破坏性变更"当一个 token，查"破坏性"为 0；`trigram` 要求 ≥3 字。零依赖解法是 JS bigram（实测 20.8 ms 建 309 条索引，查询 0.015 ms）。
6. **概念查询的天花板是零重叠，不是 k**：2/8 查询与目标记录的 token 交集为空，其中一条是记录为英文而查询为中文（语料中英混写）。
7. **最高杠杆的单点改动**：把 `fromTask` 指向的任务标题并入索引后，同一查询从未命中 → 第 2 名。而今天只有 **12/309** 条写了 `fromTask`。这直接支撑票据 02 的"显式引用 join 为主"。

**数字更正（已复核）**：records 为 **309 条**（615 行 = 309 add + 306 resolve）；`TASKS.md` 是**单表 1,411 个任务行**，Trellis 实测解析出 1,411 个，`T-026b`/`T-034b` 是子号不是重复。此前 950/946 两种口径均错误。

**证据缺口**：sqlite.org 文档页在本环境不可达（curl 与 web_fetch 均超时），FTS5 结论由源码（`fts5_aux.c` k1=1.2/b=0.75）+ 本机实测支撑。
