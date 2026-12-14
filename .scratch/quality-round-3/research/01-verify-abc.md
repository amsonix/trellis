# 01 — A/B/C 复核：负控工具、记录通道、载荷

Type: research · Status: done
基线：`/Users/micoshowtime/Documents/trellis` @ `347b049`（v0.9.80，`package.json` 0.9.80）
约束：只读仓库；所有板子、脚本和日志都在 `/tmp/qr3/`（另有第二轮留下的 `/tmp/qr2/`）。最终仓库 `git status --short` 只有 `?? .scratch/quality-round-3/`。

## 0. 结论

| 项 | 实测 | 判定 |
|---|---|---|
| A：`scripts/negative-controls.mjs` | 唯一 unnamed 的 `LOCK_UNREADABLE` 报 `GREEN (no control)`；`--code SECTION_EMPTY --run` 报 `RED (pinned)`；两次运行前后 `git status --short` 都只有 `.scratch`，`git diff` 为空 | **通过**（仍有一个已知残留 `LOCK_UNREADABLE`） |
| B：记录通道 | 最小项目实测：`next` 的 in_progress 分支返回任务的 open records；`task show` 走宽通道，正文点名和 `fromTask` 两条都带上；`status` 人类输出显示真实 open 数 | **通过** |
| C：真实尺寸载荷 | 1,400 任务 / 3,214 B 行 / 1,509 B 记录 / 200 open / G0–G4 passed：`status --json` **27,589 B**，`next --json` **7,704 B**，均 ≤ 64 KiB / 24 KiB | **预算通过**；但第二轮 C 引用的 31,976 / 12,162 B 不是真实尺寸板的数，见 §3.3 |

`npm test`：385 个测试全过（0 fail，约 56.2 s）。

---

## 1. (a) 负控工具

### 1.1 代码清单

```bash
cd /Users/micoshowtime/Documents/trellis
node scripts/negative-controls.mjs
# blocking codes: 58; named in tests: 57; unnamed: 1
#   LOCK_UNREADABLE
```

58 个阻塞码中 57 个在测试里被点名，仅 `LOCK_UNREADABLE` 仍无测试；与第二轮报告“唯一残留 LOCK_UNREADABLE”一致。

### 1.2 跑 unnamed（GREEN）

第二次运行前已确认 `git status --short` 只有 `?? .scratch/quality-round-3/`，随后执行：

```bash
node scripts/negative-controls.mjs --run
# Mutating 1 code(s) to 'warn' in a throwaway copy each...
#   LOCK_UNREADABLE              GREEN (no control)
```

- 结果：`GREEN (no control)`，即把 `LOCK_UNREADABLE` 降级后套件仍绿，与该码没有负控的事实相符。
- 前/后 `git status --short` 均为 `?? .scratch/quality-round-3/`，`git diff --stat` 为空。

### 1.3 指定 code（RED）

```bash
node scripts/negative-controls.mjs --code SECTION_EMPTY --run
# blocking codes: 1; named in tests: 1; unnamed: 0
# Mutating 1 code(s) to 'warn' in a throwaway copy each...
#   SECTION_EMPTY                RED (pinned)
```

- 结果：`RED (pinned)`，套件因该码被降级而失败，证明这个码的负控真的钉住。
- 脚本只把仓库复制到 `mkdtemp` 目录，并只在**副本**的 `src/core/checks.mjs` 注入 `TRELLIS_DOWNGRADE` 运行开关；原仓库没有写入。运行前后：
  - `git status --short` = `?? .scratch/quality-round-3/`
  - `git diff --stat` = 空

**判定：通过。** 没有 src 修改；GREEN / RED 两种输出都能真实报出。残留：`LOCK_UNREADABLE` 仍没有能变红的测试（第二轮已注明需文件系统故障）。

---

## 2. (b) 最小项目实测

