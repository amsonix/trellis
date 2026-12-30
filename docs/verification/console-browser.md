# T-011 · Trellis Console 前台验证

2026-12-29，`verifier:browser-check` 在 macOS arm64、Node.js v26.5.0 和 Chrome 前台标签页复核 M3/exit-2。三轮刷新均在 5 秒内，断连提示均在 10 秒内。同一标签页重连后自动显示停服期间的改动。

输入为 `f15a73e` 上的未提交工作区。下列命令得到源文件及测试清单摘要 `6c984eed079ab5ac6fc0e0b7c6421c702817339e5ff54686fc65a3fb4d609200`。

```sh
LC_ALL=C find src bin test -type f | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
```

## AC-1 前台连续三轮

下表为 15:12:04–15:13:26 UTC 的连续观测。起点为 UTC 时分秒，延迟均以毫秒计。三轮中 Chrome 的 `document.visibilityState` 均为 `visible`。

| 轮次 | CLI 退出 | 新标题可见 | 开始停服 | Disconnected | Data expired | 同端口重新监听 | Online 且标题更新 |
| --- | --- | ---: | --- | ---: | ---: | --- | ---: |
| 1 | 15:12:18.255 | 303 | 15:12:24.458 | 52 | 6090 | 15:12:36.852 | 1689 |
| 2 | 15:12:42.937 | 1607 | 15:12:49.141 | 1383 | 7398 | 15:13:01.535 | 1006 |
| 3 | 15:13:07.611 | 928 | 15:13:13.813 | 702 | 6718 | 15:13:26.179 | 356 |

### 复测方法

1. 分别在新临时目录初始化空板和带默认任务的样例。对样例运行 `status`、`next`、`context --inbox --limit 0`、`task show T-001 --context`。给非空样例准备下节所列记录，勿改动真实项目。
2. 用 `node bin/trellis.mjs ui --dir <样例目录> --port 0` 获得回环地址。Chrome 扩展直接发起的首次导航返回 403。本次先用临时回环页提供指向 `/` 的同源链接，停止该页的服务，再由原版 `startConsole({root, port})` 接管端口，点击链接进入。没有变更来源校验、客户端代码或响应内容。临时 Node 脚本仅调度样例操作、记录请求与时间并检查响应。
3. 筛选 `In progress` 和 `special`，选中 T-001。用 `task edit T-001 --title "Special Round-1" --by executor:browser-fixture --dir <样例目录>` 变更标题，每轮更换编号并保留特殊文本。CLI 成功退出约 6.2 秒后关闭服务，等待约 12.2 秒，离线将标题改为 `Special Rejoin-1`，按原端口重启。约 5.9 秒后进入下一轮。
4. 由同机浏览器工具连续只读采样页头、详情标题和可见性。CLI 退出、调用 `server.close()`、重新监听及首次读到相应 DOM 后均取真实 `Date.now()`。延迟包含采样开销。预演时等待选择器超时，故重新从第一轮完整记录。未替换时钟，未刷新标签页。

断连期间旧标题保留，三次最后同步时间分别固定在 15:12:22、15:12:48、15:13:12 UTC。提示从重试变为过期，没有续期。恢复后查询词、状态和所选任务仍在。空板与非空板均为 intake，G0 至 G7 待批，下一步为 G0 审批，完成数分别为 0/0 和 1/3，与 CLI 一致。

## AC-2 待办、筛选和证据

- 样例的六条决策均在 Inbox。用 `Todo` 和 `special` 只匹配与 T-001 存在写域冲突的 T-002。改搜 `RP-001` 后结果为空，点击第六条决策 R-006 的 T-001 按钮后清空筛选并定位任务。T-001 详情显示 `executor:browser-fixture`、相对写域和报告 RP-001。点击下游 T-003 可反查上游 T-001。
- T-001 的 A1 至 A5 依次显示 pass、fail、Missing evidence、inconclusive、retracted。只有 A1 为 Covered。T-002 的自由文本验收没有虚构编号。故意标为 done 的 T-003 仍显示缺少证据。空板显示 TASKS_EMPTY。另用快照测试核对 G5 的 EVIDENCE_MISSING 阻断。
- 列表和详情原样显示含尖括号、引号、中文和 `&` 的标题。标题里的 `<img>` 标记没有生成元素，DOM 中图片数为 0。

## AC-3、AC-7、AC-8 只读与隐私检查

- 浏览器资源清单及服务请求记录均指向同一个 IPv4 回环源。正式计时服务只收到 `GET /`、`/style.css`、`/app.js`、`/view.mjs` 和 `/api/v1/snapshot`，包含最后一次恢复至关服期间共 49 次快照。页面无调度、停止、审批或写入控件。
- 空板单独复测，非空板在每次有意 CLI 写入前后重新设定比较区间。对各区间的 `.trellis/` 相对文件清单和内容计算 SHA-256，启动、刷新和关服没有额外变化。旧证据和已释放租约由自动化测试另行比较原始文件，并监测临时锁及写调用。
- 在临时样例环境设置专用测试用户名及假凭据。扫描两个样例管理目录与 HTTP 响应未发现测试账号、绝对样例根或假凭据。报告正文、证据 URI、决策问题正文和模拟会话标记未出现在响应中。该检查不保证任意自由文本都能自动脱敏。
- 单独通过 `observeRun` 发布模拟观测，T-001 同时显示 mock、running 和 requested · Unverified。无观测时仍有同一租约，进程为 Unknown、模型为 Unverified。摘要过期、旧版签名验证及篡改拒绝由下列测试复核。没有调用真实模型，本记录不证明 AC-5，也不代表 G5 或 G6 审批。

## 自动化复核

以下 40 项测试通过。HTTP 反例覆盖非法 Host、异常或跨站 Origin、缺少专用头、写方法、未知路径、读取忙、无项目状态及非法端口。离线调度覆盖授权、问答、超时、中止和无报告的失败结果。健康检查覆盖 66 个模块，循环依赖和分层违规均为 0。

```sh
node --test test/console-snapshot.test.mjs test/console-server.test.mjs \
  test/console-refresh.test.mjs test/console-view.test.mjs \
  test/privacy-defaults.test.mjs test/evidence-privacy.test.mjs test/signing.test.mjs \
  test/runtime-console.test.mjs test/runtime-coordinator.test.mjs test/runtime-cli.test.mjs
npm run health
```
