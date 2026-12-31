# 让总控中心把任务交给本机

在 Trellis 源码根目录操作。使用 macOS 或 Linux、Node.js 20 以上和 Git 2.29 以上。先选工作模式。所有模式都在本机终端输出带有 `url` 的 JSON，打开其中的回环地址，保持终端运行。输入 `status` 查看状态，输入 `quit` 退出。只读 Console 仍是独立入口。

| 想做什么 | 终端启动命令 | 执行范围 |
| --- | --- | --- |
| 先用本机试跑 | `node examples/remote-deployment/main.mjs center` | 临时样例，默认本机 3 槽，无需证书 |
| 处理已有 Trellis 项目 | `node examples/remote-deployment/main.mjs project .` | 指定 Git 主工作区，限本机，显式授权后可调用模型 |
| 接入其他机器 | `node examples/remote-deployment/main.mjs center center.json` | 已初始化的受管样例，限固定任务，支持混合或纯管理 |

## 第一次试跑

启动无参数的 `center`。面板应有一台在线的 `local` 和三个可分配的样例任务。选择“仅本机”或“自动分配”，点“预览”，核对执行机器后点“确认分配”。确认后即受理，完成时能看到报告与证据编号。也可在启动中心的终端输入以下命令，每条 `assign` 都明确授权执行该项样例任务。

    assign auto T-001
    assign local T-002
    assign local T-003
    status

选择尚未从网页分配的任务。重新输入 `status` 可核对 `attempts` 里的 `board.reportId` 和 `board.evidenceIds`。本机 Worker 常驻，每项会启动独立的固定文本生成进程，确认退出并清理检出后由中心验收。演练不使用模型和当前仓库的任务。正常退出会删除临时项目及演练记录。需要留存的演练请使用[受管模式](remote-deployment/README.md)。

## 实际项目

将下一条命令中的 `.` 换成已有 Trellis 项目的 Git 主工作区目录。末尾数字可省略，允许 1 到 3，默认 3。确认项目可信、已有 HEAD、宿主已安装并配置，项目在 `trellis next --role executor` 有可执行候选。中心不会自动初始化、批准 Gate、启用远程或自动调用模型。

    node examples/remote-deployment/main.mjs project . 3

### 自然语言离线演练

项目中心默认使用本地离线规划器。它只读取当前 `next --role executor` 的短标题、编号和优先级，不会把完整任务卡、绝对路径、日志或宿主凭据发送给规划器。下面的命令可以查询、澄清和预览，不会启动宿主。

    目前有哪些任务可以执行？
    只更新帮助
    只补充测试
    安排两个 Agent 并行处理高优先级任务

预览会列出任务编号、写域、执行宿主、提供方、请求模型、强度、Git 基线和运行限制。请核对后输入返回的 `确认执行 <nonce>`。普通的“继续”“批准”或“同意”不会授权运行。每次预览只有一个 60 秒确认句柄，重新预览会废弃旧句柄。

执行期间可输入以下命令。

    暂停派发
    取消运行
    结果 <runId> <taskId>
    查看执行结果和模型回执

结果中的进程状态、报告和证据、模型回执分别展示。缺少报告、证据、验证日志或脱敏回执时，结果保持未完成或未核实。配置中的模型名称和宿主退出码不能证明提供方实际服务的模型。

需要实际启动宿主时，必须由操作者从项目目录外提供私有路由文件。文件权限为 0600，每项固定为 MollyCloud `gpt-6.3-astra` high 或 OpenCode Go `hy4-flash` high，并包含预先核对的启动器 SHA-256。

    node examples/remote-deployment/main.mjs project . 3 --routes $HOME/.config/trellis/routes.json --receipts $HOME/.config/trellis/receipts.json


路由文件是顶层 JSON 数组，每项必须与内置预设完全一致，并额外带上启动器的 64 位小写 SHA-256。先在与项目中心相同的账号和 `PATH` 下确认实际会被找到的可执行文件，再生成文件。以下命令使用当前用户的配置目录，适用于 macOS/Linux 的 zsh 或 bash，且不会写入项目目录。

    ROUTE_DIR="$HOME/.config/trellis"
    mkdir -p "$ROUTE_DIR"
    chmod 700 "$ROUTE_DIR"
    CODEX_BIN="$(command -v codex)"
    DSH_BIN="$(command -v dsh)"
    test -n "$CODEX_BIN" && test -n "$DSH_BIN"
    if command -v sha256sum >/dev/null 2>&1; then
      CODEX_SHA="$(sha256sum "$CODEX_BIN" | awk '{print $1}')"
      DSH_SHA="$(sha256sum "$DSH_BIN" | awk '{print $1}')"
    elif command -v shasum >/dev/null 2>&1; then
      CODEX_SHA="$(shasum -a 256 "$CODEX_BIN" | awk '{print $1}')"
      DSH_SHA="$(shasum -a 256 "$DSH_BIN" | awk '{print $1}')"
    else
      printf '%s\n' '需要 sha256sum 或 shasum' >&2
      exit 1
    fi
    printf '[\n  {"host":"codex","provider":"MollyCloud","model":"gpt-6.3-astra","effort":"high","launcherSha256":"%s"},\n  {"host":"dsh","provider":"OpenCode Go","model":"hy4-flash","effort":"high","launcherSha256":"%s"}\n]\n' "$CODEX_SHA" "$DSH_SHA" > "$ROUTE_DIR/routes.json"
    chmod 600 "$ROUTE_DIR/routes.json"
    cat "$ROUTE_DIR/routes.json"

