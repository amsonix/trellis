# Map: Trellis 质量评估（第三轮，重新评分）

## Destination

在 0.9.74–0.9.80 的九项整改之后，用前两轮**同一张扣分表**重新评分：哪些扣分点已消除、哪些仍部分、哪些仍没动；给出一个可辩护的新总分。

## Notes

- 基准：tag `v0.9.80`，385 测试，行覆盖 91.6%，health 0 环 / 0 分层违规 / 33 死导出。
- 第一轮报告：`.scratch/quality-assessment/report.md`（2.55）；第二轮：`.scratch/quality-round-2/report.md`（2.65）与整改清单 A–I。
- 判据只用前两轮的原始measure，不接受替代指标：
  - 测试有效性 = **钉住**（`fail→warn` 后套件变红），不是命名；
  - 载荷 = **真实尺寸**（3,213 B 行宽、1,509 B 记录）下的实际字节；
  - 错误指引 = **能否原样执行**（逐条生成临时项目实跑）；
  - 契约一致性 = **语义层**，不只词汇层。
- 只读：不改仓库。临时目录可写。
- 已修复清单（待验证）：A 负控工具、B 记录通道、C 载荷、D 钉住、E USAGE/hint details、F hint 补全、G 文档、H 身份棘轮、I evidence 分页。

## Decisions so far

<!-- 一条已关闭票据一行：名字 + 一句结论 + 链接 -->

- [D/E/F 复核](issues/02-verify-def.md): 钉住 48/58（第二轮 20/58）；hint 覆盖 84/84 但可执行率仅 54.8%；USAGE 与 details 派生通过。
- [A/B/C 复核](issues/01-verify-abc.md): A/B 通过；C 预算通过但第二轮引用数字出自 fixture（行宽 2,404 B 而非声称的 3,213 B）；真实板实测 status 27,589 B、next 7,704 B。
- [G/H/I 复核](issues/03-verify-ghi.md): 文档 8/10 已消、残留 4（含 usage 的 Q-NNN、CHANGELOG 数字误写）；身份棘轮实验通过（换文件也红）；evidence 分页三面一致；新发现 `task answer` 输出 `T-001 is undefined`。

## Not yet specified

- 真实 Agent 成功率（前两轮未测，本轮仍不测）
- 跨项目泛化：仍只有 mote 一个真实项目
- 90+ 个 tag、12 个历史 tag 不一致是否构成"发布卫生"的扣分（前两轮未计分）
- 40+ 新增测试与 fixture 的长期维护成本

## Out of scope

- 本轮内再实施修复（重新评分，不改代码）
- [第三轮评分](issues/04-rescore.md): 3.4/5；6 项落地、2 项部分、1 项未动（hint 54.8%）。
