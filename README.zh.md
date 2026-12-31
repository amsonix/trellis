# Trellis

[English](README.md) | **中文**

[![CI](https://github.com/amsonix/trellis/actions/workflows/ci.yml/badge.svg)](https://github.com/amsonix/trellis/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

**面向 agent 的项目构建协议。**

它不教 agent 怎么写代码，而是在每一步告诉它：

1. **这个项目处于哪个阶段？**
2. **现在必须存在哪份产物？**
3. **「完成」指什么，用什么证据证明？**
4. **这个角色可以写哪些路径？**
5. **下一步做什么，由谁批准？**

协议本身是一个小而零依赖的 Node.js 库与 CLI，所有内容放在项目里的一个固定目录：

```text
<project>/.trellis/
```

其中的 Markdown 产物是事实来源；`state.json`、`evidence/T-*.jsonl`（每任务一个仅追加分片）、`leases.json`（仅活跃租约）
和 `leases.archive.jsonl`（已释放租约）是账本。`init` 可以跑在已有项目上：它创建 `.trellis/`，并一次性写入
agent skill 到 `.agents/skills/trellis/SKILL.md`。它从不覆盖已存在的文件。

```text
intake → discovery → architecture → plan → ready → executing → integrating → releasing → maintained
```

> 规范文档 [`SPEC.md`](SPEC.md) 为英文，并以英文版为唯一权威。

---

## 快速开始

需要 Node.js 20 或更新版本，没有运行时依赖。

```bash
git clone https://github.com/amsonix/trellis.git
cd trellis
npm test

# 创建项目的管理目录（新项目或已有项目）
node bin/trellis.mjs init /tmp/demo

# 可选：选择 profile 或显示名
node bin/trellis.mjs init /tmp/demo --profile web-app --name demo

# 查看状态
node bin/trellis.mjs status --dir /tmp/demo
node bin/trellis.mjs check --dir /tmp/demo
node bin/trellis.mjs next --dir /tmp/demo --role architect

# 批准第一个 gate（由人执行，不是执行者）
node bin/trellis.mjs gate G0 --approve --by human:alice --dir /tmp/demo
```

或者直接从仓库安装——不需要 npm registry：

```bash
npm install -g github:amsonix/trellis
trellis --help

# 或者临时运行一次
npx github:amsonix/trellis --help

# 或者从本地克隆安装
npm link
```

包还没有发布到 npm；`@amsonix/trellis` 是预留给以后发布的。推送 `v*` tag 会
自动构建并上传 tarball（见 [`docs/release.md`](docs/release.md)），用它的 URL
安装：

```bash
npm install -g https://github.com/amsonix/trellis/releases/download/vX.Y.Z/amsonix-trellis-X.Y.Z.tgz
```

---

## Trellis Console 与本地交接

在包含这些改动的源码目录，用 POSIX shell 创建一个独立空项目。已有项目可跳过初始化，将两个命令的目录指向主工作区。

```sh
node bin/trellis.mjs ui --help
node bin/trellis.mjs run --help
demo=$(mktemp -d)
node bin/trellis.mjs init "$demo" --empty-tasks --name console-demo
node bin/trellis.mjs run --dir "$demo" --json
node bin/trellis.mjs ui --dir "$demo" --port 0
```

打开终端输出的 `http://127.0.0.1` 地址并保留分配的端口。前台每两秒刷新项目状态。
可从 Inbox 跳到任务，按编号搜索或按状态筛选，再查看租约、验收条款、证据与报告。空板没有可分发任务。
Runtime 控制区可预览并启动本机分配，然后暂停后续分发或取消当前运行。分配格式为
`T-001:codex:model-id` 或 `T-001:dsh:configured`。预览生成短时一次性授权，绑定当前 `next` 候选、任务写域、
宿主和模型选择及运行限制。启动复用 `trellis run --assign ... --authorize ...` 的授权校验。每个接受或拒绝的控制动作，
都会用固定逻辑身份 `operator:local` 将任务编号、写域、脱敏计划摘要和结果写入项目审计账本，不记录系统账号或任意请求输入。暂停阻止后续分发，不会冒称在途宿主已退出。
取消会向活动进程树发送停止信号，只有观察到进程退出后才报告结束；无法确认停止时应检查租约与证据。Console 仍仅绑定 IPv4 回环，
不提供远程 Worker 或多用户访问。用 Ctrl-C 停服，使用原端口重启后，已打开的页面会自动重连。

`trellis run` 默认预览可新领的执行任务。单独传入 `--assign` 仍是预览。
先审阅计划、数据访问范围和潜在费用，明确同意后才可加 `--authorize` 重复执行。
Codex 接受请求的模型名，DSH 只接受 `configured`。两种适配器对模型身份均报告 `verified: false`。

**第三次授权实测（2026-12-29）** 的独立复核（RP-026）确认交接成功。Codex 的五个响应均对应
`gpt-6.3-astra`，DSH 两个回合各自的末步均对应 `hy4-flash`，其余 27 步的路由未知。
上游宿主回合重叠 27.634 秒，无法据此推断两个模型同时推理。下游结果为 `(19 + 4) × 6 = 138`，
更改任一输入后，独立验算均拒绝旧答案。正式 Gate 审批另行处理。

参阅[本机 Runtime 控制复现](examples/local-runtime-control.md)、[离线交接复现](examples/agent-handoff.md)、[宿主配置与限制](examples/host-orchestrator.md)和[安全说明](docs/security-model.md)。

## 它会创建什么

```text
<project>/.trellis/
  PROJECT.md                   问题、用户、范围、非目标、约束、验收标准
  README.md                    协议根的快速开始
  docs/RESEARCH.md             问题、先行实践、未知项、风险
  docs/ARCHITECTURE.md         上下文、容器、组件、数据、接口、故障、安全、部署、可观测性、待定问题
  docs/ROADMAP.md              里程碑，每个都有退出条件
  docs/TASKS.md                任务表：写域、依赖、验收、验证
  docs/VERIFICATION.md         策略、判定基准、夹具、证据
  docs/OPERATIONS.md           部署、回滚、监控、运行手册
  docs/GLOSSARY.md             术语
  docs/INVARIANTS.md           绝不能破坏的东西
  docs/adr/0001-....md         第一个架构决策
  state.json                   gate 账本与审计
  evidence/T-*.jsonl            按任务的证据分片（仅追加）
  evidence/archive/T-*.jsonl    压缩归档的已撤回记录
  leases.json                  活跃写租约（执行时的约束）
  leases.archive.jsonl         已释放租约（仅追加）
```

profile 决定哪些产物是必需的。它**可选**，默认是 `generic`。

它还会在 `.trellis/` 之外一次性写入 `.agents/skills/trellis/SKILL.md`：这就是告诉
agent 运行时如何操作本项目的 skill（见 [Agent skill](#agent-skill)）。

| Profile | 用途 | 必需产物 |
|---|---|---|
| `generic` | 任意项目（默认） | `PROJECT`、`ARCHITECTURE`、`ROADMAP`、`TASKS`、`VERIFICATION` |
| `web-app` | 面向用户的应用 | 以上全部，加上 `OPERATIONS` 和 `RESEARCH` |
| `library` | 可复用的包 / SDK | 核心五项加 `RESEARCH`；`OPERATIONS` 可选 |
| `cli` | 命令行工具 | 核心五项加 `RESEARCH`；`OPERATIONS` 可选 |
| `solo` | 单人 agent 项目（活跃 gate：G0、G3、G6、G7） | `PROJECT`、`ROADMAP`、`TASKS`、`VERIFICATION`；架构/调研可选 |

`--name` 也是可选的，默认取项目目录名。`--task-id-mode hash` 让新任务使用 `T-<8位小写十六进制>`（默认 `seq` 仍用 `T-001`）。审批/waiver 可用 `TRELLIS_SIGNING_KEY` 的 Ed25519 私钥签名，人类用 `trellis trust add --role <role> --key <公钥.pem> --by human:<name>` 登记受信公钥，`check`/`doctor` 报告 `SIGNATURE_OK`、`SIGNATURE_UNTRUSTED`、`SIGNATURE_INVALID` 或 `TRUST_CORRUPT`。

新审批和豁免保留声明的 `principal`，`osUser` 默认为 `null`。`init` 仍向调用方返回绝对路径，审计只记 `.` 和 `.trellis`。新 Git 证据的 `worktree` 相对于项目目录。历史记录不会自动脱敏或重签。分享任务板前，请检查历史内容、显式指定的 Agent 和会话标识、验证日志中是否有敏感信息。

`--minimal` 只写入 profile 要求的产物，加上 `README.md`、主技能和 `AGENTS.md` 指针；可选产物、起始 ADR、阶段 guide 和 companion skills 延后。`check` 会把延后的可选产物报为警告，需要该产物的 gate（例如 G1 需要 `RESEARCH`）仍会拒绝，直到补齐或豁免。之后用 `trellis skill sync --force` 安装延后的技能文件，用 `trellis doc scaffold <ID> --by <role>:<name>` 补齐文档。

---

## Agent skill

`init` 会把 skill 写到 `.agents/skills/trellis/SKILL.md`。读取 `.agents/skills/` 约定的
运行时（DSH 就是其中之一）会在打开项目时自动加载它，于是 agent 从 `status` 和
`next` 出发，而不是靠猜当前阶段。skill 旁还带 G0–G7 的方法指南
（`.agents/skills/trellis/references/g0-project.md` … `g7-release.md`）：用
`trellis guide G1`（或 `trellis guide RESEARCH`）读取，`brief` 会给出当前阶段的 guide
并把已安装的路径放进 `read`。guide 只是建议，不新增内容阻塞检查。

`init` 还会安装五个 model-invoked companion skill：`trellis-research`（G1 外部
调研 → `RESEARCH.md`）、`trellis-inquiry`（人类决策树 → 现有产物 + 全局 record）、
`trellis-domain`（术语/不变量/ADR → GLOSSARY/INVARIANTS/ARCHITECTURE/ADR）、
`trellis-review`（G5/G6 两轴评审 → 证据/记录/任务报告）、`trellis-debug`（bug
任务先造红循环 → 证据账本/任务报告）。它们使用宿主自己的联网/文件/子 agent
工具（Trellis core 不联网、不含 LLM），不另造文档；它们是薄入口，只指向对应
gate guide（方法唯一真源）；哈希与 guide 一起记在 `state.skill.files`，`doctor`
报 `SKILL_FILE_OK/DRIFT/MISSING/UNTRACKED`。

skill 里是真正要紧的规则：先 claim 任务再写它的写域；`done` 报告之前先记录通过
证据；卡住时只问一个问题；绝不为自己的产出批准 gate。同样的 brief 也可以直接从
CLI 打印：`trellis brief --role <role>`。

要让它对所有项目可用，可以装到用户级目录：

```bash
mkdir -p ~/.agents/skills
cp -R skills/trellis ~/.agents/skills/trellis
```

---

## MCP 服务

`bin/trellis-mcp.mjs` 是一个零依赖的 stdio MCP 服务。默认是 core 日常循环工具集：
15 个读工具（`trellis_status`、`trellis_check`、`trellis_next`、`trellis_brief`、
`trellis_context`、`trellis_guide`、`trellis_report`、`trellis_task_list`、`trellis_task_show`、
`trellis_evidence_list`、`trellis_record_list`、`trellis_record_show`、
`trellis_verify`、`trellis_lease_status`、`trellis_search`）。

设置 `TRELLIS_MCP_WRITE=1` 后追加 11 个 core 写工具：`trellis_task_add`、
`trellis_task_edit`、`trellis_task_claim`、`trellis_task_finish`、
`trellis_task_report`、`trellis_task_ask`、`trellis_task_answer`、
`trellis_evidence_add`、`trellis_record_add`、`trellis_record_resolve`、
`trellis_lease_release`。

需要完整 43 工具面时显式设置 `TRELLIS_MCP_TOOLSET=full`：其余读工具
（`trellis_doc_list`、`trellis_doc_show`、`trellis_doc_check`、
`trellis_plan_coverage`、`trellis_task_reports`、`trellis_task_report_show`、
`trellis_profile_list`、`trellis_export_a2a`）与写工具（`trellis_init`、
`trellis_adr_new`、`trellis_task_start`、`trellis_task_report_save`、`trellis_task_cancel`、
`trellis_task_recover`、`trellis_evidence_retract`、`trellis_reindex`、
`trellis_compact`）。

对已确认的审阅稿，`trellis_task_add` 支持用 `change: "new"` 同时新建变更并登记任务。
已有开放变更可传 `change: "C-001"`。单独新建变更使用 CLI `trellis change add`。

gate 批准**故意不暴露**：批准者不能是产出这项工作的角色，这个决定留在 CLI 里。

DSH 配置：

```yaml
- id: mcp-trellis
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: trellis
    transport: stdio
    command: node
    args: ['/absolute/path/to/trellis/bin/trellis-mcp.mjs']
    env:
      TRELLIS_MCP_WRITE: '1'
```

项目目录依次取工具参数、`TRELLIS_DIR`、当前目录。

---

## 循环

`trellis next` 就是循环契约。它要么返回一批可以直接执行的任务，要么返回一个带原因
的停止：

```json
{ "kind": "tasks", "tasks": [ ... ], "needsUser": false, "reason": null }
{ "kind": "gate",  "gate": { ... }, "needsUser": true,  "reason": "gate G3 (Plan) needs approval" }
```

运行时循环：执行 `tasks` 批次 → 每个任务 claim → 记录证据 → `report --state done`
→ 再调 `next`。只有 `needsUser` 为 true 时才停——gate 审批、任务评审、失效的批准、
被阻塞的任务或失败的检查。就绪的工作不等任何人，需要决策的才等。

`status` 只返回下一步摘要（kind、reason/command、候选数量），不重复嵌入任务卡片；
可执行候选只以 `next.tasks` 为准。JSON 中的 `status.next.tasks` 不再返回；需要任务卡片时
必须调用 `next`。这保持 `status` 为紧凑快照、`next` 为唯一候选集接口。

`trellis context` 是统一的只读入口：一次返回阶段与 gate、带 read set 的 `next`
候选任务、进行中的任务及其租约和未决 record、全部未决 record、已持有的租约、
阻塞检查和下一条具体命令。它复用 `status`、`next`、`brief` 与
`task show --context` 的同一份状态，不写入账本。在终端中默认渲染紧凑 panel；
`--panel` 强制启用，`--json` 始终优先。

写入通过 `.trellis/.lock` 串行：两个 Agent 同时 claim、记证据或提问时会排队，
而不是互相覆盖。超过 20 秒的锁视为陈旧，会被接管；持锁期间每 5 秒刷新一次时间戳。

审计条目追加到 `.trellis/audit.jsonl`；`state.json` 只保留最近 200 条。设置
`TRELLIS_STRICT=1` 后，`task claim` 在 `G4` 之前会直接拒绝，而不只是警告。设置
`TRELLIS_AGENT` 会给租约、证据和审计打上 worker 标识（用于归因，不是认证）。
`TRELLIS_MAX_LEASES=2` 限制单个 actor 能持有的租约数；`next --limit N` 限制
单批返回的任务数。

`TRELLIS_DIR` 提供默认项目目录（显式 `--dir` 或位置参数优先），`TRELLIS_ACTOR`
补齐缺失的 `--by`，`TRELLIS_SESSION`（或 `--session`）标记 agent session。
这些只是输入默认值，不是权限：角色、human-only 和审批独立性检查仍会执行，
`meta.defaults` 标明实际使用的目录和操作者默认值。显式 `--session` 的作用域是本次调用及其验证子进程。

多人协作时，`trellis context --role executor:alice` 优先推荐 Alice 当前会话和本人持有的任务，并展示通过 Source 关联的定论。G5 预检遇到失败证据时，按提示运行 `trellis verify <任务 ID>`。G6 后追加任务导致集成审批失效时，先执行和评审新任务，再重批 G6。未取消任务的 G5 豁免过期会阻断 G6 和 G7。

设置 session 后，`task start` 将任务指针写入 `.trellis/sessions.json`。之后 `task show`、
`lease heartbeat` 和 `task finish` 可以由启动它的 actor 省略任务 ID。该绑定只是
投影，每次读取都会用任务板和租约重新验证：任务完成、取消、恢复，租约释放或被接管，
session 过期（`TRELLIS_SESSION_TTL_MINUTES`，默认 720），或换到另一个项目目录后
都不再生效。同一 session 启动第二个任务会被拒绝（`SESSION_ACTIVE_TASK`），而不是猜测；
并行工作请使用不同 session。

`trellis scope suggest` 读取提到该任务的提交（`git log --grep`），给出文件级
写域建议。默认只读；`--apply --by <role>:<name>` 会写回任务板，且只允许收窄。

`trellis compact` 会把证据事件日志折叠成每条记录一行，并在 `audit.jsonl` 超过
5 MB 时轮转；`--dry-run` 只报告大小。`--archive-retracted <天数>` 会把超过该
天数的已撤回证据移到 `evidence/archive/T-*.jsonl`；通过或失败的证据不会被归档，
因为验证还需要它们。`--board-only` 只压缩任务板，不改写 evidence、不轮转 audit、
不清理日志；它隐含 `--board`，不能与 `--archive-retracted` / `--logs-keep` 同用。

Spec Kit 用户可以用 [`examples/spec-kit/`](examples/spec-kit/) 把 `tasks.md`
清单接进任务板：Spec Kit 管规格与计划，Trellis 记谁在做、凭什么算完成。
映射与 hook 示例见 [`docs/integrations/spec-kit.md`](docs/integrations/spec-kit.md)。

---

## A2A 导出

`trellis export --a2a --json` 把任务板投影成 A2A 的任务生命周期，供支持 A2A
的运行时读取：

| Trellis | A2A |
|---|---|
| `todo`、`ready` | `submitted` |
| `in_progress`、`review` | `working` |
| `blocked` | `input-required` |
| `done` | `completed` |

Trellis 的状态、角色、写域、依赖、验收和验证方式都保留在
`metadata.trellis` 下；导出是只读的。导出还带有派生的 `context` 摘要（阶段、
下一个 gate、任务计数、未决 record、已持有租约）、每个任务的 `commands`
（`show`、`start`、`claim`、`finish`）以及已持有的租约，A2A 运行时不需要自己
重建这些字符串。这些字段每次调用都重新计算，不会被存储。

---

## 生命周期

| Gate | 阶段 | 批准者 | 含义 |
|---|---|---|---|
| **G0 Scope** | intake | human | 问题、用户、范围、非目标、约束、验收标准都已显式写出 |
| **G1 Research** | discovery | architect、human | 先行实践、未知项和风险已写下并有人负责 |
| **G2 Architecture** | architecture | architect、human | 上下文、容器、组件、数据、接口、故障、安全、部署、可观测性 |
| **G3 Plan** | plan | human | 每个里程碑都有退出条件；每个任务都有验收与验证 |
| **G4 Ready** | ready | coordinator、human | 任务图无环；并发任务不共享写域 |
| **G5 Task review** | executing | reviewer | 只有通过证据支撑其验收，任务才算完成 |
| **G6 Integration** | integrating | verifier、human | 所有任务完成并通过验证 |
| **G7 Release** | releasing | human、operator | 部署、回滚、监控和运行手册都已写下 |

gate 只能由 **人类豁免（waive）**，且必须给出理由，豁免会记入审计日志。

批准时会记录该 gate 所依赖产物的摘要。之后如果这些产物变了——`PROJECT.md`、
`ROADMAP.md`、任务结构、ADR——gate 就变成 **stale**：`check` 报 `GATE_STALE`，
后续 gate 被拒绝，`status` 标记为 `STALE`。默认按顺序重新批准，人类可写明理由并显式豁免。
任务状态变化、行尾空白和换行格式的变化不会让 gate 失效。G3 只随计划形状变化（ROADMAP/VERIFICATION）；coordinator/human 新增计划内任务或合法 follow-up 时，仅刷新当前有效且未签名的 G4。已签名任务图变化、executor 普通新增计划任务均需重批 G4。新增 ADR 仍会让 G2 变 stale。profile 也可以用 `gates` 选择活跃 gate（`solo` 跳过 G1/G2/G4/G5）。

---

## 命令

```text
trellis init [project-dir] [--profile <generic|web-app|library|cli|solo>] [--name <name>] [--minimal] [--agents-md] [--task-id-mode seq|hash]
trellis status [dir] [--json]
trellis check [dir] [--stage <stage>] [--json]
trellis next [dir] [--role <role>] [--limit <n>] [--json]
trellis brief [dir] [--role <role>] [--json]
trellis context [dir] [--role <role>] [--inbox [--limit <n>] | --approval [--limit <n>] | --from-proposal <file|-> (--edits <json> | --reconcile [--edits <json>]) [--decision <R-NNN>] [--milestone <M0>] [--limit <n>] | --requirement <text> [--scope <paths>] [--milestone <M0>] [--limit <n>] [--proposal [--draft-tasks <json> | [--exit <n>] [--acceptance <a>] [--verification <v>]]]] [--panel] [--json]
trellis report [dir] [--json]

trellis gate <G0..G7> --approve --by <role>:<name> [--task <T-NNN>] [--note <text>]
trellis gate <G0..G7> --waive   --by human:<name> --reason <text> [--task <T-NNN>] [--until <ISO date> | --permanent]

trellis task list [dir] [--json]
trellis record add --from-proposal <file|-> --by <role>:<name>
trellis proposal show <R-NNN> [--json]
trellis proposal status <R-NNN|T-NNN|C-NNN|M0> [--json]
trellis proposal impact <R-NNN|T-NNN|C-NNN|M0> --requirement "<变更>" [--scope <路径>] [--json]
trellis proposal diff <R-NNN> <R-NNN> [--json]
trellis proposal extend <R-NNN> --requirement "<变更>" [--edits <json>] [--draft-tasks <json>] [--milestone <M0>] [--json]
trellis proposal revise <R-NNN> (--edits <json> | --reconcile [--edits <json>]) [--milestone <M0>] [--limit <n>] [--json]
trellis task add --from-decision <R-NNN> --change <new|C-NNN> --by <role>:<name>
trellis task add --from-proposal <file|-> --decision <R-NNN> --change <new|C-NNN> --by <role>:<name>
trellis task add --title <text> --scope <paths> --acceptance <text> --verification <text> \
                   [--role <role>] [--milestone <M0>] [--depends-on <T-NNN>] \
                   [--priority <high|medium|low>] [--follow-up-of <T-NNN>] \
                   --by <role>:<name>
trellis task claim <T-NNN> --by <role>:<name> [--dir <dir>]
trellis task start <T-NNN> --by <role>:<name> [--paths <a,b>] [--dir <dir>]
trellis task ask <T-NNN> --question <text> --by <role>:<name>
trellis task answer <R-NNN> --decision <text> --follow-up required|none --by human:<name>
trellis task recover <T-NNN> --by human:<name> --reason <text> [--to ready|todo]
trellis task cancel <T-NNN> --by human:<name> --reason <text>
trellis task finish [T-NNN] --run <command> (--clear | --disposition clear | --gap <text> | --decision <text>) --by <role>:<name>
trellis task report <T-NNN> --state <todo|ready|in_progress|review|blocked|done> [--note <text>] [--by <role>:<name>]

trellis evidence add --task <T-NNN> --kind <kind> --uri <file|url|commit> \
                              --verdict <pass|fail|inconclusive> --by <role>:<name>
trellis evidence retract <EV-id> --by <role>:<name> --reason <text>
trellis evidence list [--task <T-NNN>] [--json]
trellis verify <T-NNN> [--json]

trellis lease status [--json]
trellis lease release <T-NNN> --by <role>:<name>
trellis guard commit --task <T-NNN> (--staged | --paths <a,b>) [--observe] [--dir <dir>]
trellis reindex [dir] [--json]
trellis compact [dir] [--dry-run] [--archive-retracted <days>] [--board] [--board-only] [--json]
trellis export --a2a [dir] [--json]
trellis scope suggest --task <T-NNN> [dir] [--apply --by <role>:<name>] [--json]
trellis profile list [--json]
trellis doctor [dir] [--json]
trellis help [command] [subcommand]
trellis completion <bash|zsh|fish> [--json]
```

Shell 补全由同一份命令表生成：`source <(trellis completion bash)`、`source <(trellis completion zsh)`（需要 `compinit`）或 `trellis completion fish | source`。

`trellis report` 回答「项目到哪一步了、卡在哪」：gate 与任务计数、按里程碑从任务板
派生出的进度、阻塞检查、被阻塞的任务、标了 done 却没有通过证据的任务，以及超过
24 小时的租约。

运行 `trellis context --inbox` 集中查看当前 Gate、待人工裁决的需求与任务问题、待跟进决议、
未关闭的 gap、失败检查和租约冲突。每组默认显示 5 条，加 `--limit 0` 展开全部，
加 `--json` 读取 `data.inbox`。MCP 调用 `trellis_context` 时传 `{"inbox":true}`。

运行 `trellis context --approval` 审阅 `next` 当前选中的 Gate。沿用待办视图的 `--role`，
可查看待审文件、上次批准后变化的材料、可审批角色和阻塞项。G5、G6 展示本次检查的证据，
G7 展示 G6 当时的结论。阻塞时按提示排查，加 `--limit 0` 查看完整列表。宿主可用 `--json`
读取 `data.approval`，或调用 `trellis_context` 并传 `{"approval":true}`。当前步骤没有 Gate 时
返回 `approval: null`。审批前刷新请求，由独立审批人核对后通过 CLI 执行。

按提示运行 `trellis record show R-001` 查看全文和两条人工裁决命令模板。选择 `required` 后，
待办会提示用 `RECORD#R-001` 关联任务。任务的 Source 包含该引用后，待办消失。
如果关联任务全部取消，待办会再次提醒复核。

收到新需求，先澄清范围和验收条件，再查看可能承接的工作。

```bash
trellis context --requirement "批量导出报表" --scope src/export --milestone M1 --limit 3
```

范围或里程碑待定时，只传 `--requirement` 即可。只读结果展示各状态的相关任务、来源、依赖、
记录与决议、变更、里程碑验收项、租约重叠和可能受影响的审批。结合命中原因判断能否复用任务。
`--limit 0` 展开各组全部命中，`--json` 在 `data.intake.assessment` 返回结构化结果。

加 `--proposal` 可直接输出审阅稿。先用一句需求起草，再按待确认问题补齐信息。
开头的差异摘要（JSON 中的 `intake.proposal.diff`）列出拟新增任务、可能并行写入的路径、
前置依赖和登记前后有 Source 关联的验收项数量。指定 `--exit` 时核对编号、勾选状态，
再判断任务的验收条件能否满足该项要求。

```bash
trellis context --requirement "批量导出报表" --proposal \
  --scope src/export --milestone M1 --exit 1 \
  --acceptance "每份选中的报表各生成一个 CSV" --verification "node --test"
```

拆成多项时可传 `--draft-tasks '[{"title":"导出接口"},{"title":"下载界面","dependsOn":["P1"]}]'`。
MCP 的 `trellis_context` 支持 `proposal: true` 和数组 `draftTasks`。CLI 加 `--json` 可取
`data.intake.proposal` 及其审阅稿 `text`。在上面的完整示例末尾加 `--json > draft.json`，即可用文件提审。
也可将 `--json` 输出直接通过管道交给 `trellis record add --from-proposal - --by coordinator:kim`。

G4 后新增范围时，先核对方案。以下命令中的 ID 请换成实际返回值。

```bash
trellis record add --from-proposal draft.json --by coordinator:kim
trellis proposal show R-001
# 开发者确认接受这份拆分后亲自执行
trellis record resolve R-001 --resolution "同意按原方案登记" --follow-up required --by human:alice
# 协调者核对裁决，再创建变更和任务
trellis task add --from-decision R-001 --change new --by coordinator:kim
```

`task show` 对多行决策显示首行、裁决和原文入口。提审后，即使原文件已删除，也可用
`proposal show R-001` 找回方案、版本历史和裁决。历史纯文本决议用 `record show` 查看，
以 `--from-proposal draft.json --decision R-001` 登记。原文件丢失时，重新提审并请开发者确认。
提审前为每项补齐标题、范围、验收、验证方式和开放的里程碑验收项。`--change new` 根据已确认的需求、
路径和验收条件创建变更。已有开放变更覆盖全部路径时，改用 `--change C-001`。登记时自动把 `P1` 等依赖
替换为实际 ID，并在 Source 关联决策、里程碑验收项和变更。JSON 返回的 `change`、`changeCreated`、
`ids` 和 `nextCommand` 可用于核对结果。执行 `trellis next --role executor --json` 查看当前可领取的任务。

用 `trellis proposal status R-001` 追踪需求历次裁决、关联变更、任务和 G5 评审。
也可以从任务、变更或里程碑反查，例如 `trellis proposal status M1 --json`。
每份需求单独列出任务完成数、当前证据、编号验收项覆盖和下一步。MCP 调用
`trellis_status` 时传入 `{"proposal":"M1"}` 即可查询。

登记后如果需求变化，可以先预览需要复核的工作。

```bash
trellis proposal impact R-001 --requirement "保留 CSV 并新增 Excel 导出" --scope src/export
```

MCP 调用 `trellis_status` 时传入 `{"proposal":"R-001","impact":"保留 CSV 并新增 Excel 导出","scope":"src/export"}`。
省略范围会从全部未取消的关联任务出发。核对下游依赖、直接父子任务、里程碑退出项、已有证据和
不同操作对审批的影响。新增范围经开发者确认后再登记。

已完成任务的 `tasks[].review` 会建议保留原验收、补充验证、回归下游或核对父子范围。
按任务的 `verification` 实际复测，用 `trellis verify T-002` 检查已登记证据。若确认 CSV
违反原编码约定，可在 `review.reopenPreview` 中填入协调者名称和原因预演重开。新编码规则
和 Excel 支持作为增量提审。
JSON 中的 `reviewPlan` 会汇总这些处理项并重复增量起草命令，供开发者确认。它不会登记任务，
也不会批准 gate。

假设 `R-001` 已登记 CSV 导出 `T-002` 和下载页 `T-003`，里程碑的第 1 项仍开放。
保留导出任务、修改下载页并新增 Excel 任务，可一次提交增量稿供开发者审阅。

```bash
trellis proposal extend R-001 --requirement "保留 CSV 并新增 Excel 导出" \
  --edits '{"T-003":{"acceptance":"下载包包含 CSV 和 XLSX","dependsOn":["T-002","P1"]}}' \
  --draft-tasks '[{"title":"Excel","scope":"src/export/excel","exit":1,"acceptance":"导出有效 XLSX","verification":"npm test","dependsOn":["T-002"]}]' \
  --json | trellis record add --from-proposal - --by coordinator:kim
```

仅修改时省略 `--draft-tasks`，仅新增时省略 `--edits`。MCP `trellis_context` 使用
`extend: "R-001"`、`requirement`、`edits` 和 `draftTasks`。只可改直接关联、未领取的
`todo` 或 `ready` 变更任务的验收、验证方式和依赖。`dependsOn` 替换整份依赖列表。
若新决议为 `R-002`，用 `trellis proposal diff R-001 R-002` 核对差异。开发者对新决议确认
`--follow-up required` 后，执行 `trellis task add --from-decision R-002 --change new --by coordinator:kim`。
`updated` 列出修改内容，`ids` 给出 `P1` 的实际编号。

登记前若开发者要求缩小范围，可直接修订完整稿并提交新决议。

```bash
trellis proposal revise R-001 --edits '{"P1":{"scope":"src/export/csv"}}' --json | \
  trellis record add --from-proposal - --by coordinator:kim
trellis proposal diff R-001 R-002
```

多项方案可用 `{"P2":null}` 删除 P2，依赖按原编号调整。查看 `intake.proposal.revision` 中的字段差异与编号映射，
再看 `diff` 中重算的验收项覆盖。沿用上面的确认和登记步骤，换成新决议 ID。
开发者将修订稿裁决为需要跟进后，系统会阻止批量登记关联的旧稿。`proposal diff` 比较直接父子稿时会追踪编号变化，
其他版本按各稿显示编号比较。

两份已确认的修订稿争用同一条尚未登记任务的原决议时，批量登记会返回 `PROPOSAL_CONFLICT`。
用 `trellis context --inbox` 找到冲突编号，用 `trellis proposal diff R-002 R-003` 核对。若选 R-002，执行以下命令提审。

```bash
trellis proposal revise R-002 --reconcile --json | \
  trellis record add --from-proposal - --by coordinator:kim
```

新稿只沿用选中版本的任务，可用 `--edits` 补充修改。开发者核对所有版本的跟进要求并确认后，
用新决议编号登记。

MCP 提审向 `trellis_record_add` 传 `proposal` 对象和 `by`。向 `trellis_record_show` 传 `record`
和 `proposal: true` 恢复，或传 `compareTo` 比较。修订时向 `trellis_context` 传 `fromDecision`
及 `edits` 或 `reconcile: true`。开发者确认后向 `trellis_task_add` 传 `fromDecision`、`change` 和 `by`。
`change` 填 `"new"` 或已有的开放变更编号。若裁决调整了范围，先核对修订方案。无需后续工作时用
`--follow-up none` 关闭决策。计划内细化可直接用 `--parent` 或 `--follow-up-of`。

`trellis task add` 校验 milestone、角色、验收标准、验证方式和写域，再把任务追加到
`.trellis/docs/TASKS.md` 并记录审计事件。用 `--depends-on` 声明前置任务。

G0 的项目验收使用稳定编号；任务的 `Source` 指明它服务的上游条目（G0 验收、G1 结论、
G2 ADR、G3 Roadmap 出口）以及账本对象。精确语法与校验规则以 [SPEC.md](SPEC.md) §7
为准；`plan coverage --strict` 检查 gate 阻塞的连线，`task show --context` 会加载任务
所引用的文档。这与任务自身的 `A1/A2` 验收不同：后者由 `evidence --proves` 逐项证明。
旧项目没有编号的验收仍可读，但会显示为未追溯，需逐步迁移。

`trellis plan trace` 是只读的整链检查：沿 PROJECT 验收 → RESEARCH 问题/结论 →
ADR → ROADMAP 出口 → 任务 → 证据遍历，报告悬空引用、无人引用的调研或 ADR、
以及无法回溯到项目验收的出口。`--strict` 在发现断链时以 `3` 退出。它只证明引用可
达，不证明任务在语义上实现了某条验收——后者仍归评审和证据。

`trellis plan coverage --strict` 是 G3 预检：它与 G3 的阻塞条件一致（未连接的
PROJECT 验收、无效或重复引用、以及 **active** 里程碑的未覆盖出口），不满足时退出
`3`。planned 里程碑的未覆盖出口仍是建议项，与 gate 行为一致；非 strict 输出仍会列出它们。

失败证据可以由 human、reviewer 或 verifier 带理由撤回：`evidence retract <EV-id>
--reason "..."`。记录仍留在该任务的 shard 里并标为 `retracted`，但不再阻塞
`done`，所以 bug 流程是真实的：先记录失败的复现，修好后撤回失败证据，再补一条
通过证据。产出者角色不能撤回自己的失败。

执行过程中发现的工作可以让循环继续跑：`task add --follow-up-of T-NNN` 会继承父
任务的 milestone，写域必须在父任务范围内，自动依赖父任务，按上述 G4 摘要规则处理。
每个任务最多派生 3 个跟进、最深 2 层，超出时 Trellis 拒绝登记。

决策以记录的形式向上走：`task ask` 记录一条 decision，不改任务状态；`next`/`report`
会把它作为 open record 呈现，只有 human 能用 `task answer` 解决。需要后续工作的决定，
必须有一个在 Source 里带 `RECORD#R-NNN` 的跟进任务。

批准 `G6` 或 `G7` 时，gate 记录会附带 `provenance` 指针：被批准的 commit、任务与证据
计数、最近的 integration intent；`G7` 还会指明它所放行的 `G6` 批准。`status` 在 gate
旁显示短 commit，使发布可回溯到批准的代码树，而该 commit 上的任务板与证据分片仍是细节来源。

退出码是约定的一部分：

| 退出码 | 含义 |
|---|---|
| `0` | 成功；检查通过；gate 已批准 |
| `2` | 用法错误 |
| `3` | 被拒绝；检查失败；gate 被阻塞；证据缺失 |
| `4` | 不可用；状态缺失、产物不可读、git 失败 |

`--json` 返回稳定的信封：

```json
{ "ok": true, "command": "check", "data": { "checks": [], "summary": {} } }
{ "ok": false, "command": "gate", "error": { "code": "GATE_BLOCKED", "message": "...", "details": {} } }
```

---

## 设计原则

1. **固定的 `.trellis/` 目录是事实来源。** 其中的产物是提交进仓库的 Markdown；
   JSON 账本只是索引与审计记录，`reindex` 可以重建。
2. **核心不含 LLM。** 协议校验结构、角色、任务和证据；内容由模型或人来写，协议只负责检查。
3. **证据优先于声明。** 没有通过证据时，`task finish` 不会关闭任务；
   `inconclusive` 不算通过。
4. **不允许自批。** gate 的批准角色不能是产出这项工作的角色。
5. **写域是显式的。** `task claim` 获取任务写域上的租约；`guard commit --staged`
   拒绝写域之外或被其他任务租用的路径；`--observe` 只记录它本会拦截什么，不拦截。
6. **本地运行。** 可选的 Console 读取项目状态并提交受保护的本机 Runtime 控制；前台 Runtime 分发已授权的任务。两者共用现有文件账本。
7. **gate 必须能够失败。** 每个检查在 `test/` 里都有负向对照；不能失败的检查不算检查。

---

## 这不是什么

- 不是项目管理器，也不是甘特图。
- 不提供后台调度或分布式 DAG 执行。
- 不是模型，也不是提示词库。
- 不是多用户服务器（账本是本地的；只有单写者设计经过验证后才考虑共享存储）。
- 不替代代码评审、CI 或人的产品决策。

---

## 开发

```bash
npm test              # node:test，无依赖
node --test test/     # 同上
npm run coverage      # 测试 + CI 强制的覆盖率门槛
```

目录结构：

```text
src/core/     纯领域：产物、任务、gate、证据、租约、存储
src/index.mjs 公共库入口（导入这个，不要深路径）
src/cli.mjs   参数解析、人类可读输出、JSON 信封
src/mcp/      stdio MCP 服务
templates/    `init` 写入的文件
skills/       `init` 写入项目的 agent skill
schema/       state、task、evidence、profile 的 JSON Schema
test/         node:test 测试与夹具
```

协议规范见 [`SPEC.md`](SPEC.md)（英文，唯一权威）；中文参考见
[`SPEC.zh.md`](SPEC.zh.md)。在本仓库上工作的 agent 遵循的规则见
[`AGENTS.md`](AGENTS.md)。路线图见 [`docs/v0.3.0-plan.md`](docs/v0.3.0-plan.md)。

欢迎贡献，见 [`CONTRIBUTING.md`](CONTRIBUTING.md)。Issue 与 PR 在
<https://github.com/amsonix/trellis>。

---

## 致谢

Trellis 的阶段与 gate 模型参考了 DeepSeek 的 Super Agent。本项目是独立实现：
仓库中不含该项目的代码，运行时也不依赖它。

---

## 许可证

MIT，见 [`LICENSE`](LICENSE)。

## 桌面客户端

Trellis 提供一个未签名的 Electron 桌面客户端，用于打开已有的本机项目中心。开发与 Windows/macOS 构建命令见[桌面客户端指南](docs/desktop-client.md)。首期不包含代码签名、公开发行或自动更新。
