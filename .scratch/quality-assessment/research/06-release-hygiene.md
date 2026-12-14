# 06 — 发布与流程卫生：事实描述与时间线

Type: research
Status: answered
Scope: 只读 git 历史，无评分，无结论性评级。

- 仓库：`/Users/micoshowtime/Documents/trellis`
- 采样时刻：2026-12-14T10:05+08:00（统计快照固定于此后就不再移动）
- **统计快照 = tag `v0.9.61` / 提交 `63ac4c1`**，2026-12-14T00:43:37+08:00，分支 `main`
- 规模（快照处）：217 个提交、78 个 tag、0 个 merge、单一作者 `amsonix <axen1314@gmail.com>`（217/217）
- 仓库在分析过程中前进了 2 个提交和 1 个 tag（`e51aee3` 10:25:31 修复、`eb0d6d8` 10:30:18 发布 v0.9.62），不属于本快照，单独记于第 9 节

## 统计口径

"最近两周"取两个等价定义，结果相同：

1. 严格 14 天：采样时刻往前 14 天 = 2026-11-30T10:16+08:00；
2. 日历两周：2026-11-30T00:00+08:00 起。

二者相同的原因：窗口之前最近的提交是 `e26f39e`（2026-11-27 18:02，v0.9.46），窗口内最早的提交是 `e993c2d`（2026-12-02 11:14）。文中一律使用第 2 个定义，命令写作 `--since=2026-11-30T00:00:00+0800`。

```bash
git rev-list --count --since=2026-11-30T00:00:00+0800 v0.9.61        # 29
git log -1 --format='%h %ad %s' --date=iso $(git rev-list -1 --before=2026-11-30T00:00:00+0800 v0.9.61)
```

窗口内 **29 个提交，15 次发布**。

---

## 1. 发布次数与时间间隔

窗口内 15 次发布（v0.9.47 → v0.9.61），14 个间隔。

```bash
git tag --list --sort=v:refname | tail -15
git log -1 --format='%at' v0.9.47   # 每个 tag 指向提交的 unix 时间
```

| tag | 发布时刻 | 距上一版本 |
|---|---|---|
| v0.9.47 | 12-02 11:14 | 4.7 天（自 v0.9.46, 11-27 18:02；窗口边界值，不计入下方 14 个间隔） |
| v0.9.48 | 12-12 11:38 | **10.0 天** |
| v0.9.49 | 12-12 13:25 | 106 分 |
| v0.9.50 | 12-12 13:31 | **6 分** |
| v0.9.51 | 12-12 13:59 | 27 分 |
| v0.9.52 | 12-12 14:16 | 17 分 |
| v0.9.53 | 12-12 16:52 | 156 分 |
| v0.9.54 | 12-12 18:07 | 74 分 |
| v0.9.55 | 12-13 23:12 | 29.1 时 |
| v0.9.56 | 12-13 23:28 | 15 分 |
| v0.9.57 | 12-13 23:41 | 13 分 |
| v0.9.58 | 12-14 00:00 | 18 分 |
| v0.9.59 | 12-14 00:17 | 17 分 |
| v0.9.60 | 12-14 00:28 | 10 分 |
| v0.9.61 | 12-14 00:43 | 15 分 |

间隔分布：最短 6 分钟，中位数 17.5 分钟，平均 ≈1189 分钟（被两个长间隔拉高），最长 14424 分钟（10.0 天）。14 个间隔中 9 个 ≤30 分钟，1 个 <10 分钟，5 个 >60 分钟。

按日历日聚合：

```bash
for t in $(git tag --list --sort=v:refname | tail -15); do
  git log -1 --format='%ad' --date=format:'%Y-%m-%d' "$(git rev-list -n1 $t)"
done | sort | uniq -c
```

| 日期 | 发布次数 |
|---|---|
| 2026-12-02 | 1 |
| 2026-12-12 | 7 |
| 2026-12-13 | 3 |
| 2026-12-14 | 4 |

事实：15 次发布只落在 4 个日历日上；12-12 一天 7 次（11:38→18:07，6.5 小时）；12-13 23:12 → 12-14 00:43 的 91 分钟内又落了 7 次。

## 2. 每次发布的提交数

