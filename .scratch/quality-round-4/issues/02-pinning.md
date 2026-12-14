# 02 — 全量突变复核 58 个阻塞检查

Type: research
Status: resolved

## Question

用 `node scripts/negative-controls.mjs --run-all`（或等价）全量重测 58 个阻塞检查的钉住状态。第三轮实测 48/58 钉住，10 个 GREEN（ARTIFACT_UNKNOWN、LOCK_UNREADABLE、TASK_NOT_DONE、TASK_NOT_READY_FOR_REVIEW、TASK_PARENT_CLOSED/DEPTH/SCOPE/SELF/UNKNOWN、TASK_UNKNOWN）。本轮声称全部补上。给出新的 RED/GREEN 计数与剩余 GREEN 清单（若有）。每码约 60–90 秒，全量约 26 分钟（8 路并行）；预算 45 分钟。跑完确认 `git status` 无 src 修改。

## Answer

**58/58 钉住，GREEN 0**（第三轮 48/58，10 个 GREEN）。第三轮那 10 个（ARTIFACT_UNKNOWN、LOCK_UNREADABLE、TASK_NOT_DONE、TASK_NOT_READY_FOR_REVIEW、TASK_PARENT_CLOSED/DEPTH/SCOPE/SELF/UNKNOWN、TASK_UNKNOWN）全部转红，原有 48 个无回退。

- 扫描：blocking codes 58、named 58、unnamed 0（第三轮 57）。
- 方法：8 路并发调用同一脚本的 `--code X --run`，每码一次完整 `node --test`，突变只在 /tmp 副本；窗口 24 分 27 秒。校准：`LOCK_UNREADABLE` 单跑 41.9 s → RED；未突变基线 391/391，37.2 s。
- 仓库 `git status` 只有 `?? .scratch/quality-round-4/`，`git diff --stat` 为空。

证据见 [`../research/02-pinning.md`](../research/02-pinning.md)。
