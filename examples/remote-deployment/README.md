# 受管局域网部署演练

要先在一台电脑上分配任务，直接执行 `node examples/remote-deployment/main.mjs center`，打开输出中的 `url`。已有 Git 项目使用独立的 [project 入口](../local-worker.md)，仅支持本机运行。

以下受管模式用于 M6 实机验收。中心和 Worker 可以分别启动，只允许固定的三个文本生成任务，各用独立 Git 检出。浏览器面板只在中心回环地址提供任务分配与查看。远程 API 不接入模型、真实项目或任意命令。三台实体电脑的验证仍属于 T-039 和 T-040。

已有 Trellis 项目的单机自然语言规划和受限 Worker 控制见[本机项目中心指南](../local-worker.md)。它使用不同的 `project DIRECTORY` 入口和本机 Runtime。以下 `center`、`worker` 与 `assign` 命令仍服务这个固定合成板的受管演练，不会把实体多机验收视为已完成。

## 准备三台设备

在一台中心和两台 Worker 上准备相同的受信任 Trellis 代码版本，使用 macOS 或 Linux、Node.js 20 以上和 Git 2.29 以上。传递经审阅的程序和模板，排除开发工作区的 .git、.trellis、用户配置和密钥。只允许两台已获准的 Worker 出站访问中心专用 TCP 端口。用防火墙约束来源，禁止公网转发。以下地址仅为示例，替换成项目管理员分配的私网 IPv4 地址。测试时可在本机使用 127.0.0.1。

- 每台机器使用独立、非特权的受管服务账号。中心独占主板和外部锚，Worker 不能挂载或访问这些位置。外部锚置于独立备份和恢复域。文件权限检查无法证明备份域或不同实体机器的隔离。
- 各机用自己的密钥管理设施生成独立密钥，私钥不离机。使用专用私有 CA 直接签发短期证书。中心证书必须有 serverAuth 用途和中心地址的 IP SAN，Worker 证书必须有 clientAuth 用途。在独立管理通道核对机器身份及证书 SHA-256 指纹。服务不需要 CA 私钥。
- 在每台机器上准备独立的 keys 和 data 目录。中心另备 anchor 目录。它们都须为服务账号所有的 0700 目录，互不包含，data 与 anchor 初始为空。keys 下的 ca.pem、cert.pem、key.pem 分别为 CA 公共证书、本机证书和仅供本机服务读取的 PEM 私钥。此入口使用受保护的文件，不支持交互式口令或硬件密钥接口。配置及三个 PEM 文件均用 0600，不使用链接。检查上级目录、ACL 和备份策略，避免其他账号替换文件。
- 仅在受信任的机器上执行。固定宿主进程只接收任务包，环境仅传 PATH，与 Worker 使用同一系统账号。它没有操作系统级的恶意代码沙箱，不能改为执行任意外部负载。确保 PATH、Git 和 Node 来自可信安装。

## 配置及预检

在中心本机准备 center.json。管理配置放在数据目录之外。

    {
      "version": 1,
      "role": "center",
      "projectId": "demo-lan",
      "host": "192.168.50.10",
      "port": 9443,
      "localWorker": { "enabled": true, "maxConcurrency": 3 },
      "remoteWorkers": { "enabled": true },
      "scheduler": { "preferLocal": true },
      "keys": "/srv/center-keys",
      "data": "/srv/center-data",
      "anchor": "/mnt/independent/center-anchor"
    }

原有完整证书配置省略这三个新增节时默认采用上面的混合模式。将 localWorker.enabled 设为 false 可让中心仅管理远程机器。将 remoteWorkers.enabled 设为 false 会关闭远程监听，此配置文件仍需通过证书预检。两者均关闭时不调度。并发上限取 1 至 3。preferLocal 关闭时自动按容量使用率选择，再按机器 ID 排序。

在 Worker 本机准备 worker.json。第二台使用另一个 workerId，例如 bravo，以及其本机的证书和私钥。项目与机器名用小写字母开头，后面可以有小写字母、数字和连字符，总长度不超过 48。机器名保留 local、auto、remote。旧部署若占用这些名字，请先停发并核对身份和在途尝试，再迁移至新名字。

    {
      "version": 1,
      "role": "worker",
      "projectId": "demo-lan",
      "workerId": "alpha",
      "host": "192.168.50.10",
      "port": 9443,
      "keys": "/srv/worker-keys",
      "data": "/srv/worker-data"
    }

在各自代码根目录执行对应的预检。保存脱敏的系统、架构、Node、Git 和 OpenSSL 版本，保留指纹仅用于管理员的登记核对。预检只检查本机配置和工具，实际握手由下一步验证。

    node examples/remote-deployment/main.mjs check center.json
    node examples/remote-deployment/main.mjs check worker.json

## 启动及交接

