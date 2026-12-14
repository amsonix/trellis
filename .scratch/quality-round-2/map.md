# Map: Trellis 质量评估（第二轮）

## Destination

用第一轮**同一套标准**验证九项整改是否真的落地，同口径重打分，并查出 0.9.62–0.9.73 这 27 个版本引入的新问题。产出报告与整改清单，不改代码。

## Notes

- 基准：tag `v0.9.73`，369 测试，行覆盖 92.4%，结构棘轮 `node:fs` 15 / store 11 / 死导出 44。
- 第一轮报告与证据：`.scratch/quality-assessment/`（报告、7 份研究、验收数据）。
- **本轮的偏见风险**：整改是我做的，评审也是我做。因此每条"已修好"必须用第一轮的原判据复核，不接受替代指标。
  - 票据 02 的原判据是"把 fail 改成 warn 后套件变红"（钉住），不是"测试里出现过这个 code"（命名）。
  - 票据 04 的原判据是执行态 1,400 任务板的实际字节数，不是"加了分页代码"。
  - 票据 05 的原判据是"错误消息是否可原样执行"，不是"存在 hint 字段"。
- 只读：不修改仓库、不写 mote。
- 评分沿用第一轮权重：代码健康 0.15、测试有效性 0.20、契约一致性 0.20、性能规模 0.20、Agent 可用性 0.25。

## Decisions so far

- [R3/R4 的负控是否钉住](issues/01-negative-controls-pinned.md): 钉住 20/58，与第一轮持平；第一轮的 21 含一个假阳性；我的 `check:negatives --run` 从未跑通且会永久降级仓库，53/53 的计数也是错的。
- [R2/R5/R6 的实测效果](issues/02-performance-and-parity.md): 卡片真统一（200/200 逐张全等）；`cli.mjs` 分支 47.29% 但随机红风险在 `sync.mjs`；`status` 实测 122,723 B 超自定预算 1.20×——封的是条数不是字节，我的测试用玩具尺寸才绿。
- [R7/R8/R9 的质量复核](issues/03-hints-docs-release.md): hint 可执行率 53.6%（45/84，分母写错成 75）；文档仍 10 处矛盾，`task:reports` 重复键是整改中重新引入的；release-check 只覆盖 HEAD，历史 90 tag 有 12 个不一致。
- [27 个版本的新问题](issues/04-regressions.md): 无检查降级、无错误码删除、无契约破坏；但 `next` 的 10 条上限未写进 SPEC 且 `limit:0` 返回空批却报可跑，非法 `--limit` 从 USAGE 退化成 INTERNAL 并附误导 hint。
- [mote 只读实测](issues/06-mote-measurement.md): 分页在真项目上生效；但 `next` 的 in_progress 分支不发 records（认领后结论消失）、status 人类输出恒为 0 open、task show 窄通道漏 85.8% 记录、evidence list 1.34 MB 无分页。
- [结构健康的诚实性](issues/05-structural-honesty.md): 棘轮会拦但只比长度不比身份；它会挡住拆 `project.mjs` 的重构；44 个死导出里 9 个假死、6 个真死；整改自己新增了 `page.mjs#scopeOf` 这个死导出，注释写下即假。

## Not yet specified

- 第一轮"未测"的三项（真实 Agent 成功率、跨项目泛化、长期维护成本）本轮仍无法测，只能在报告中重申。
- 若整改复核发现系统性"弱代理"（用容易通过的指标替换原判据），是否需要一条新规则约束未来的整改验收。
- 90 个 tag / 45 个提交的密度是否本身成为质量风险（发布疲劳）。

## Out of scope

- 本轮内实施修复（另起一轮）。
- 重新设计协议或更换技术栈。
- 对 mote 做写操作。
- [第二轮质量报告与评分](issues/07-report.md): 2.65/5（+0.10）；真修好 2、部分 3、换指标 4；新发现 12 条。
