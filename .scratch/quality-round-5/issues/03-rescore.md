# 03 — 第五轮评分

Type: grilling
Status: resolved
Blocked by: 01, 02

## Question

依据 01/02 的证据更新第四轮 3.7 的评分。重点：Agent 可用性 3.5 是否因 hint 全部可执行而上移；契约一致性 3.5 是否因文档语义断言而上移；测试有效性 4.5 是否变化；是否有回退。给新总分与仍未消除的扣分点。

## Answer

**3.8 / 5（第四轮 3.7，+0.1）。** 分维度：代码健康 3、测试有效性 4.5、契约一致性 3.5、性能与规模 4、Agent 可用性 3.8。

- **Agent 可用性 3.5 → 3.8**：exit-code 口径 hint 84/84 可执行（第四轮 73/84），但严格口径仍有 5 条方向错，故不升到 4。
- **测试有效性 4.5 不变**：新增 hint 行为测试有效（负控变红），但它只查 exit 2，5 条 exit 3 方向错仍全绿。
- **契约一致性 3.5 不变**：SPEC/README 的语义断言加了，但 AGENTS.md、README.md、README.zh 三处仍说 `task ask` 阻塞任务，README.zh 仍写 `<Q-NNN>`。
- **无回退**：5/5 抽查仍 RED，393 测试，覆盖门与 health 通过。

完整报告见 [`../report.md`](../report.md)。
