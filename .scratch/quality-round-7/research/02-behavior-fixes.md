# 02 — 行为修复与回归复核

Type: research · Status: done · Researched: 2026-12-15 15:06–15:11 +08
票据：`.scratch/quality-round-7/issues/02-behavior-fixes.md`
对象：`/Users/micoshowtime/Documents/trellis` @ `2950328`（`v0.9.88-1-g2950328`；`v0.9.88..HEAD` 只增补了第六轮报告，`src/`、`test/`、`scripts/` 与 tag 零差异）
约束：仓库只读（唯一写入是本文件）；行为探测只写 `/tmp` 临时项目；突变只由 `scripts/negative-controls.mjs` 在 `/tmp` 副本中注入。

---

## 0. 结论

| 项 | 结果 |
|---|---|
| (a) `a2a serve --port 0` | **PASS** — spawn 实际启动，打印 `A2A endpoint:`；Loopback agent card 返回 HTTP 200；随后 kill |
| (b) `task claim --dry-run` | **PASS** — 被接受，exit 0，打印 `would claim T-001 ...`；未建 lease，状态仍为 `todo` |
| (c) `task edit --depends-on -` | **PASS** — 先设 `T-002`，再清为 `dependsOn: []`，板面依赖列为 `-` |
| (d) docs 行为测试 | **PASS** — `test/docs-behavior.test.mjs` 存在；单跑 2/2，且确实断言 ask 不改状态、next 上限 |
| (e) 钉住码抽查 | **PASS** — 三个码均 `RED (pinned)`，3/3；每个码 `blocking codes: 1; named in tests: 1; unnamed: 0` |
| 回归 | **PASS** — `npm test` 422/422；仓库 tracked 工作区无源码改动 |

没有发现回退。五项行为/测试目标全部成立，0.9.88 的代码基线未变。

---

## 1. 方法与基线

- 版本：`node bin/trellis.mjs --version` → `0.9.88`；`git describe --tags --always` → `v0.9.88-1-g2950328`。
- `git diff --stat v0.9.88..HEAD` 只涉及 `.scratch/quality-round-6/report.md`；运行时、测试、脚本与 tag 一致。
- 临时项目：`/tmp/q7-02-behavior-YQty9i`，由
  `node bin/trellis.mjs init <tmp> --name q7-behavior --profile generic --json` 创建。
- 所有行为探测均通过真实 CLI（`node bin/trellis.mjs ... --dir <tmp>`）执行，不用内部函数代替。
- 钉住抽查严格使用指定命令：`node scripts/negative-controls.mjs --code <CODE> --run`。脚本为每个码复制仓库到 `/tmp`，把该码降为 `warn` 后跑整套 `node --test`。

---

## 2. (a) `a2a serve --port 0`

用 Node 的 `child_process.spawn` 启动：

```text
node bin/trellis.mjs a2a serve --port 0 --dir /tmp/q7-02-behavior-YQty9i
```

捕获到完整 banner，stderr 为空：

```text
A2A endpoint: http://127.0.0.1:58511 (2 task(s), project q7-behavior)
agent card:   http://127.0.0.1:58511/.well-known/agent-card.json
cancel:       enabled as coordinator:a2a
press Ctrl-C to stop
```

读到 `press Ctrl-C to stop` 后，在 kill 之前对 endpoint 发了一次真实请求：

```text
GET http://127.0.0.1:58511/.well-known/agent-card.json
→ HTTP 200, card.name=trellis, skills=tasks.get,tasks.list,tasks.cancel
```

确认不是“只打印不监听”，随后以 `SIGKILL` 结束子进程。第一次探针也同样看到 `A2A endpoint:`（端口 58390）。

历史缺陷与当前修复的对应：`git show v0.9.86:src/cli.mjs` 的子命令识别列表没有 `a2a`，因此 `a2a serve` 的 `subcommand` 为 `null`，必然走 `a2a supports: serve`；当前 [src/cli.mjs](../../../src/cli.mjs) 的 `task/evidence/.../a2a` 列表（现第 234 行）已包含 `a2a`，随后进入 serve 分支并打印 endpoint（现第 1571–1588 行）。这里只读取了旧版本源码，没有在仓库中检出旧版本。

现有回归测试：[test/cli-output.test.mjs](../../../test/cli-output.test.mjs) 的 `task add --from reads a file, and a2a serve prints its endpoint`（第 140 行）同样用 spawn，断言 `A2A endpoint:`、`agent card:` 和最后一行 `press Ctrl-C to stop`。

---

## 3. (b) `task claim --dry-run`

在 generic 临时项目上执行票据中的命令（附加 `--dir` 指向临时项目）：

```text
$ node bin/trellis.mjs task claim T-001 --by executor:w1 --dry-run --dir <tmp>
would claim T-001 for src, test, package.json, README.md
exit: 0
```

随后核验 dry-run 没有取得租约、没有改任务状态：

```text
lease status --json → {"ok":true,"command":"lease","data":{"items":[]}}
task show T-001 --json → status: "todo", lease: null
```

重复执行仍稳定得到 `would claim` 与 exit 0。当前实现和测试对应点：

- [src/cli.mjs](../../../src/cli.mjs) 第 150 行把 `dry-run` 列入 `task:claim` 的允许标志；第 1154 行把 `dryRun` 传给 `claimTask`；第 1160 行打印 `would claim`。
- [test/cli-branches.test.mjs](../../../test/cli-branches.test.mjs) 第 86 行 `claim prints its work package, and --dry-run prints the lease` 直接断言 `/would claim T-001/`。
- 旧版本对照：`git show v0.9.85:src/cli.mjs` 的 `FLAG_SCOPES` 无 `task:claim` 项，所以该分支在 0.9.86 前不可达；当前 allowlist 已含该项。

