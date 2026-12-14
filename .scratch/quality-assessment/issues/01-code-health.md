# 01 — 代码健康的可测证据

Type: research
Status: claimed

## Question

Trellis 的代码结构健康度如何：模块规模是否失衡、有多少重复实现、多少死代码、依赖方向是否被违反、核心模块是否真的与文件系统和终端解耦（AGENTS.md 要求 `src/core/` 尽量不碰 FS）？请给出可复现的测量（每个模块行数/函数数/最大函数、重复代码段、未被引用的导出、`src/core` 中 import `node:fs` 的文件清单），每一项附提取命令，并给出 1–5 分的扣分点。