**模式：一次发布 = 1 个功能提交 + 1 个 `chore: release` 提交。** 15 次中 14 次如此（v0.9.47 例外，只有 1 个提交）。

```bash
prev=v0.9.46; for t in v0.9.47 v0.9.48 ... v0.9.61; do
  echo "$t $(git rev-list --count ${prev}..$(git rev-list -n1 $t))"
  prev=$t
done
```

| tag | 提交数 | 其中功能提交 | 发布批次改动行数 |
|---|---|---|---|
| v0.9.47 | **1** | 1 | 353 |
| v0.9.48 | 2 | 1 | 4929 |
| v0.9.49 | 2 | 1 | 159 |
| v0.9.50 | 2 | 1 | 140 |
| v0.9.51 | 2 | 1 | 131 |
| v0.9.52 | 2 | 1 | 97 |
| v0.9.53 | 2 | 1 | 85 |
| v0.9.54 | 2 | 1 | 248 |
| v0.9.55 | 2 | 1 | 145 |
| v0.9.56 | 2 | 1 | 73 |
| v0.9.57 | 2 | 1 | 135 |
| v0.9.58 | 2 | 1 | 131 |
| v0.9.59 | 2 | 1 | 144 |
| v0.9.60 | 2 | 1 | 173 |
| v0.9.61 | 2 | 1 | 136 |

合计：29 个提交、7079 行改动。没有任何发布批次包含 2 个及以上功能提交——即没有"攒一个版本再发"的行为，也没有一次发布能隔离出多个可回滚单元。

## 3. 单提交平均改动行数

```bash
git show --numstat --format='' <commit> | awk '{i+=$1; d+=$2} END {print i+d}'
```

| 分组 | n | 平均 | 中位数 | 最小 | 最大 |
|---|---|---|---|---|---|
| 全部提交 | 29 | 244.1 | 66 | 7 | 4922 |
| 发布提交（`chore: release`） | 14 | **7.0** | 7.0 | 7 | 7 |
| 功能提交 | 15 | 465.4 | 133 | 66 | 4922 |
| 功能提交（剔除 4922 离群值） | 14 | 147.1 | 131 | 66 | 353 |

14 个发布提交全部是**恰好 7 行、恰好 3 个文件**（`CHANGELOG.md`、`package.json`、`src/core/constants.mjs`），形态完全一致：

```bash
for c in $(git rev-list --since=2026-11-30T00:00:00+0800 v0.9.61 --grep='^chore: release'); do
  echo "$c $(git show --numstat --format='' $c | awk '{i+=$1;d+=$2} END {print i+d}')"
done | awk '{print $2}' | sort -u      # 只有 7
```

功能提交的改动量单峰在 100–250 行，唯一离群值是 `c3d6242`（4922 行 / 32 文件，`fix: P0 — remove self-contradictions between docs, CLI and MCP`）。

## 4. 同时改动代码与版本号的提交

**窗口内 1 个：`e993c2d`（v0.9.47）。**

```bash
for c in $(git rev-list v0.9.61); do
  f=$(git diff-tree --no-commit-id --name-only -r "$c")
  echo "$f" | grep -qx package.json || continue
  echo "$f" | grep -vE '^(CHANGELOG\.md|package\.json|src/core/constants\.mjs)$' | grep -q . && echo "$c"
done
```

`e993c2d` 的 11 个文件：`CHANGELOG.md SPEC.md package.json src/cli.mjs src/core/constants.mjs src/core/project.mjs src/core/records.mjs src/core/tasks.mjs src/core/util.mjs test/cli.test.mjs test/field-defects.test.mjs`。它同时做了三件事：修 6 个缺陷、把 `0.9.46` 改成 `0.9.47`（`package.json` + `PROTOCOL_VERSION`）、把 CHANGELOG 的 `## [Unreleased]` 定版为 `## [0.9.47] - 2026-12-02`。它也是窗口内**唯一没有独立发布提交**的版本。

全史同口径共 16 个提交（含 0.1.0 之前的仓库搭建提交）；其中与"发布被折叠进功能提交"直接相关的 3 个：

- `81ee3f9` `docs: point AGENTS at the architecture map; release 0.9.40`（发布折叠进 docs 提交，且 tag 落在下一个提交 `0173963`）
- `1519819` `docs: delegation contract and host orchestrator example`（tag `v0.9.32` 就落在这里）
- `e993c2d`（本次窗口）

