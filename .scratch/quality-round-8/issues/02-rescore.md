# 02 — 第八轮评分

Type: grilling
Status: resolved
Blocked by: 01

## Question

依据 01 的证据更新第七轮 4.0：覆盖门变保守是否提升"测试有效性"的可信度；agent-loop 是否补上了 Agent 可用性的行为测试缺口；有无回退。给新总分与仍未消除的扣分点。

## Answer

**4.1 / 5（第七轮 4.0，+0.1）。** 测试有效性 4.6→4.7（覆盖门取低值但噪声跨调用仍在），Agent 可用性 4.1→4.15（agent-loop 行为测试）；其余不变。加权 4.06。

仍未消除：噪声未消除（四次读数跨 4.78pp）、min-of-2 只限单次调用、注释声称打印 spread 但未打印、agent-loop 只断言 3 条命令、文档行为测试仍 4 条、fs 11/store 10。

完整报告见 [`../report.md`](../report.md)。