项目 `/tmp/qr3-b2`：`init` 后批准 G0–G4，认领 `T-001` 之后再写两条 open 记录（一条只在正文点名 `T-001`，一条 `--from T-001`）：

```bash
DIR=/tmp/qr3-b2
node bin/trellis.mjs init "$DIR" --name channels2
for g in "G0 human:alice" "G1 architect:ann" "G2 architect:ann" \
         "G3 human:alice" "G4 coordinator:kim"; do
  set -- $g
  node bin/trellis.mjs gate "$1" --approve --by "$2" --dir "$DIR"
done
node bin/trellis.mjs task claim T-001 --by executor:w1 --dir "$DIR"
node bin/trellis.mjs record add --kind gap --text "names T-001 in the body" \
  --by executor:w1 --dir "$DIR"
node bin/trellis.mjs record add --kind gap --text "from the task" \
  --from T-001 --by executor:w1 --dir "$DIR"
```

### 2.1 `next` 的 in_progress 分支

```json
{
  "kind": "tasks",
  "note": "in progress",
  "tasksTotal": 1,
  "tasks": [{
    "id": "T-001",
    "records": {
      "open": [
        { "id": "R-001", "text": "names T-001 in the body", "status": "open" },
        { "id": "R-002", "text": "from the task", "status": "open" }
      ],
      "conclusions": [],
      "openTotal": 2
    }
  }]
}
```

`next` 走的是 `in_progress` 分支（`src/core/project.mjs:545-575`，带 `note: 'in progress'`），认领后仍带出两条 open records，且没有 `truncated` 误导。**通过。**

### 2.2 `task show` 宽通道

```bash
node bin/trellis.mjs task show T-001 --json --dir "$DIR"
# records:
#   R-001  fromTask: null     text: "names T-001 in the body"
#   R-002  fromTask: T-001    text: "from the task"
```

只靠正文点名、没有 `fromTask` 的 `R-001` 也在返回里；`task show` 使用 `listRecords(root, { related: taskId })`（`src/core/project.mjs:1527`），不是窄 `fromTask` 通道。**通过。**

### 2.3 `status` 人类输出

```bash
node bin/trellis.mjs status --dir "$DIR" | grep 'records'
# Tasks:   1 total | todo 0 | in_progress 1 | done 0 | records 2 open
```

对应的 JSON 字段：`health.records = {"total":2,"open":2,"fromTask":1,"linkable":1,"fromTaskCoverage":50}`；人类输出读取真实 open 数（`src/cli.mjs:544` 的 `data.health?.records?.open`）。在 §3 的真实板上同一行显示 `records 200 open`。**通过。**

---

## 3. (c) 真实尺寸板的载荷

### 3.1 板子的尺寸

用第二轮留下的 `/tmp/qr2/gen.mjs` 生成（把生成循环从 `i=2` 改成 `i=1`，否则总任务数是 1,399 而非票面的 1,400）：

```bash
rm -rf /tmp/qr3/exec1400
node bin/trellis.mjs init /tmp/qr3/exec1400 --name exec1400
node /tmp/qr3/gen.mjs /tmp/qr3/exec1400 --tasks 1400 --row-bytes 3214 \
     --open-ratio 0.2 --records 200 --record-bytes 1500
for g in "G0 human:alice" "G1 architect:ann" "G2 architect:ann" \
         "G3 human:alice" "G4 coordinator:kim"; do
  set -- $g
  node bin/trellis.mjs gate "$1" --approve --by "$2" --dir /tmp/qr3/exec1400
done
```

板子实测：

| 项 | 值 |
|---|---|
| `TASKS.md` | 4,501,538 B / 1,400 行 |
| 行宽 | 每行恒定 **3,214 B**（票面 ~3,213 B） |
| 任务状态 | todo 202 / ready 46 / in_progress 31 / done 1,054 / canceled 67（共 1,400） |
| `records.jsonl` | 333,759 B / **200 条，全 open** |
| 记录正文 | 1,507–1,509 B/条（均值 1,508.46 B，票面 ~1,509 B） |
| 门禁 | G0–G4 均 `status: passed`；G5–G7 pending；stage=`executing` |
| 其它 | 248 个可领取任务，`attentionTotal` 205 截断到 50 |

