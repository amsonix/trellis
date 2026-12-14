# 01 — A/B/C 复核（负控工具、记录通道、载荷）

Type: research
Status: resolved

## Question

复核第二轮整改 A/B/C 是否真落地，用原判据：(a) `scripts/negative-controls.mjs --run` 现在能否对任意 code 正确报 RED/GREEN，且**不修改仓库工作树**（跑完 `git status` 必须只剩 .scratch）；(b) `next` 的 in_progress 分支是否带出该任务的 open records（用含记录的 in_progress 任务实测）、`task show` 是否走宽通道（正文点名也算）、`status` 人类输出是否显示真实 open 数；(c) 在真实尺寸（~3,213 B 行宽、~1,509 B 记录正文）的 1,400 任务 + 200 open 记录板上，`status --json` 与 `next --json` 的实际字节数是多少，是否 ≤ 64 KB / 24 KB。给复现命令与数字。

## Answer

**A、B 通过；C 预算通过，但第二轮引用数字的出处有误。**

- **A**：`--run` 在有未命名 code 时正确降级并在副本内注入（唯一 unnamed = `LOCK_UNREADABLE` → GREEN）；`--code SECTION_EMPTY --run` → RED。两次前后 `git status` 均只有 `?? .scratch/...`，仓库无修改。
- **B**：认领后加两条记录（正文点名 + --from），`next` 走 in_progress 分支带出 records.open=R-001,R-002；`task show` 两条；`status` 人类输出 `records 2 open`。
- **C**：真实尺寸板实测 `status --json` **27,589 B**、`next --json` **7,704 B**（≤64 KiB/24 KiB）。第二轮声称的 31,976/12,162 B 只在 `test/payload-bounds.test.mjs` 的 fixture 上复现；该 fixture 行宽实为 **2,404 B**、记录正文 ~1,520 B、1,400 任务全 `todo`。**"fixture 改 3,213 B 行宽"不成立**——预算结论成立，证据口径有误。
- 386?无：`npm test` 385 pass / 0 fail。

完整证据见 [`../research/01-verify-abc.md`](../research/01-verify-abc.md)。
