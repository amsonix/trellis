# 00 — 本地功能设计盘点（v0.9.95）

只读盘点，作为 04 合成票的本地底稿。范围：概念模型、生命周期、治理规则、规模与并发、接入面。
（不评实现质量；覆盖率/测试/fs 导入者属于前十轮。）

## 1. 概念模型

| 概念 | 定义 | 存放 |
|---|---|---|
| Stage | 9 个，由 gate 推导，不独立存字段 | `state.json` 投影 |
| Gate | G0–G7；G5 是每任务门，不定义项目 stage | `state.json` + 产物 digest |
| Artifact | PROJECT / RESEARCH / ARCHITECTURE / ROADMAP / TASKS / VERIFICATION / OPERATIONS / GLOSSARY / INVARIANTS + ADR；YAML front-matter；无独立 status（由 gate 投影） | `.trellis/*.md`、`docs/` |
| Task | ID/Milestone/Title/Role/Scope/Depends on/Acceptance/Verification/Status/Priority/Created/Parent/Source | `docs/TASKS.md` 单表 |
| Evidence | 每任务 append-only 分片；id/taskId/kind/uri/sha256/verdict/producedBy/commit/dirty/worktree | `evidence/T-*.jsonl` |
| Lease | 持有写域的声明；冲突拒绝 | `leases.json` + `leases.archive.jsonl` |
| Record | gap / decision，append-only add/resolve | `records.jsonl` |
| Report | 任务叙述归档 | `reports/<T>/` + `reports/index.jsonl` |
| Audit | 每次写命令追加 | `audit.jsonl` |

不变量（SPEC §14）：文件是真相源、ledger 是索引；无 pass 不 done；非产出者批准；并发不共享写域；门不能乱序；unavailable 不算 pass；写命令留审计；check/status 不写。

## 2. 生命周期与门

```text
intake → discovery → architecture → plan → ready → executing → integrating → releasing → maintained
```

| 门 | 批准角色 | 依赖产物 | 阻断 |
|---|---|---|---|
| G0 Scope | human | PROJECT | 缺/空章节、无 acceptance |
| G1 Research | architect, human | RESEARCH（可 waive） | 缺/空章节 |
| G2 Architecture | architect, human | ARCHITECTURE + ADR | 缺章节/缺 Containers 表 |
| G3 Plan | human | ROADMAP, TASKS, VERIFICATION | 无 milestone exit criteria；无任务表 |
| G4 Ready | coordinator, human | — | 空表、非法 role/status/scope、未知依赖、环、并发共享写域 |
| G5 Task review | reviewer | — | 任务非 done、无 pass、有 fail、inconclusive |
| G6 Integration | verifier, human | VERIFICATION | 有任务非 done 或无 pass |
| G7 Release | human, operator | OPERATIONS（按 profile） | 缺 deploy/rollback/monitoring/runbook |

关键规则：
- 批准记录产物 **digest**；依赖产物变更 → 门 **STALE**，后续门拒绝，必须按顺序重批。
- 只有 human 可 **waive**，需书面理由；**waiver 不会过期**。
- TASKS digest 只覆盖任务结构（不含 status），所以 claim/finish 不会让计划门过期；新增/改形会。
- follow-up：继承父 milestone、scope 在父内、依赖父、≤3 子、≤2 层；不 stale G3/G4。
- profile（generic/web-app/library/cli）选择必备产物；RESEARCH 在所有 profile 可选（但缺 RESEARCH 批 G1 需 waive）。
- init --empty-tasks：top-down bootstrap，G2 前 task add 拒绝（human 可 --force）。

## 3. 角色与信任

7 角色：human / coordinator / architect / executor / reviewer / verifier / operator。
每个角色有"可写/可批/不可"。

**已知边界（SPEC 明说）**：
- `--by role:name` 是自述字符串；`TRELLIS_AGENT` 只是归因，不是凭证。
- 只强制：gate 批准角色、claim 角色、任务状态转移、claim 与 guard commit 的 scope。
- **不强制磁盘文件级写**；guard 是提交时检查；手改文件可绕过。
- lease 对不跑 guard 的写者是劝告性的；不是内核锁、不是安全边界。

## 4. 规模、存储与并发

- 真相源是 Markdown，写进 Git；JSON 是索引/审计（可 `reindex`）。
- 单写者本地文件 + 每项目 `.trellis/.lock` 进程锁 + 原子 JSON 写；无 server / 无 SQLite（都列为未实现）。
- 列表/响应已加上限：`next` 10 条、attention 50、`task list`/`record list`/`evidence list` 分页、文本裁剪。
- 并发原语只有 **scope**：无显式"可并行"声明；依赖只用于真实顺序，不用于串行化目录重叠。

## 5. 真实使用现场（mote / kinemo，只读）

| 指标 | 值 |
|---|---|
| 阶段 | executing（G0–G3 passed, G4 waived, G5–G7 pending） |
| 任务 | 1,482（1,419 done, 5 in_progress, 16 todo, 42 canceled） |
| `TASKS.md` | 4.58 MB；最大行 20.9 KB → 健康检查已报 BOARD_LARGE / ROW_TOO_LARGE |
| 证据分片 | 1,338 个 `.jsonl` |
| 记录 | 320 条（5 open；带 `fromTask` 仅 13 条 → fromTaskCoverage 4） |
| 审计 | 7,515 行 |
| check | 8 pass / 42 warn / 17 fail |

17 fail 的构成（7 类）：
1. `GATE_STALE` ×4（G0–G3 在文档变更后未重批）
2. `SECTION_MISSING` ×10（ARCHITECTURE.md）
3. `CONTAINERS_TABLE_MISSING` ×1
4. `SECTION_MISSING` ×1（GLOSSARY Terms）
5. `TASK_SCOPE_OVERLAP` ×1（T-1485 与 T-1496 共享 `crates/kinemo-cabi/src/render`）
42 warn 多数是"done 任务仍等待已取消的 T-034b"。

## 6. 接入面

- CLI `trellis`：读/写命令，JSON envelope + 人工输出，退出码 0/1/2/3/4。
- MCP `trellis-mcp`：默认只读；写工具需 `TRELLIS_MCP_WRITE=1`；永不做门批准。
- Agent skill：`init` 写 `.agents/skills/trellis/SKILL.md`，教 5 步主循环。
- A2A export（`a2a serve`、`export --a2a`）。
- 版本：`PROTOCOL_VERSION` + `SCHEMA_VERSION`；`release-check` 校验 tag/CHANGELOG。

## 7. 设计张力（本地观察，待外部对照）

1. **自述身份**：角色与批准者校验有规则，但 agent 可写任意 `--by`。→ 依赖自觉。
2. **单人门槛**：走到 executing 需 G0–G4 + 多份产物；waive 只能 human。agent 单人项目里"human"与"agent 的操作者"同一人。
3. **证据只查存在与 verdict**：pass 由执行者自填；不验证证据来源/可重放。
4. **waiver 永不失效**：例外可长期存在。
5. **Markdown 单表规模**：千级任务时 4.58 MB，靠分页/裁剪缓解，是真相源形态的固有代价。
6. **记录不强制关联任务**：320 条里 13 条带 `fromTask`，决策难追溯回任务。
7. **门/检查码多**：58 个阻塞码、84 个错误提示；学习成本与疲劳风险。
8. **单写者本地**：无多机/多人并发；团队协作靠共享文件系统外的东西。