### 3.2 字节数

```bash
node bin/trellis.mjs status --json --dir /tmp/qr3/exec1400 | wc -c   # 27589
node bin/trellis.mjs next   --json --dir /tmp/qr3/exec1400 | wc -c   #  7704
node bin/trellis.mjs status        --dir /tmp/qr3/exec1400 | grep records
# Tasks:   1400 total | todo 202 | in_progress 31 | done 1054 | records 200 open
```

| 命令 | 实际字节 | 预算 | 判定 |
|---|---:|---:|---|
| `status --json` | **27,589 B** | ≤ 64 KiB (65,536 B) | **通过**，占 42.1%，余 37,947 B |
| `next --json` | **7,704 B** | ≤ 24 KiB (24,576 B) | **通过**，占 31.3%，余 16,872 B |

`next` 返回 10 张任务卡、`tasksTotal: 248`、`truncated: true`；`status` 的 attention 为 50/205、`attentionTruncated: true`，封顶真实生效。

对照第二轮的同形板 `/tmp/qr2/exec1400`（1,399 任务、每行 3,214 B、记录正文 1,507–1,509 B）在当前代码下字节数完全相同：27,589 / 7,704 B。任务多一条不改这两个数。

### 3.3 第二轮 C 的引用数字来自哪里

第二轮报告写“status 122,723→**31,976**，next 35,597→**12,162**；fixture 改 3,213 B 行宽”。把 `test/payload-bounds.test.mjs` 当前的 fixture 原样复现（1,400 个全 todo 任务、200 条 `fromTask: T-001` 记录、G0–G4）：

```bash
node /tmp/qr3/test-fixture.mjs
# status --json 31976
# next --json 12162
# status 8072
# tasks.total 1400 / todo 1400 / ready 0 / in_progress 0
```

第二个数字与 C 的引用值**精确相等**，因此 C 的 31,976 / 12,162 是**fixture 的测量值**，不是真实尺寸板的。该 fixture 的尺寸也不等于它注释里声称的“3,213 B 行宽”（`test/payload-bounds.test.mjs:32`）：

| 板 | 行宽 | 记录正文 | `status --json` | `next --json` |
|---|---:|---:|---:|---:|
| 测试 fixture（1,400 任务全 todo，记录挂 T-001） | 生成行 **2,402–2,406 B**（均值 2,404.5），另有模板行 | 1,520–1,522 B | 31,976 B | 12,162 B |
| 真实尺寸板（本报告 §3.1） | 每行 3,214 B | 1,507–1,509 B | **27,589 B** | **7,704 B** |

所以：**C 的预算结论成立**（真实板上两数都远低于预算）；但“fixture 改 3,213 B 行宽”和“同一断言在真板上测得 31,976/12,162”的表述不成立。fixture 仍比真板窄约 25%，且分布是全 todo，不能代表执行态。建议在第三轮报告里把 C 记为“预算通过、证据口径有误”，不要把 31,976 / 12,162 当作真实板的成绩。

---

## 4. 仓库清洁度与复现文件

测试与负控运行后：

```bash
cd /Users/micoshowtime/Documents/trellis
git status --short
# ?? .scratch/quality-round-3/
git diff --stat            # 空
```

只读约束下没有修改任何 tracked 文件。临时装置：`/tmp/qr3/gen.mjs`（1,400 行板生成器）、`/tmp/qr3/test-fixture.mjs`（fixture 复现与字节打印）、`/tmp/qr3/exec1400`、`/tmp/qr3-b2`；日志在 `/tmp/qr3/neg-run-unnamed.log`、`/tmp/qr3/neg-run-section-empty.log`、`/tmp/qr3-npm-test.log`。