## 5. 修复是否回修前一版本引入的问题

窗口内 3 个 `fix:` 提交。方法是把每个 fix 在父提交上**逐行 blame**，按被改行的引入时间分桶：`v0.9.46..v0.9.61` 之内算"窗口内引入"，否则算"更早"；再单独看紧邻的前一版本窗口。

```bash
C=e993c2d; P=$(git rev-parse $C^)
git diff -U0 $P $C | awk '/^@@ /{match($0,/-[0-9]+(,[0-9]+)?/);print substr($0,RSTART,RLENGTH)}'
git blame -l -L <a>,<b> $P -- <file>
```

| fix 提交 | 时刻 | 被改动的旧行 | 最老来源 | 最新来源 | 来自紧邻前一版本 | 来自本窗口（早于前一版本） |
|---|---|---|---|---|---|---|
| `e993c2d` 0.9.47 | 12-02 11:14 | 29 | 2026-11-03 (v0.1.0) | 2026-11-27 | **3 行** | 0 |
| `c3d6242` 0.9.48 | 12-12 11:35 | 92 | 2026-11-03 (v0.1.0) | 2026-11-27 | 0 | 0 |
| `82b2e66` 0.9.57 | 12-13 23:38 | 8 | 2026-11-20 | 2026-12-12 | 0 | **1 行** |

`e993c2d` 那 3 行需要拆开看，它们全部来自 v0.9.46 的发布窗口，但只有 1 行是实质内容：

```bash
git blame -l -L <a>,<b> e993c2d^ -- package.json src/core/constants.mjs src/cli.mjs
```

- `package.json:3` ← `e26f39e`（`"version": "0.9.46"` → 版本号本身）
- `src/core/constants.mjs:1` ← `e26f39e`（`PROTOCOL_VERSION = '0.9.46'` → 版本号本身）
- `src/cli.mjs` ← `b405eb6`（一行 `skill sync` 帮助文本）

`82b2e66` 那 1 行来自 `227d645`（`feat: claim returns a work package and finish validates before running`，0.9.51，同日 13:55），即"窗口内更早版本引入、3 个版本后修掉"。

**事实汇总：3 个修复中，0 个在实质意义上回修紧邻前一版本引入的缺陷（唯一命中项是版本号字面量）；1 个回修了本窗口内 3 个版本之前引入的 1 行。合计 129 行被改旧行中，128 行指向窗口之前引入的代码，最早可追溯到 `v0.1.0`（2026-11-03），年龄中位数 25.7 天——即被修的东西普遍比"上一版本"老得多。**

`c3d6242` 的引入来源分布（92 行中取前几项）显示它是长龄缺陷清理，而非新版本回归：24 行来自 `b667d14`（v0.9.31，11-16）、16 行来自 `f0ee36e`（v0.9.45，11-27）、11 行来自 `12f5382`（v0.9.41，11-25）、10 行来自 `ba4e90d`（v0.1.0，11-03）。

3 个 fix 全部新增了独立回归测试文件：`test/field-defects.test.mjs`(175 行)、`test/doc-drift.test.mjs`(85 行)、`test/work-package.test.mjs`(44 行)。

## 6. CHANGELOG 与 tag 的对应关系

**集合级（快照 v0.9.61 处）：78 ↔ 78，完全一一对应，无重复、无孤儿。**

```bash
grep -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+\]' CHANGELOG.md | sed 's/## \[//;s/\]//' | sort -V > /tmp/cl.txt
git tag --list --sort=v:refname | sed 's/^v//' > /tmp/tg.txt
comm -13 /tmp/cl.txt /tmp/tg.txt   # tag 有、CHANGELOG 无 -> 空
comm -23 /tmp/cl.txt /tmp/tg.txt   # CHANGELOG 有、tag 无 -> 空
```

**tag 时刻的内容一致性（快照 v0.9.61 处）**：78/78 的 tag 树里 `package.json` 版本 == `PROTOCOL_VERSION` == tag 名，0 处不一致。