1. 在中心执行以下命令。init 仅用于全新样例，拒绝覆盖非空目录。后续启动只运行 center。保持管理终端开启，输入 quit 或 Ctrl+C 可退出。

       node examples/remote-deployment/main.mjs init center.json
       node examples/remote-deployment/main.mjs center center.json

2. 在中心进程的本地标准输入依次键入下列命令。将占位符替换为独立核对的 Worker 证书指纹，使用大写十六进制、冒号分隔的 32 字节格式。没有网络管理接口。

       register alpha <ALPHA_FINGERPRINT>
       register bravo <BRAVO_FINGERPRINT>
       assign alpha T-001
       assign bravo T-002
       status

3. 在两台 Worker 本机分别执行一次下列命令。每次分配可领取一次，等候领取的时限为 120 秒。任务租期为 180 秒，适合固定短任务。该入口不自动续租、轮询或重试。查收与提交使用分别绑定的短期令牌，令牌只在内存中保存，最长 240 秒。

       node examples/remote-deployment/main.mjs worker worker.json

4. Worker 成功退出会返回 staged 和绑定信息。此时中心还未完成任务。通过独立的系统管理通道核对该机器的任务进程和 Worker 已退出、检出目录已清理、旧任务已隔离。不能只凭 Worker 返回值确认。中心操作员用 status 核对任务和绑定后，对每项已核实的尝试分别输入以下命令。verified-exit 是操作员的明确证明，不能根据回报自动填入。

       accept <LEASE_ID> <ATTEMPT_ID> verified-exit
       status

5. 中心复核提交、产物和证据后返回主板报告和证据编号。Worker 可按原租约查询自己的状态与关联编号。T-003 可在成为候选后再明确分配。

       node examples/remote-deployment/main.mjs receipt worker.json <LEASE_ID>

## 面板和自动分配

登记后，若要由中心在线选择机器，可先在每台 Worker 上启动单次等待。它替代步骤 3 的单次领取命令。

    node examples/remote-deployment/main.mjs wait worker.json

Worker 通过双向 TLS 每两秒报告一次可用状态，七秒未更新就不参与在线选择。接到一个任务后停止轮询，任务领取、暂存、退出及独立验收仍按上述流程执行。失败不会自动重试。已登记但没有报告在线状态的机器仍可用原有终端命令按机器名预先分配。

在中心打开启动时输出的回环地址，选择自动、仅本机、仅远程或具体在线机器。预览会显示最终目标，确认时目标变化须重新预览。也可以在中心终端输入下列命令之一，每条命令均授权相应样例执行。

    assign auto T-001
    assign local T-002
    assign remote T-003

本机任务由本机监督进程确认退出。远程任务仍须按步骤 4 在终端独立确认。面板不能登记机器、轮换证书或代替退出核实。

## 轮换、撤销和恢复

- 常规换钥时先停止分配，排空该机器的尝试。在独立管理通道核实新密钥和证书后，中心输入 `rotate alpha <NEW_FINGERPRINT>`，再在 Worker 切换证书和密钥，重新执行 check。轮换拒绝未决租约，使待领授权和旧令牌失效，历史指纹无法重新登记。
- 紧急撤销时输入 `revoke alpha`，同时由 CA 吊销证书并隔离主机。该 ID 停用，在途租约冻结。中心不自动拉取 CA 撤销列表。恢复需要核实新机器和新密钥，使用新 ID 登记。
- 中心重启会丢弃未领取的分配、令牌和未验收的内存暂存。检查 outstanding 和 status，未核实前停止分配。已提交但尚未关联主板的回执，使用 `recover <LEASE_ID> <ATTEMPT_ID>` 幂等恢复。提交结果不明时先查收，不重新启动宿主。
- 已撤销或到期的租约仍保留写域。操作者独立核对旧写权失效、进程退出及工作区隔离后才可输入 `release <LEASE_ID> <ATTEMPT_ID> verified-exit`。再次分配必须由操作者发起。查不到退出事实时继续冻结。
- 异常中断可能留下 data/active.lock。先隔离网络并确认原中心已停止，保留现场副本，对照独立锚、调度器检查点、时钟和未决租约。只在确认没有其他中心、检查点一致时，由管理员移走该进程标记。不要删除锚或自动清除外部写锁。恢复旧主板导致锚不一致时停止服务，按独立备份和审计恢复一致状态，禁止重置计数器。
- 回退前停发并排空两端，独立备份和检查兼容性。存在冻结项、部分写回或版本不兼容时不得降级。不能恢复一致性就保持停机。切勿用 init 修复既有部署。

## 复验

    node --test test/remote/deployment.test.mjs

测试仅用回环 TLS、临时证书和模拟宿主。系统权限、跨设备网络、物理断连和独立备份恢复须在受管设备另行记录。详见[安全模型](../../docs/security-model.md)。
