# 02 — D/E/F 复核（钉住率、USAGE、hint 可执行率）

Type: research
Status: resolved

## Question

复核 D/E/F：(a) 用 `node scripts/negative-controls.mjs --run-all` 或抽样，实测有多少阻塞码现在是**钉住**（降级为 warn 后套件变红）。样本至少覆盖 5 个第二轮"D 之前未钉住"的码（如 SECTION_EMPTY、TASK_ACCEPTANCE_EMPTY、TASK_ROLE_INVALID、FRONTMATTER_MISSING、TASK_CYCLE）。给逐条结果与与 20/58 的对照；(b) `task list --limit nope` 是否回到 exit 2 USAGE，`TASK_BEFORE_PLAN` 的 hint 是否从 details.gate 取 G2；(c) **重算 hint 可执行率**：对 `src/core/hints.mjs` 的全部 hint 逐条在临时项目里判定"能否原样执行"（第二轮基线 45/84 = 53.6%，方向可疑 35、错误 4）。给出新分类与数字。

## Answer

**D 大幅改善（48/58 钉住），E 通过，F 几乎没动。**

- **D**：全量 58/58 突变实测：**48 RED / 10 GREEN**（第二轮 20/58）。抽样的 5 个原未钉住码（SECTION_EMPTY、TASK_ACCEPTANCE_EMPTY、TASK_ROLE_INVALID、FRONTMATTER_MISSING、TASK_CYCLE）全部翻转。剩余 GREEN：ARTIFACT_UNKNOWN、LOCK_UNREADABLE、TASK_NOT_DONE、TASK_NOT_READY_FOR_REVIEW、TASK_PARENT_CLOSED/DEPTH/SCOPE/SELF/UNKNOWN、TASK_UNKNOWN。前后 `git status` 仅 .scratch。
- **E**：`task list --limit nope` → exit 2 USAGE；`TASK_BEFORE_PLAN` hint 随 `details.gate` 变化（G2→G3→G5 实测）。
- **F**：hint 三分类 **46 可执行 / 37 方向可疑 / 1 错误 = 84**；可执行率 **54.8%**（第二轮 53.6%）。覆盖从 76/84 升到 84/84、死 hint 0；但"只给旗标/路径不带命令"仍有 27 条、缺 `--by` 的 10 条。新增 1 条错误：`ADR_STATUS_MISSING` 触发状态下 `adr set-status` 仍抛同一 code。

完整证据见 [`../research/02-verify-def.md`](../research/02-verify-def.md)。