```bash
for t in $(git tag --list); do v=${t#v}
  p=$(git show "$t:package.json" | grep -m1 '"version"' | sed 's/.*: *"//;s/".*//')
  c=$(git show "$t:src/core/constants.mjs" | grep -m1 PROTOCOL_VERSION | sed "s/.*'\(.*\)';.*/\1/")
  [ "$v" = "$p" ] && [ "$v" = "$c" ] || echo "$t MISMATCH"
done
```

**但有 3 类历史缝隙（窗口内均已不存在）：**

1. 12 个 tag 在打 tag 那一刻，CHANGELOG 里**还没有**自己的小节，是事后补的：`v0.6.2 v0.6.3 v0.7.0 v0.8.0 v0.9.0 v0.9.1 v0.9.2 v0.9.3 v0.9.4 v0.9.6 v0.9.7 v0.9.8`。窗口内 15 个 tag 全部自带小节。
   ```bash
   git show "${t}:CHANGELOG.md" | grep -qE "^## \[${v}\]" || echo "$t 缺自身小节"
   ```
2. 3 个版本缺 CHANGELOG 底部的链接引用：`0.2.0`、`0.2.1`、`0.9.32`。
   ```bash
   grep -q "^\[${v}\]: " CHANGELOG.md || echo "$v 缺链接引用"
   ```
3. `v0.9.47` 的小节是在 `e993c2d` 这个 `fix:` 提交里定版的，不存在对应的 `chore: release 0.9.47` 提交。

**机制层面**：每个功能提交都先写 `## [Unreleased]` 小节，发布提交再把它定版为 `## [x.y.z] - 日期` 并追加链接引用。窗口内 29/29 个提交都改了 `CHANGELOG.md`，即没有"代码进了仓库但 changelog 忘了写"的情况。

```bash
for c in $(git rev-list --since=2026-11-30T00:00:00+0800 v0.9.61); do
  git diff-tree --no-commit-id --name-only -r "$c" | grep -qx CHANGELOG.md || echo "$c 未改 CHANGELOG"
done   # 无输出
```

**强制力现状（哪条规则能红）：**

- 能红：`test/release-notes.test.mjs` 断言 CHANGELOG 含 `## [pkg.version]` 小节，以及一个硬编码列表 `0.7.0 0.8.0 0.9.0 0.9.5 0.9.6 0.9.7 0.9.8`。该列表停在 0.9.8，之后 53 个版本没有扩展。
- 不能红：`scripts/release-tarball.mjs` 在 `HEAD` 的 tag 与 `package.json` 版本不一致时只 `console.warn`，退出码仍为 0；`release.yml` 在任意 `v*` tag 上照常构建、建 Release、上传 tarball。
- 无人守：tag 与 CHANGELOG 的对应关系没有自动检查（测试看不见 tag），靠手工维持；`package.json` 与 `PROTOCOL_VERSION` 的一致性也没有断言。

```bash
grep -rn 'CHANGELOG\|PROTOCOL_VERSION' test/ scripts/ src/ --include=*.mjs | grep -v 'changelog.md'
sed -n '39,45p' scripts/release-tarball.mjs
grep -n 'gh release create' .github/workflows/release.yml
```

## 7. 窗口外的历史异常（背景，不计入本期统计）

这些都在窗口之前，列出是为了说明"当前形态是从什么状态收敛过来的"。

```bash
git log --oneline --since=2026-11-18 --until=2026-11-26 | head -30
```

| 现象 | 证据 |
|---|---|
| 版本号复用了两次 | `chore: release 0.9.39` 出现两次（`ecbf15f` 02:50、`5e871c8` 17:38）；`chore: release 0.9.41` 出现两次（`112c735` 12:02、`82ca144` 11-25 03:41）。只有后者被打了 tag。 |
| 版本号倒退 | `117de8b` `revert: restore v0.9.38 behavior`（11-20 12:14）把 `package.json` 从 `0.9.41` 改回 `0.9.38`；随后重新走到 `0.9.39`（tagged）、`0.9.40`（tagged）、`0.9.41`（tagged，11-25）。 |
| tag 打在非发布提交上 | 8 个：`v0.1.0 v0.2.0 v0.3.0 v0.3.1 v0.3.2 v0.9.32 v0.9.40 v0.9.47`（分别落在 feat/fix/docs 提交上）。其中 `v0.3.0` 另有一个孤立的 `chore: release 0.3.0` 提交 `3532b81` 未被任何 tag 指向。 |
| 有 tag 无发布提交 | 7 个：`v0.1.0 v0.2.0 v0.3.1 v0.3.2 v0.9.32 v0.9.40 v0.9.47`。 |

