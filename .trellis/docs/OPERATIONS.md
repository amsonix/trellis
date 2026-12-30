---
id: OPERATIONS
project: Trellis Console & Agent Handoff
stage: releasing
owners: [operator]
version: 1
created: 2026-12-29
---

# Trellis Console 与宿主交接发布手册

2026-12-29 UTC，G6 复审通过。已将发布版本准备为 `v0.35.0`，G7 待独立批准。原标签 `v0.34.0` 保持不变。候选提交会包含此手册和对应验证结果。此文档不替代 G7 审批或授予提前推送权限。

## Deploy

以 [发行说明](../../docs/release.md) 和 [GitHub Actions 工作流](../../.github/workflows/release.yml) 为准。发布负责人由项目所有者指定。独立审批人决定 G7，维护者获得明确发布授权后才可推送。分发渠道为 GitHub Release 的 tgz 附件。CLI 需要 Node.js 20 以上，发布工作流使用 Node.js 22。无运行时依赖。

1. 维护者确认版本和目标提交。同步 `package.json`、`src/core/constants.mjs` 中的 `PROTOCOL_VERSION` 及 `CHANGELOG.md` 的版本与日期。核对候选清单包含新增的源文件、测试及资源。不得将私有账本、模型回执原文或凭据放入发布包。
2. 在目标提交的干净检出中运行以下检查。任一失败即停。回到主板核对 `node bin/trellis.mjs context --approval --limit 0`。提交变化后复核证据归属，重新验证受影响的条款。历史 G6 的基线指针不能代替新提交的验证。

```sh
set -e
test -z "$(git status --porcelain)"
git rev-parse HEAD
node --test
npm run health
npm run check:negatives
node scripts/coverage-gate.mjs
version=$(node -p 'require("./package.json").version')
node scripts/release-check.mjs --tag "v$version"
npm pack --dry-run --json --offline --ignore-scripts
```

3. 检查新版本标签在本地和远端均未占用。经 G7 及发布授权后，按发行说明只给核定的提交打新标签，在干净目录运行 `node scripts/release-tarball.mjs`。确认主分支与新标签均指向该提交。推送新标签会触发远端构建和上传，勿直接上传演练包。全量测试本机约两分钟，覆盖率另跑两轮，远端时长以 Actions 为准。
4. 发布负责人核对工作流结果、标签提交和附件名称。下载后将 `archive` 设为附件的本地路径，以 `shasum -a 256 "$archive"` 比对该次发布说明的 SHA-256。核对来源后在空目录解包，运行下列冒烟检查。浏览器查看输出的回环地址并用 Ctrl-C 停服。

```sh
trial=$(mktemp -d)
tar -xzf "$archive" -C "$trial"
cli="$trial/package/bin/trellis.mjs"
node "$cli" --version
node "$cli" init "$trial/fixture" --empty-tasks --name release-smoke
node "$cli" status --dir "$trial/fixture"
node "$cli" run --dir "$trial/fixture" --json
node "$trial/package/examples/verify-handoff.mjs" --self-test
node "$cli" ui --dir "$trial/fixture" --port 0
```

### G6 候选的本地核对

本机使用 Node.js 26.5.0。以 `git ls-files --cached --others --exclude-standard -z` 取文件，排除顶层 `.agents`、`.scratch`、`.trellis`，按 JavaScript 默认字符串顺序排列。依次拼入相对路径、NUL、十进制文件模式、NUL、文件 SHA-256 原始字节，整体取 SHA-256。

- 初审候选共 292 个文件，摘要为 `e4443037f2fa55860d8033c66c474121c13089f796b8693270be05e7933c82e0`。713 项测试通过，27 条有效证据。随后发布预演发现 Console 入口和 CLI 文本模块覆盖率不足，见失败记录 `EV-my93dsze-cb4bg1`。
- 复审候选共 293 个文件，摘要为 `bf9fb23d26e7cf6512f3be2058e632b05a47161356387253977f17962321be25`。C-002 仅修改两个测试文件，保留原有门槛。干净导出后 `node --test --test-concurrency=4` 通过 717/717。覆盖率脚本对 69 个模块跑两轮，取低值后行 94.49%、分支 87.70%、函数 92.01%，所有模块达标。健康检查覆盖 66 个模块，无循环和分层违规。独立评审者复核后撤回旧失败。16 项 G5 通过，29 条有效证据的文件摘要均匹配。见 [RP-036](../reports/T-016/2026-12-29T19-30-34-826Z-RP-036.md)。
- 两次离线打包均含 117 个文件，SHA-256 为 `afdac56ae62a1d14386ecd53508eca50a989814ae12567a5e2aa2f7421601d13`。该值仅标识演练包。正式附件以新版本工作流实际产物为准。
- v0.35.0 预演包包含 117 个文件，SHA-256 为 `517af93455c8f9a49a73d6629818f2c708aef7c431c4d2a7491fad179ccae09a`。发布工作流会从已批准标签重新构建。附件校验以 Actions 生成包的实际摘要为准。
- 发布候选版本字段更新后，再次运行原始 `node --test`，717/717 通过。最终两轮覆盖率取低值，行 94.55%、分支 87.75%、函数 92.01%，69 个模块均达标。健康检查、69 项负向控制、严格计划覆盖和追溯、版本标签一致性检查均通过。