---

## 4. (c) `task edit --depends-on -`

先通过 CLI 新增第二个任务，再显式设置依赖，最后用 `-` 清空：

```text
$ node bin/trellis.mjs task add --title 'Dependency task' --scope docs/dep \
    --acceptance a --verification true --by coordinator:kim --dir <tmp>
added T-002: Dependency task

$ node bin/trellis.mjs task edit T-001 --depends-on T-002 --by coordinator:kim --dir <tmp>
edited T-001: dependsOn
board:  | ... | T-002 | Build, test, and lint pass | ...
parse:  dependsOn = ["T-002"]

$ node bin/trellis.mjs task edit T-001 --depends-on - --by coordinator:kim --dir <tmp>
edited T-001: dependsOn
board:  | ... | - | Build, test, and lint pass | ...
parse:  dependsOn = []
```

两次 edit 都是 exit 0。清空后 `task show T-001 --json` 的 `dependsOn` 也是 `[]`，不是名为 `-` 的依赖。

实现点：[src/core/project.mjs](../../../src/core/project.mjs) 第 1456–1463 行把 `-` 从依赖列表过滤掉，并把空列表写回为板面 `-`；`clearedDependencies` 还允许清理既有违规依赖而不会被 `TASK_INVALID` 拒绝。测试点：[test/blocking-checks.test.mjs](../../../test/blocking-checks.test.mjs) 第 680 行（核心 `editTask`）与 [test/hint-trigger-states.test.mjs](../../../test/hint-trigger-states.test.mjs) 第 77 行（CLI 触发态）。

---

## 5. (d) `test/docs-behavior.test.mjs`

文件存在（80 行），且单跑通过：

```text
$ node --test test/docs-behavior.test.mjs
✔ ask leaves the task status unchanged, and the docs say so (910.35ms)
✔ next is bounded as documented, and the spec says so (2764.56ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
ℹ skipped 0
exit: 0
```

两个断言不是只查文档字面：

- `ask leaves the task status unchanged, and the docs say so`（第 35–56 行）：真实调用 CLI `task ask`，取前后 `task show --json` 的 status，断言 `after === before === "in_progress"`；然后再断言 SPEC/README/AGENTS 写了同一语义。
- `next is bounded as documented, and the spec says so`（第 58–79 行）：真实建 12 个任务后调用 `next --json`，断言 `next.tasks.length === 10`、`next.truncated === true`、`next.tasksTotal > 10`；再断言 SPEC 写明 `at most 10 tasks by default`、`tasksTotal`、`truncated`。

这直接覆盖了票据要求的两类断言（ask 不改状态、next 上限），并让文档描述与运行行为同时受测。

---

## 6. (e) 三个钉住码的突变

逐码运行：

```text
$ node scripts/negative-controls.mjs --code LOCK_UNREADABLE --run
blocking codes: 1; named in tests: 1; unnamed: 0
  LOCK_UNREADABLE              RED (pinned)

$ node scripts/negative-controls.mjs --code TASK_PARENT_SELF --run
blocking codes: 1; named in tests: 1; unnamed: 0
  TASK_PARENT_SELF             RED (pinned)

$ node scripts/negative-controls.mjs --code TASK_ACCEPTANCE_EMPTY --run
blocking codes: 1; named in tests: 1; unnamed: 0
  TASK_ACCEPTANCE_EMPTY        RED (pinned)
```

| code | 站点 | 突变为 `warn` 后 | 钉住测试 |
|---|---|---|---|
| `LOCK_UNREADABLE` | [src/core/doctor.mjs](../../../src/core/doctor.mjs):57 | **RED (pinned)** | [test/blocking-checks.test.mjs](../../../test/blocking-checks.test.mjs):674（自指 `.lock` 符号链接触发 `ELOOP`，`assertPinned`） |
| `TASK_PARENT_SELF` | [src/core/tasks.mjs](../../../src/core/tasks.mjs):253 | **RED (pinned)** | [test/blocking-checks.test.mjs](../../../test/blocking-checks.test.mjs):567（板面父链自指，`assertPinned`）；另有 `assert.rejects` 拒绝测试在第 305 行 |
| `TASK_ACCEPTANCE_EMPTY` | [src/core/tasks.mjs](../../../src/core/tasks.mjs):350 | **RED (pinned)** | [test/blocking-checks.test.mjs](../../../test/blocking-checks.test.mjs):405/420（清空验收列，`assertPinned`） |

三次审计命令自身均 exit 0（“RED”是副本里 `node --test` 的失败，由脚本捕获并报告），每次只跑一个码、各自使用独立 `/tmp` 副本；副本在结束后由脚本删除，仓库未写入。

---

## 7. 回归与仓库状态

```text
$ npm test
ℹ tests 422
ℹ pass 422
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
exit: 0
```

这 422 个用例包含上面的 `docs-behavior` 2 个用例。相关的三个行为也都有自动化回归覆盖（a2a 第 140 行、claim 第 86 行、depends-on 第 680/77 行）。

仓库状态：

```text
$ git status --short
?? .scratch/quality-round-7/

$ git diff --name-only
（空）
```

本次唯一写入仓库的文件是本报告；`src/`、`test/`、`scripts/`、`package.json` 未改。临时项目与探针脚本都在 `/tmp`。

---

## 8. 对票据 02 的判断

- (a)–(e) 全部 **PASS**，没有“仅测试存在但无法触发”的假修复。
- 与 0.9.85/0.9.86 的历史缺陷对照一致：a2a 缺于子命令列表的问题已消失，claim dry-run 的旗标校验已放行，依赖清空后的板面/解析状态一致。
- 未发现行为修复引入回归：422/422 通过，且三个指定钉住码与三个行为测试都能让对应缺陷变红。