窗口内的 15 次发布中，`v0.9.47` 自身就命中第 3、4 类（tag 落在 `fix:` 提交上、且无独立发布提交）；`v0.9.48` 之后的 14 次发布没有再复现这 4 类中的任何一类（编号单调、每个版本一个发布提交、tag 全部落在发布提交上）。编号复用与版本号倒退在窗口内完全没有出现。

## 8. 与缺陷率相关的模式（只陈述关联，不给分）

以下是本期内可观察到的事实关联，不是因果判断，也不构成评级。

1. **12-12 一天 7 次发布、最小间隔 6 分钟（`v0.9.49`→`v0.9.50`）。** 同一天里 `227d645`（0.9.51 的功能提交）引入的一行在 3 个版本后（`82b2e66`，0.9.57）被修掉——这是窗口内唯一可定位到"窗口内新引入"的缺陷。间隔在 30 分钟以内的 9 次发布，平均每批装了 128.9 行改动（含发布提交的 7 行）。
2. **发布提交本身极干净（恒定 7 行 / 3 文件），但版本号在窗口内有一次混进功能提交（`e993c2d`）。** 后果是客观上无法只回滚那 6 个缺陷而不回滚版本号；该版本同时也是唯一没有独立发布提交、唯一由 `fix:` 提交承担 tag 的版本。
3. **改动热点高度集中：`src/cli.mjs` 被 15 个功能提交中的 10 个改动，`src/core/project.mjs` 7 个，`src/mcp/server.mjs` 6 个。** 3 个 fix 提交**全部**（3/3）同时落在 `src/cli.mjs` 与 `src/core/project.mjs` 上；同期 10 个 `feat:`/`perf:` 提交里有 9 个也改动这两个文件之一——高改动频率与缺陷修复落点完全重合。
   ```bash
   for c in $(git rev-list --since=2026-11-30T00:00:00+0800 v0.9.61 --invert-grep --grep='^chore: release'); do
     git diff-tree --no-commit-id --name-only -r "$c"; done | sort | uniq -c | sort -rn | head
   ```
4. **修复流是"清欠账"，不是"补新坑"。** 3 个 fix 的 129 行被改旧行中，128 行（99.2%）指向窗口之前引入的代码，缺陷年龄中位数 25.7 天（平均 22.7 天，范围 1.4–38.9 天；只有 1 行短于 3 天）。这和"一天多次发布"并不矛盾：发布很快，但被修的东西是老的。按"修复紧邻前一版本引入缺陷"的口径，本期回修率为 0/3，这 3 个 fix 不携带"上一版本坏了"的信号。
5. **单人、无 merge、无独立审查。** 217/217 个提交、78/78 个 tag 都出自同一作者，仓库 0 个 merge 提交。CHANGELOG 由写代码的同一个提交写就（29/29），所以"代码与变更记录一致"是本流程里唯一被自动化断言过的一致性（`test/release-notes.test.mjs`），而 tag↔版本↔CHANGELOG 的三方一致性仍靠手工。
6. **能红的检查覆盖范围没有随版本增长。** `release-notes.test.mjs` 里硬编码的版本清单停在 `0.9.8`；`release-tarball.mjs` 对 tag/版本不匹配只 warn；因此"发布标签错了"这件事在当前仓库里没有任何检查会失败。历史上确实发生过 4 类标签/编号错误（第 7 节），当前不再发生，但阻止它复发的是习惯而不是检查。
7. **CHANGELOG 里写死的测试计数只是散文断言。** 最近 12 个版本逐版递增（300→320），0.9.61 声称 `320 node:test cases`；快照 v0.9.61 的 81 个测试文件中，行首 `test(` 用例为 319 处、全量 `test(` 出现 325 次——与声称值基本吻合，但没有任何检查会因该数字漂移而失败。
   ```bash
   git show v0.9.61:CHANGELOG.md | grep -oE '[0-9]+ `node:test` cases' | head -12
   for f in $(git ls-tree -r --name-only v0.9.61 test/ | grep '\.mjs$'); do git show "v0.9.61:$f"; done \
     | grep -cE '^\s*test\('
   ```

