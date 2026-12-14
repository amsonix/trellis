# 05 — 结构健康的诚实性（R1）

Type: research
Status: resolved

## Question

R1 引入的棘轮把现状固化为基线：`node:fs` 15 个、store 11 个、死导出 44 个。请判断这是"诚实的棘轮"还是"把问题合法化"：(a) 逐条看 15 个 core 模块的 `node:fs` 用法，哪些确实需要 FS、哪些可以移到 store/evidence/lease；(b) 44 个死导出里有多少是真的无用、多少是被 index 或测试间接使用；(c) `AGENTS.md` 的"core 尽量不碰 FS"是一条应保留的意图，还是应改写以匹配现实。给出建议与代价。

## Answer

**棘轮是诚实的上限 + 不诚实的下限。** 它真的会拦（`test/health-structure.test.mjs` 断言 `<= baseline`），但冻结的是代理指标：`fsImporters.length` 只比长度、不带身份，移走一个再加一个即通过。

三条硬结论：

1. **棘轮会挡住它本该鼓励的重构**：拆 `project.mjs` 后新计数 = 15−1+k（init/finish 各自需要 fs，k≥2）→ ≥16 > 15 → 套件变红。"拆分上帝模块"与"health 全绿"当前不能同时成立。
2. **44 个"死导出"里有 9 个假死**（测试与 `scripts/release-check.mjs` 在用），health 只扫 `src/` 造成口径错误；6 个真死，29 个是"代码活、导出面死"。
3. **整改自己新增了一个死导出**：`src/core/page.mjs:76 scopeOf` 零引用，上方的注释"used by the task card callers"写下即假。已核实：全仓库仅定义处与 baseline 提及。

AGENTS.md 建议：保留意图、改写事实（实测 20/34 个 core 模块碰 `.trellis`，棘轮只管 15 个），并补一条"Domain modules take data, not paths"。迁移路径：10 合理 / 4 可移出（adr, gates, board, docs）/ 2 可合并，约 2–3 小时把 fs 15→9；store 天花板 11→10，只有 export-a2a 值得改。

完整证据见 [`../research/05-structural-honesty.md`](../research/05-structural-honesty.md)。