## Rollback

发布负责人遇到发布包不一致、读取写入账本、越权启动宿主或隐私回归时立即暂停分发，通知项目所有者决定回退。保留已核验的上一个安装包和升级前主板备份。首次回退目标为 `v0.34.0`。

1. 停止本地看板，停止新分发。已发起的宿主调用应先确认子进程退出，核对 `lease status` 与报告。不得自动释放在途租约或重跑付费任务。
2. 先在独立空目录解包已校验的旧包，令 `previous` 指向旧 tgz，`fixture` 指向隔离测试板。用旧 CLI 复查版本、阶段和任务数。确认兼容后，将调用入口切回此旧 CLI，按原安装方式恢复。旧版不提供本轮新增的 `ui` 和 `run`。

```sh
fallback=$(mktemp -d)
tar -xzf "$previous" -C "$fallback"
node "$fallback/package/bin/trellis.mjs" --version
node "$fallback/package/bin/trellis.mjs" status --dir "$fixture"
```

3. 切换 CLI 不会撤销账本写入和外部调用。若发生迁移、压缩、签名变化或并行写入，先封存当前状态，在副本比对备份、证据和审计事件，由所有者决定恢复范围。禁止用旧目录覆盖当前主板。旧版会话快捷方式可能需要显式任务号，旧记录仍可能包含本机路径。

初审和复审各演练一次。每次在临时目录从 `git archive v0.34.0` 构建旧包并初始化样例，切到候选版本读取状态、执行默认预览和回环快照，再切回旧版读取状态。两次的阶段、任务数、管理文件清单和内容均与切换前一致。只验证了这条只读路径，未演练生产数据恢复或远端撤版。

## Monitoring

发布负责人在附件生成后和首次使用时各复查一次，核对 Actions 日志、CLI、浏览器前台和主板。以下检查由人执行，不设后台遥测。

| 信号 | 通过条件 | 失败时处理 |
| --- | --- | --- |
| 包身份与来源 | 目标提交、版本、标签、附件 SHA-256 均一致 | 停止安装，保留产物并复核工作流 |
| 项目状态 | CLI 与快照的任务数、阶段一致，读取不改账本 | 暂停推广，复查写锁与快照时间 |
| 前台时序 | 连续三轮，变更在 5 秒内可见，断连或过期提示在 10 秒内出现 | 核对前台可见性、端口和最后采样时间，按 [T-011 记录](../../docs/verification/console-browser.md) 重测 |
| 调度与隐私 | 预览零启动，人工暂停后零新启动，无自动采集的明文工作区根或凭据 | 停止分发，限制日志访问，交由所有者评估影响 |

## Runbook

- 版本检查通过但功能缺失时，核对标签对应的提交与待发布清单。工作区新增文件未进入提交时停止发版。禁止复用已发布的同名标签。
- 看板不可用时，检查 CLI 输出的回环端口。重启后在同一地址刷新。遇到 `SNAPSHOT_BUSY` 先等待正常写入结束，勿删除锁。普通读取无需启动宿主。
- 交接失败时，检查 `node bin/trellis.mjs lease status`、`task show` 和 `verify`。回执缺失时实际型号保持未知。第三次授权实测只核对了 DSH 两个回合的末步，另 27 步路由未知。旧授权已用完。
- 证据争议交给独立评审者。按 SPEC 第 8 节，禁止自行撤回或替换自己的失败证据。T-012 历史出现 11 条同人撤回，G6 已记录独立复核依据。现有角色检查不能保证操作者与原记录人不同，撤回前必须核对两者并保留原始记录。
