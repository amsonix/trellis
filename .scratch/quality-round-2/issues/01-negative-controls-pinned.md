# 01 — R3/R4 的负控是否"钉住"而非仅"命名"

Type: research
Status: resolved

## Question

第一轮票据 02 的判据是：把某个阻塞检查的 `fail` 改成 `warn`，全量套件必须变红（"钉住"）；当时的基线是 21/58 钉住、31 既未命名也未钉住。整改声称做到 53/53"有命名控制"，但命名 ≠ 钉住。请用 `scripts/negative-controls.mjs --run`（或等价突变装置）逐一实测：53（或实际数量）个阻塞码里有多少个在降级后**套件真的变红**？给出逐条结果表、与第一轮的 21/58 对照、以及未钉住清单。

## Answer

**钉住 20/58（34.5%），与第一轮的 21/58 实质持平。** 命名 56/58。第一轮的 21 里 `GAP_OPEN` 是假阳性（与 `DECISION_OPEN` 共用 `gates.mjs:310` 一个 ternary 发射点，按文本改 severity 会同时降级两条）。

**未钉住 38 个**（降级后 369/369 全绿）：ARTIFACT_UNKNOWN, CONTAINERS_TABLE_MISSING, EVIDENCE_INCONCLUSIVE, EVIDENCE_NO_PASS, EVIDENCE_PLAN_EMPTY, FRONTMATTER_INVALID, FRONTMATTER_MISSING, GAP_OPEN, LEASES_BROKEN, LOCK_UNREADABLE, MILESTONE_MISSING, SECTION_EMPTY, TASKS_BROKEN, TASKS_EMPTY, TASKS_PARSE, TASKS_TABLE_MISSING, TASK_ACCEPTANCE_EMPTY, TASK_CYCLE, TASK_DEPENDS_ON_SELF, TASK_ID_DUPLICATE, TASK_MILESTONE_EMPTY, TASK_NOT_DONE, TASK_NOT_READY_FOR_REVIEW, TASK_PARENT_CLOSED, TASK_PARENT_CYCLE, TASK_PARENT_DEPTH, TASK_PARENT_SCOPE, TASK_PARENT_SELF, TASK_PARENT_UNKNOWN, TASK_PRIORITY_INVALID, TASK_ROLE_INVALID, TASK_SCOPE_EMPTY, TASK_STATUS_INVALID, TASK_UNKNOWN, TASK_VERIFICATION_EMPTY, WRITABLE_FAIL, ACCEPTANCE_EMPTY, EVIDENCE_FAIL。

其中 23 个只靠 `blocking-checks.test.mjs` 的存在性断言命名，13 个靠其他文件的同样断言，2 个无断言（`EVIDENCE_INCONCLUSIVE` 0 次出现，`LOCK_UNREADABLE` 仅注释）。

**两个连带发现**：
1. `scripts/negative-controls.mjs --run` **从未跑通**：`unnamed=0` 时是空操作；有 unnamed 时 `:92` 传 `row.id`（字符串）给期望 `code.files` 的函数 → TypeError；即使修好，`row.files` 指向仓库本体，突变写回 `src/` 而套件跑在未突变副本里 → 会把每个 code 报成 GREEN 并**永久降级仓库**（隔离副本已复现）。我第一轮把它当交付物宣布过。
2. 它报 53/53 是**错的**：正则只认字面量 severity、看不见 5 个条件式 code，且 `grep -rl` 把注释当命名。真实 58 个 code、56 个有断言命名。

完整证据见 [`../research/01-negative-controls-pinned.md`](../research/01-negative-controls-pinned.md)。