## 9. 分析期间新增的提交（不属于上述快照，但直接命中本票据问题）

统计快照固定在 `63ac4c1`（v0.9.61）。**分析过程中仓库前进了 2 个提交和 1 个 tag**，均由并发进程在同一工作区产生：

```bash
git log --format='%h %ad %s' --date=iso 63ac4c1..HEAD
# e51aee3 2026-12-14 10:25:31 fix: task list human output crashed on the card projection
# eb0d6d8 2026-12-14 10:30:18 chore: release 0.9.62
git tag --points-at e51aee3    # 空：修复提交本身未被 tag 指向
git describe --tags --exact-match eb0d6d8   # v0.9.62
```

事实：

- 该提交同时包含 **46 行产品改动**（`CHANGELOG.md` +11、`src/cli.mjs` +13/−6、`test/task-list-shape.test.mjs` +27）与 **3210 个 `.scratch/` 文件**（+408448 行，是本次质量评估自身的 `_repro/tags/*` 抽取树）。作者与提交者仍是 `amsonix <axen1314@gmail.com>`。
  ```bash
  git show --numstat --format='' e51aee3 -- CHANGELOG.md src/ test/
  git show --name-only --format='' e51aee3 | grep -c '^\.scratch/'
  ```
- 它修的正是票据关心的"回修前一版本引入的问题"：被改代码中 1 行由 `b575265`（`perf: task list returns cards and pages`，v0.9.60）引入。
  ```bash
  git blame -l -L 628,628 e51aee3^ -- src/cli.mjs     # -> b575265
  ```
- 该缺陷是**带病发布在 v0.9.61 里的**：`63ac4c1:src/cli.mjs` 的 `printTaskList` 投影已带此问题；修复合入时间比 v0.9.61 打 tag 晚约 **9 小时 42 分**（00:43 → 10:25）。
- 提交信息自述了逃逸原因：`Only --json was covered by tests, so CI stayed green.` 即 0.9.60 的改动覆盖了 `--json` 路径，人类可读输出路径无测试，CI 因此保持绿色。

对第 5 节结论需要同时记录两面：

1. 在固定快照（v0.9.61）内，回修紧邻前一版本的比例是 **0/3**；
2. 若把分析期间这个提交计入，则变为 **1/4**，且它是唯一一个真正的"紧邻前一版本回归"——引入于 0.9.60、随 0.9.61 带病发布、9.7 小时后修复。

**随后 4 分 47 秒后（10:30:18）发布了 v0.9.62**，tag 正确落在发布提交 `eb0d6d8` 上，编号单调、无版本复用：

```bash
git show --stat --format='%h %ad %s' --date=iso eb0d6d8 -- CHANGELOG.md package.json src/core/constants.mjs
# CHANGELOG.md 3 ++- | package.json 2 +- | src/core/constants.mjs 2 +-  （4 增 3 删，与第 2 节的 14 次发布形态完全一致）
```

- v0.9.61 → v0.9.62 间隔 **9 小时 47 分**；0.9.62 的 CHANGELOG 只有一个 `### Fixed` 条目，就是上面这个 0.9.60 回归。
- 但该发布提交同时新增了 **196 个 `.scratch/` 文件**（同样来自本次评估的抽取产物），把一次纯版本发布变成了 199 文件提交：
  ```bash
  git diff-tree --no-commit-id --name-status -r eb0d6d8 | awk '{print $1}' | sort | uniq -c
  git diff-tree --no-commit-id --name-only -r eb0d6d8 | grep -v '^\.scratch/'
  # 只剩 CHANGELOG.md package.json src/core/constants.mjs
  ```
- 截至最后一次核对（10:33），状态为 **79 个 tag ↔ 79 个 CHANGELOG 版本小节**，无 `## [Unreleased]` 残留，即第 6 节的一一对应关系在新版本上继续成立。

