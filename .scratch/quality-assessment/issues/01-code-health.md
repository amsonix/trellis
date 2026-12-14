# 01 — 代码健康的可测证据

Type: research
Status: resolved

## Question

Trellis 的代码结构健康度如何：模块规模是否失衡、有多少重复实现、多少死代码、依赖方向是否被违反、核心模块是否真的与文件系统和终端解耦（AGENTS.md 要求 `src/core/` 尽量不碰 FS）？请给出可复现的测量（每个模块行数/函数数/最大函数、重复代码段、未被引用的导出、`src/core` 中 import `node:fs` 的文件清单），每一项附提取命令，并给出 1–5 分的扣分点。
## Answer

**3/5。** 骨架健康：159 条 import 边 0 环、跨层边全为 adapter→core、精确重复仅 127 行（1.4%）、243 个导出中仅 5 个无引用。扣分：`project.mjs` 2,029 行 + `cli.mjs` 1,740 行占 41%；AGENTS.md 三条断言被证伪（15/31 个 core 模块直接 import `node:fs`，`project.mjs` 在 core 内 spawn `/bin/sh`）；11 个 core 模块 import store，「只有 store/evidence/lease 碰 .trellis」为假；0 个测试检查分层、无 lint/typecheck。根因：项目的「不能变红的规则不是规则」只用在协议规则上，没用在自己的结构上。修法很便宜（~20 行结构测试 + 4 个脚本收成 `npm run health`）。