启动器更新后哈希会变化，需由操作者重新核验并更新路由文件。该哈希只绑定本机找到的启动器文件，不证明下游服务提供方或实际响应模型。路由文件可同时含两个预设，项目中心按候选位置轮换使用。只有在明确接受项目数据外发和费用后才执行带 `--routes` 的模式。若系统同时提供 `sha256sum` 和 `shasum`，示例优先使用 `sha256sum`。两个分支都直接传入文件路径，因此在 zsh 和 bash 中使用相同的参数解析。

1. 勾选本次要交给本机的任务。Codex 填写安装环境支持的模型 ID。DSH 使用 `configured`，由本机 DSH 配置选路。能力栏表示支持的适配器，预览显示检测到的宿主版本或不可用状态。版本和请求参数不能证明实际服务模型。
2. 设定最大轮次和每项时限。点“预览本次运行”核对任务、宿主、模型、写入范围、并发、Git 基线和计划摘要。确认项目数据可发送给提供方且接受可能产生的费用后，点“授权并启动”。预览 60 秒失效。新预览会替代旧预览，确认仅可使用一次。不要把本机端口转发给其他人。
3. “暂停派发”会阻止后续启动，已启动的进程可继续完成。“取消运行”请求停止当前运行。遇到需人工处理的问题、未确认退出、失败或授权范围耗尽时，先查任务状态和工作区。停止后重新运行须重新预览授权。关掉网页不会停止中心。退出项目中心会请求取消并等待当前运行结束。
4. 每项使用 `.trellis/worktrees/<任务ID>` 下的独立、分离 HEAD 检出，起点是预览时的已提交版本，主目录未提交文件不会复制。任务命令使用 `--dir ../../..` 指向唯一主板。工作树不检出管理文件，Git 索引仍保留已跟踪条目。验证命令从主板切换到各自的工作区。检查任务报告、证据和工作树中的变更后人工合并。系统不会自动提交、合并、覆盖或删除这些交付内容。未处理的同名检出会阻止再次运行。

在项目中心终端也可输入下列指令。先替换示例任务 ID。所有选中的任务都必须在当前候选内。预览参数最后两项分别是最大轮次和毫秒时限。用刚返回的 `nonce` 替换占位符，确认命令会实际启动宿主。运行标识用 `status` 返回的 `runtime.runId`。网页和终端共用一次运行，只保留最新预览。

    preview T-001:dsh:configured 4 120000
    start <nonce> confirm
    status
    pause <runId>
    cancel <runId>

多个任务用英文逗号连接，例如 `T-001:codex:MODEL_ID,T-002:dsh:configured`。请替换模型 ID。协议授权限定本轮任务，无法隔离同一系统账号下的所有文件访问。只为可信项目与宿主开启项目模式。运行级证据由项目主板保存，单项完成仍需独立评审。

## 无法派发时

- 无候选时先看 `trellis status` 和 `trellis next --role executor`，检查 Gate、租约及待处理决定。只展示可调度候选和当前运行涉及的任务，完整任务历史见只读 Console。
- 目标满载、离线、执行机器变化或确认失效时，刷新并重新预览。指定目标不可用不会转投别处。演练状态为“待核实”时由中心操作员按受管流程独立核实远程退出。
- 项目中心意外退出可能留下 `.trellis/project-worker.lock`。先由操作者核对旧中心、Worker、宿主进程和在途写域，保留工作区并检查主板租约和证据。只有确认旧进程已全部退出并完成核对后，才可移走该标记并重启。不要删除租约或用重新初始化恢复。

## 本机复验

    node --test test/local-node.test.mjs test/placement.test.mjs test/cluster-panel.test.mjs test/project-worker.test.mjs test/center-modes.test.mjs test/center-flow.test.mjs test/remote/deployment.test.mjs

M7 离线端到端复验使用临时项目、双宿主替身和独立工作树。

    node --test test/orchestrator-flow.test.mjs

测试用临时项目、回环双向 TLS 与离线宿主替身。实体局域网验收仍需 R-011 确定的一台中心和两台独立 Worker，见 T-039 和 T-040。