这两个提交（`e51aee3`、`eb0d6d8`）连同其携带的 3210 + 196 个 scratch 文件都是本次评估会话的产物，不代表项目自身的开发历史，因此**未计入第 1–8 节的任何统计**。但它们附带两个可观察的事实：一次真实的 0.9.60 回归在 0.9.61 发布 9.7 小时后才被修掉、并在 5 分钟内补发版本；以及这个仓库的"发布提交只含 3 个文件"的形态**可以被 `git add -A` 轻易破坏**，当前没有任何检查会因此变红。

## 10. 局限

- **无法验证 GitHub Release 是否真的产生。** `release.yml` 在 `v*` tag 上运行并调用 `gh release create`，但 Actions 是否成功需要网络/API，本次只读分析未取。文中"发布次数"严格指 **tag 数**。
- **未在任一 tag 上运行测试。** 任务限定为只读 git 历史分析，因此不掌握"发布时测试是否绿"。第 8 节第 7 点的计数是静态 grep，不是测试运行结果。
- **"缺陷引入提交"是行级 blame 代理，不是因果归因。** 重写/搬移的行会被算作"引入"，实际可能只是位移；`c3d6242` 4922 行的改动里含大量文档重排，这类噪声无法从 git 层面剔除。
- **样本很小。** 窗口内只有 3 个 fix 提交，任何比率都不稳定；14 个间隔里 2 个是 10.0 天和 29 小时的长静默，发布节奏实际是"4 个活跃日 + 11 天静默"。
- **仓库在分析期间是活的。** 另一个进程在 10:25:31 提交了 `e51aee3`（含产品修复与 3210 个 `.scratch/` 文件），并短暂改写过 `CHANGELOG.md`、`src/cli.mjs`、`test/task-list-shape.test.mjs` 三个工作区文件。因此本文所有数字均已改用 `git show <ref>:<path>` / `git blame <ref>` 从提交对象读取、并在确认 `git status` 无 tracked 改动后复核；第 9 节单独说明该提交，不并入第 1–8 节的统计。
- 仓库本身是单线历史（0 个 merge、0 个分支合并），因此不存在"发布分支与主干漂移"这类可观测对象。

## 附录：一键复现

```bash
cd /Users/micoshowtime/Documents/trellis
W=2026-11-30T00:00:00+0800

# 窗口与规模
git log --since=$W --format='%h %ad %s' --date=format:'%Y-%m-%d %H:%M'
git rev-list --count --since=$W v0.9.61                       # 29
git tag --list --merged v0.9.61 | wc -l                     # 78（快照处）
git rev-list --count --merges v0.9.61                         # 0
git shortlog -sne v0.9.61                                     # 1 位作者

# 发布节奏
git tag --list --sort=v:refname --format='%(refname:short) %(creatordate:iso-strict)'

# 每次发布装了哪些提交
prev=v0.9.46; for t in v0.9.47 v0.9.48 v0.9.49 v0.9.50 v0.9.51 v0.9.52 v0.9.53 \
                    v0.9.54 v0.9.55 v0.9.56 v0.9.57 v0.9.58 v0.9.59 v0.9.60 v0.9.61; do
  echo "$t $(git rev-list --count ${prev}..$(git rev-list -n1 $t))"; prev=$t; done

# 单提交改动行数
git show --numstat --format='' <commit> | awk '{i+=$1;d+=$2} END {print i+d}'

# 混入版本号的提交
for c in $(git rev-list v0.9.61); do f=$(git diff-tree --no-commit-id --name-only -r "$c")
  echo "$f" | grep -qx package.json && \
  echo "$f" | grep -vE '^(CHANGELOG\.md|package\.json|src/core/constants\.mjs)$' | grep -q . && echo "$c"; done

# CHANGELOG 与 tag 一一对应
grep -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+\]' CHANGELOG.md | sed 's/## \[//;s/\]//' | sort -V > /tmp/cl.txt
git tag --list | sed 's/^v//' | sort -V > /tmp/tg.txt
comm -3 /tmp/cl.txt /tmp/tg.txt          # 空 = 完全一致

# 修复的缺陷年龄（以 e993c2d 的 project.mjs 为例）
git diff -U0 e993c2d^ e993c2d -- src/core/project.mjs | grep '^@@'
git blame -l -L 1,20 e993c2d^ -- src/core/project.mjs   # 把上面 hunk 的旧行号范围填进 -L
```
