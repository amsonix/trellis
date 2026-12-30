# T-012 双宿主交接核验

**第三次授权调度通过 T-012 的 A1、A2 实测核验，AC-5 证据已备齐，待独立 G5 评审。** 2026-12-29 UTC，`verifier:preflight` 在 macOS arm64、Node.js 26.5.0、基线 `f15a73e` 的未提交工作区复核。三次分别授权，各执行一次，均无协调器自动重试。各次结果不可拼接，以下样例编号均限于各自的隔离板。

## 第三次调度（300 秒）

操作者明确授权 R-004 所述的一次调度。每次尝试最多 4 轮、300 秒，费用未设上限。仅使用合成数字、必要交接材料、原生认证和本次响应元数据。真实运行 `run-3e55e5b03ede57e9` 的样例输入 SHA-256 为 `9ce8dfee0fe0c12a8ccb5601d29c2268a1b35107066b97b878b8412103d391d3`，算法见第一次调度。执行前预览与已准备的输入和隔离配置摘要一致。一次性启动保护已消耗。表中时间为 UTC，匿名会话及 Codex 回合均取原 ID 的 SHA-256 前 12 位。

| 样例任务与宿主 | 尝试与匿名会话 | 进程区间 | 产物、报告与通过证据 |
| --- | --- | --- | --- |
| A · T-001 · Codex CLI 0.180.0 | `attempt-0f56116747c046de` · `f18992458986` | 17:55:43.501 至 17:56:13.741 | `numbers.json` = `[19,4]` · `RP-001` · `EV-my90c33y-ltepss` |
| B · T-002 · DSH 0.3.0-rc.4 | `attempt-5b7413abdfa09766` · `a4a61512ba1b` | 17:55:43.502 至 17:56:29.041 | `factor.json` = `6` · `RP-002` · `EV-my90cfds-79wt3o` |
| C · T-003 · DSH 0.3.0-rc.4 | `attempt-a6ccd807346d6642` · `5415d7d5a96a` | 17:56:29.117 至 17:57:08.099 | `answer.json` = `138` · `RP-003` · `EV-my90da53-rfnkfw` |

### 交接与独立验证

A、B 进程重叠 30.239 秒。A 回合 `10dcea833616` 为 17:55:44.022 至 17:56:13.656，B 第 1 回合为 17:55:46.022 至 17:56:28.658。回合重叠 27.634 秒。A、B 各自持有独立写域的租约，重叠区间为 17:56:02.234 至 17:56:09.035，共 6.801 秒。进程与回合重叠无法说明提供方的实际推理区间。

C 在 A、B 退出后启动，第 1 回合为 17:56:30.405 至 17:57:07.718。按本次隔离会话代号和时间限定的工具调用记录显示，C 分别查询了两份上游报告并读取两份输入。`RP-003` 引用了两份报告、两份证据和三个文件。三项任务的报告作者与对应尝试一致，均由执行者自行领取、验证、提交报告和释放租约。协调器得到 `completed` 并退出 0。样例板三次 `verify` 均无失败，三个单项检查均返回 0。独立执行 `node examples/verify-handoff.mjs --dir "$demo"` 得到 `(19 + 4) × 6 = 138`，分别改变数值对和倍率后均拒绝旧答案。确认所有宿主关闭、无活动样例租约和打开文件后，将含本机路径的样例整体移到仓库外的私有临时目录，再次独立验证通过。

| 产物 | SHA-256 |
| --- | --- |
| `numbers.json` | `eb13768cb9138fe59addba29bec39bfbf8e6cffa6ca6a69ef50b640448ff6814` |
| `factor.json` | `06e9d52c1720fca412803e3b07c4b228ff113e303f4c7ab94665319d832bbfb7` |
| `answer.json` | `806ed966b29024dcd0b6c125cc9dd50f85cb9b180bed1a909de0f410983ac10e` |

### 实际模型与证据边界

**A 已补齐网关回执。** Codex 选择 `auto/gpt-6.3-astra`、high，保留原生工作区写入和按需审批。2026-12-29 UTC，`verifier:preflight` 按本次进程时间窗、原生会话和下表五个响应摘要，在 Magpie 0.1.7984 的本地用量记录中逐条核对。五个响应 ID 与会话均精确匹配，无重复和缺项。每条的 `served` 和 `model` 都是 `gpt-6.3-astra`，`asked_effort` 和 `effort` 都是 `high`，网关与上游状态均为 200。这证明网关记录的实际服务型号，未提供更细的内部构建版本。

原生会话摘要为 `f18992458986d1e8b58d297112c391600de9ccc09c99190751f4d6649cdb75cb`。五个完成事件的模型字段摘要均为 `0cda543f3c82dc0f5eda1b03226aeb2b15c861321cddd83bb3231ff187be48c3`。它逐条匹配网关的 `req`，因此先前仅检索公开型号无法判断 `served`。此次以同一响应 ID 的网关记录补证，原始事件和历史报告未改写。

| 完成时间 | 响应 ID 的 SHA-256 |
| --- | --- |
| 17:55:51.969 | `c46854875ec4bae060982812ead4c65e38ddabe0a407eac2e73f69937fc07e02` |
| 17:55:56.522 | `4176c31725e17b1f89405e584d18a3c350a161a0920bcb12b9d9f7f2cd48bd34` |
| 17:56:02.082 | `566a0e61a52ae4577728d054aa0357c47045ca7b223d887098c407745bfd1fcb` |
| 17:56:08.873 | `fe4ad67b9eb627e04e451d916e7ffcd78206c6de597a8ac5323ccbd5d059e728` |
| 17:56:13.577 | `a2613f5801f6e6f3843aea7ff7117e2c829bc5ab202bff92288fb87992b73ee7` |

DSH 两次都在路由注册后才进入回合，配置为 `dsh-opencode-go / hy4-flash`、high。B、C 分别有 17 和 12 次带用量的步骤结束事件。两个会话的回放元数据都来自请求型号，缺少提供方的响应 ID 和有效型号。OpenCode Go 0.7.3 对符合条件的 Chat Completions 会话默认优先使用 WebSocket，临时观察器仅处理 HTTP。实际运行未显式选择 HTTP，观察器未见匹配的 HTTP 事件。无法仅凭这个现象确认每步实际传输方式，亦无法由步骤数核算费用。

运行后仅在隔离副本显式设置提供方 `transport: http`。检查 `--dump-config` 确认传输方式和 `maxRetries: 0`，空输入两次完成注册，禁用凭据服务时仍被拦截。没有再次发送模型任务。日后若只使用 HTTP 观察器，应在运行前核对传输配置与回执覆盖范围。空输入检查不证明网关返回实际模型，无法补回本次缺失记录。

**B、C 的本地关联依据。** DSH 将当前会话 ID 传入模型请求，OpenCode Go 0.7.3 对这两种格式合规的会话 ID 保持原值并设置 `x-opencode-session`。下表给出可用于独立比对的完整 SHA-256，时间为本地观察的首末助手消息时间。29 个步骤均与本次回合对应，回放记录包含的提供方响应 ID 数为零。步骤数不可当作提供方计费请求数。

| 样例任务 | 本次会话 SHA-256 | 首末消息时间（UTC） | 步骤数 |
| --- | --- | --- | --- |
| B | `a4a61512ba1b6f5fef357aaa8b044e67adaef12aea4f3fe6fe5e40d94c1f6287` | 17:55:51.545 至 17:56:28.656 | 17 |
| C | `5415d7d5a96a2cac140f5e782f90bbc960325a4ae38930ec524c88432f7998c6` | 17:56:34.254 至 17:57:07.717 | 12 |

按 [OpenCode Go 会话说明](https://opencode.ai/docs/console/go/)和 [Console OpenAPI](https://opencode.ai/console/api/v2/openapi.json) 核对，公开的 `/api/v2/usage/export` 只按 UTC 日、成员或服务账号、提供方和模型汇总。它只接受 `range` 和 `user_id`，没有按会话或响应 ID 查询的参数，故未导出账号历史。本次补证使用操作者从 OpenCode Console 的日志 → Requests 提供的两条请求详情。会话标头用于关联，实际服务型号取自成功请求和对应的提供方尝试记录。

### R-005 会话补证与结论

2026-12-29 UTC，`verifier:preflight` 将两条详情与本次隔离会话的最后一步交叉核对。每条 `id` 与 `requestID` 一致，`sessionID` 与会话标头一致，按 UTF-8 取 SHA-256 后分别匹配上表 B、C。两条均为 `opencode` 的 Go 推理，`POST /inference/go/openai/v1/responses`、`openai-responses`、WebSocket 流式传输，超出原 HTTP Chat Completions 观察器的采集范围。

| 任务 · 第 1 回合 | 请求 ID 的 SHA-256 | 请求起止（UTC） | 末个 Token（UTC） | 输入 / 输出 / 缓存读取 / 推理 Token |
| --- | --- | --- | --- | --- |
| B · 步骤 17 | `a652824a41827f7231eb6a74b4fd69eaae7ad9d5c13325ff52816e72943bd19f` | 17:56:25.417 至 17:56:28.747 | 17:56:28.595 | 394 / 74 / 22272 / 67 |
| C · 步骤 12 | `49e95d41c77f0c062add5afca6fb36823489cc95336bb2332e3177b336df0f4b` | 17:57:05.424 至 17:57:07.457 | 17:57:07.447 | 550 / 21 / 22272 / 14 |

两条的 `requestedModel`、`model` 和唯一一次 `attempts[0].model` 均为 `hy4-flash`（Hy4.1 Flash），`reasoningEffort` 为 `high`。请求与尝试状态均为 200，结果 `succeeded`，结束原因为 `stop`，两条均未显示换模。四项用量与各自的 DSH 末步逐项相同。B、C 末步分别始于 17:56:25.015 和 17:57:04.876，末个 Token 分别早于本地助手消息 61 和 270 毫秒。B 的网关完成时间晚于宿主回合结束 89 毫秒，仍在进程关闭前。

- **A1 通过。** 按 GLOSSARY 的模型回执定义、ARCHITECTURE 的逐轮复核和 VERIFICATION 的 AC-5，核对单位是宿主执行回合。A、B、C 各一个回合，三个回合均有对应的服务型号记录，同一调度内 A、B 的宿主执行时间重叠。原运行的三个 `verified: false` 保持原样，独立补证不回写运行观测。
- **A2 通过。** 授权和上述回执均已核对。下游读取记录、报告与上游证据相符，独立重算为 138，变更任一输入均拒绝旧答案。第一次、第二次运行的失败结论保留。
- **范围限制。** DSH 的 29 个步骤中只核实了两个末步的提供方型号。其余 27 步的路由未知。末步请求发生在 A 退出后，不能据此推断两种模型同时推理、全程未换模、内部构建版本或总费用。请求详情由操作者提供，未独立登录提供方或认证导出的真实性。

#### 输出项辅助关联（此前检查）

2026-12-29 UTC，`verifier:preflight` 按第三次运行的会话摘要和时间窗检查了两个隔离会话，未重跑推理。OpenCode Go 0.7.3 的会话统计与 DSH 的 `compactionAnsweredRoute` 都取自助手消息的 `source.model`，没有提供独立于请求设置的服务型号。两份回放的 `blocks[].native.openai.itemId` 覆盖了 29 个步骤，共有 59 个不同的输出项 ID。输出项包括消息、工具调用和推理项，不能当作 59 次请求或 59 份模型证明。

| 会话 | 消息 / 工具调用 / 推理项 | 输出项总数 | 会话与输出项集合摘要 `itemSetSha256` |
| --- | --- | --- | --- |
| B | 2 / 16 / 8 | 26 | `00a051c6ce1fa08fb12c882b464b40c4c42590ed56021afd9166afd309057d42` |
| C | 2 / 21 / 10 | 33 | `838b0507f4f05cf343349613c4a0dc7f78974e2b6fe53aec6f485c561cab2024` |

若网关能提供这些输出项的摘要，可分别运行 `node examples/verify-handoff.mjs --compare-items`。通过标准输入传入一个 JSON 对象，`sessionRef` 取上表对应的完整会话摘要，`itemSetSha256` 取本表集合摘要，`itemRefs` 为提供方给出的逐项摘要数组。每个摘要是原始 ID 按 UTF-8 计算的 SHA-256 小写十六进制字符串。将会话摘要置于首行，其余摘要按字典序排列，每行一个，以 LF 分隔且结尾无换行，再对整体计算 SHA-256。空集和重复项会被拒绝。此项比对可辅助关联，不能确认记录来源、请求状态、有效模型或改路由。提供方无法返回输出项时，仍可直接复核按会话关联的逐请求回执。

#### 给 OpenCode 支持团队的请求草稿（留档，未发送）

[官方支持页](https://opencode.ai/console/support)要求使用 OpenCode 账号关联的邮箱向 `help@anoma.ly` 申请数据副本。操作者已提供两个回合的请求详情，本次无需外发。保留 R-006 引用的原草稿，决策记录由人类处理。

> **Subject — Request for model routing records for two OpenCode Go sessions**
>
> Hello OpenCode Support,
>
> Could you provide a metadata-only record of the requests made through my OpenCode Go account for the following two sessions on 29 December 2026? The times are UTC. The session references are lowercase SHA-256 hashes of the UTF-8 `x-opencode-session` values.
>
> - 17:55:46–17:56:29 UTC · `a4a61512ba1b6f5fef357aaa8b044e67adaef12aea4f3fe6fe5e40d94c1f6287`
> - 17:56:30–17:57:08 UTC · `5415d7d5a96a2cac140f5e782f90bbc960325a4ae38930ec524c88432f7998c6`
>
> The client requested `hy4-flash`. For each matching request, please include its session reference, UTC time, a pseudonymous request or response reference, completion status, the model actually served and any fallback or rerouting. If available, SHA-256 hashes of the individual output item IDs would also help us match the records. Please omit prompts, generated content, credentials, raw session IDs and unrelated activity.
>
> If these records are unavailable, could you confirm whether there is a way to obtain model-level receipts for just these two sessions? Thank you.

## 第二次调度（300 秒）

操作者对 R-003 所述参数明确授权一次，沿用合成数字、必要交接材料和本次响应元数据范围。每次尝试最多 4 轮、300 秒，未设金额上限。使用新的隔离板，预览只列 A、B 为可启动项。以独占创建的一次性文件防止重复执行。运行代号 `run-c28bddb0c80d8c29`，输入摘要 `30feb1ca6461f06c3e7ea3cf24f345d1e0b0e405bed9dbee13a4082c5848462d`，算法与第一次相同。下表时间均为 UTC。

| 样例任务 | 尝试与匿名会话 | 进程区间 | 结果 |
| --- | --- | --- | --- |
| A · T-001 | `attempt-9027fdf353bafdd3` · `d57ee5d07493` | 17:23:48.984 至 17:24:44.504 | Codex CLI 0.180.0 选择 `auto/gpt-6.3-astra`，high。回合 `660d18e2d26e` 于 17:23:49.347 开始，17:24:44.478 完成。进程退出 0。 |
| B · T-002 | `attempt-caa23ac7a7a4299c` · 无会话 | 17:23:48.985 至 17:23:50.503 | DSH 0.3.0-rc.4 配置 `dsh-opencode-go / hy4-flash`，high。启动校验失败，退出 1，协调器记录 `HOST_EXIT`。未进入模型回合。 |
| C · T-003 | 未分发 | 无 | B 尚未完成，依赖条件不满足。 |

**A1 未通过。** 进程重叠 1.518 秒。Codex 以临时启动脚本启用仅本进程的 SSE 诊断，预览显示脚本版本未知，另行核对了执行文件及 CLI 版本。未扩大写入范围，保留按需审批，仅加载样例项目指令。按同一回合的创建和完成事件配对，得到五个响应 ID 的 SHA-256 前 12 位，依次为 `96ad7a98d1f5`、`74544cde62eb`、`58591fd56c36`、`8539f5cc700a`、`870ac9c5c897`。五个完成事件均有用量。脱敏过滤器把白名单以外的模型字段统一记为 `other`，未保留原值，无法还原具体版本或改路由关系。DSH 没有模型回执。不能证明两个模型的身份或推理重叠，费用也无法从这些摘要确定。

**A2 未通过。** A 自行领取、验证和完成，样例报告 `RP-001` 和通过证据 `EV-my8z7jsx-2ejrfj` 可关联。`numbers.json` 为 `[17,6]`，SHA-256 为 `20a90cd3723764f0cbefe773d94d79763619b0316ab5786c3566b7d224f935fa`。独立运行 `node check.mjs T-001` 返回 0。B 未领取，缺倍率文件和下游答案，`node examples/verify-handoff.mjs --dir "$demo"` 返回 1 和 `HANDOFF_CHECK_FAILED`。无法对本次交接执行两种变更输入反例。

协调器退出 3。确认两端关闭、样例无活动租约和打开文件后，将含本机路径的临时样例整体移至仓库外的私有临时目录。没有代写报告、释放在途租约或重新分发。

### 启动故障与无推理复核

隔离配置在 `headless-runner` 的原有 `headlessStartup` 依赖上增加了 `trellisReady`。首次预检停用了正式启动器，只验证了可选观察插件最终能收到就绪事件。实测时就绪插件安排定时检查后立即返回，加载器在它发布服务前审核必需插件，判定 `headless-runner` 缺少 `trellisReady`。这是临时验证配置的启动顺序错误。不能据此判断账号或模型不可用。

复核时只在隔离副本改为等待注册完成。下例为就绪插件的核心逻辑，加载器必须能等待 `apply` 返回的 Promise。

```js
export const inject = ['llm'];
export async function apply(ctx) {
  for (let i = 0; i < 80; i++) {
    let ready = false;
    try {
      ready = ctx.llm.providerRetryPolicy('dsh-opencode-go').maxRetries === 0;
    } catch (error) {
      if (error.code !== 'NO_ADAPTER') throw error;
    }
    if (ready) {
      ctx.provide('trellisReady', { ok: true });
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw Error('route not ready');
}
```

仅对已检查的 DSH 0.3.0-rc.4 隔离配置，使用 `dsh headless --json - </dev/null` 保留真正的必需插件校验。该版本在创建会话前拒绝空输入。原检查稳定复现缺少服务。修正后的三次检查均先就绪，再因 `a task is required` 拒绝空输入。关闭凭据服务的负例仍被就绪检查拦截。各次退出码均为 1，必须区分错误原因并确认没有会话或推理请求。此对照只验证启动顺序，未验证真实推理、权限交互或提供方响应。

后续核验需保留按请求关联的实际模型版本或可与提供方记录比对的摘要，避免把所有未知值合并。Codex 可核对 [SSE 事件来源](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/codex-api/src/sse/responses.rs)及[日志过滤范围](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/state/src/log_db.rs)。OpenCode Go 只接受本次响应元数据或提供方逐请求记录。不能把按账号、日期或配置模型汇总的用量作为替代。任一方无法取得可核实来源时不得继续付费验收。

## 第一次调度（120 秒）

操作者授权一次隔离试验，Codex 6.3 Astra high 与 DSH Hy 4.1 Flash high，费用未设上限。每次尝试最多 4 轮、120 秒。允许使用现有账号的正常认证及本次请求的执行记录。样例仅包含合成数字和交接材料，使用测试夹具的合成门禁。原外部临时目录默认只读，因此在主工作区忽略的临时子目录中新建了独立样例板。Codex 对该目录原生返回 `workspaceWrite` 和 `on-request`，无额外写入根目录。正式运行未放宽权限。建板前后主板的状态、任务和租约文件摘要一致。

运行代号 `run-40aa0dd39c1c20dd`。输入摘要 `ed97f1d236aa5cc304adf67cd5303eee5d966d86f25673e69e418130cce98610`。按样例 `AGENTS.md`、任务表、`check.mjs` 的顺序分别计算 SHA-256，再用竖线连接十六进制结果并计算 SHA-256。下表中的会话和 Codex 回合代号取原 ID 的 SHA-256 前 12 位。起止时间为同机观察到的进程启动和关闭时间，均为 UTC。

| 样例任务 | 尝试与匿名会话 | 进程区间 | 宿主、请求与结果 |
| --- | --- | --- | --- |
| A · T-001 | `attempt-db3a33c276e375fa` · `7de55ba942ac` | 16:43:40.500 至 16:45:40.786 | Codex CLI 0.180.0 选择 `auto/gpt-6.3-astra`，high。回合 `ebd0896c811d` 超时，`TIMEOUT`，模型未核实。 |
| B · T-002 | `attempt-0322881e40248fb8` · `473c1e22d437` | 16:43:40.500 至 16:43:43.768 | DSH 0.3.0-rc.4 请求 `dsh-opencode-go / hy4-flash`，high。回合 1 返回 `NO_ADAPTER`，协调器记为 `HOST_PROTOCOL`。没有有效模型回执。 |
| C · T-003 | 未分发 | 无 | 上游未完成，未执行下游消费和变更输入反例。 |

- **A1 未通过。** 两个宿主进程有 3.268 秒交集。Codex 回合在 16:43:40.706 开始，16:45:40.533 非正常完成。DSH 回合为 16:43:43.417 至 16:43:43.668。两个进程均返回 0，协调器检查终态后退出 3。Codex 发出六次用量更新，无法凭此核实实际模型、请求次数或费用。DSH 第一步未返回用量。无法证明两种模型同时推理。
- **A2 未通过。** A 在 16:44:33.056 自行领取任务，写入 `numbers.json`。独立检查 `node check.mjs T-001` 返回 0，数组为 `[13,8]`，文件 SHA-256 为 `bb147831c307b56c479f9ec8657d0b97222b60019c58f633d36b763c1e60c91d`。A 未提交报告或证据。B 未领取，缺少 `factor.json` 和 `answer.json`，独立验证器返回 1，`HANDOFF_CHECK_FAILED`。没有可追溯的上游报告和证据编号。
- **恢复。** 确认两个宿主关闭且样例目录无打开文件后，协调者在样例板通过 `lease release` 和 `task recover` 释放 A 的遗留租约，保留原产物，三项均回到待办。未重新分发。

样例隐私复查发现，临时板的 `sessions.json` 自动保存了样例根目录的绝对路径。确认无在途进程和租约后，将整个样例原样移到仓库外的私有临时目录。主板只保存脱敏结果。会话快捷方式的路径存储行为尚未修改。

### 第一次失败诊断和离线对照

1. Codex 通过 Magpie 选中了目标路由。线程用量查询在预检中返回 `-32600`。本次回合没有获得证明实际模型的逐轮回执。超时发生于写入产物后，现有事件不足以判断剩余步骤耗时的具体原因。
2. [模型目录](https://models.dev/api.json)中的 `hy4-flash` 对应 Hy4.1 flash。独立 DSH 配置加载了 OpenCode Go 0.7.3。预检验证了原生凭据引用和模型配置，漏查 headless 中的提供方注册状态。按本次匿名会话和时间范围核对失败元数据，第一步没有注册 `dsh-opencode-go`。该版本 headless 默认禁用托管凭据服务，单独配置存储路径不会启用它。
3. 只在临时配置中使用宿主文档提供的 `credentials.disabled: false`，保持单个已授权账号、重试上限 0 及原审批设置。停用 `headless-startup` 和 `headless-runner` 后，以 `ctx.llm.providerRetryPolicy` 检查注册。禁用凭据服务时连续四次未注册，启用后由未就绪变为已注册且重试上限为 0。该对照没有发送任何模型任务。后续应在注册就绪后才分发，不可仅凭 CLI 帮助或配置合成成功判断可用。
4. 常用配置未改动。没有查询其他历史会话或按日期导出的账号用量。下一次真实尝试需重新授权，并先确定能按请求或回合复核两个模型的证据渠道。

## 隔离样例与独立核验

先用 Node.js 20+ 在源码根目录运行 `node examples/verify-handoff.mjs --self-test`。自检只使用内存样例，不启动宿主。

真实试验使用新建的独立样例板，换掉[离线示例](../../examples/agent-handoff.md)中的数值。每份产物是样例根目录下不超过 4096 字节的普通 JSON 文件，使用十进制安全整数，不带小数或指数。

| 任务 | 产物 | 约定 |
| --- | --- | --- |
| A | `numbers.json` | 两个整数的数组 `[x, y]`，和非零 |
| B | `factor.json` | 非零整数 `k` |
| C | `answer.json` | B 所用宿主在 A、B 完成后读取两份报告和产物，写入整数 `(x + y) × k` |

核对报告引用与事先约定的输入，待写入结束后运行 `node examples/verify-handoff.mjs --dir "$demo"`，其中 `$demo` 指向隔离目录。脚本只读三个文件，重算结果并在内存中分别将数值对和倍率取反。两次都必须拒绝旧答案（`STALE_ANSWER`）。退出码 0 仅证明计算与反例符合约定，不能证明实际读取过程或模型身份。

## 授权与脱敏回执

按[调度指南](../../examples/host-orchestrator.md)预览。仅在操作者确认一次 Codex CLI 与 DSH 调度的模型、数据范围、费用上限、轮数、时限及可核实回执来源后执行。DSH 的 `configured` 只代表配置。缺授权或回执来源时不启动，不自动重试。

由独立验证者现场核对宿主或提供方逐轮执行回执，按下列字段提供脱敏摘要。仅保留匿名代号与可复核引用，省略凭据、账号、绝对路径、原始会话 ID 和日志。

- 每轮记录同一运行代号、尝试与会话代号、任务编号、起止时间与时区、宿主及版本、请求模型、实际模型与改路由记录、回执来源及引用。确认 A、B 执行区间有交集，两个有效模型确实不同。配置、别名与自述不足以核实。
- 逐项关联相对产物路径、报告编号和证据编号，核对 C 引用 A、B 两份报告及输入。记录输入摘要、环境、验证人和核验时间。实测后分别保留 `review` 回执复核与 `test` 独立核验结果。缺任一实测环节均不得通过。

### 逐响应脱敏与复核（第二次试验后新增）

第三次运行的 A 可使用 `node examples/verify-handoff.mjs --compare-gateway` 整组复核。将上文 A 的会话摘要、完成事件模型摘要、五个不同的响应摘要分别填入 `sessionRef`、`modelSha256`、`responseRefs`。仅从同一运行的网关记录取 `native_session`、`response_id`、`req`、`model`、`served`、`asked_effort`、`effort`、`status` 和 `upstream_status` 组成 `records` 数组。四个字段组成单个 JSON 对象，从私有管道输入。脚本不会自行打开账号记录，输出只含 `matches` 和 `verified: false`。此模式针对本次 Astra high 目标检查字段和集合一致性，响应缺失、重复、跨会话、服务型号或强度不符和非成功状态均不通过。输入的真实来源和预期响应清单须由验证者独立确认。

第三次运行的 B、C 可用 `node examples/verify-handoff.mjs --compare-go` 在私有管道中一起核对。标准输入为单个 JSON 对象，包含两个数组，顺序任意。

- `expected` 由复核者从样例任务和上文脱敏表独立准备。每项包含 `taskId`、`sessionRef`、`requestRef`（两个引用均为完整摘要），以及毫秒时间戳 `stepStartedAt`、`messageAt`、`closedAt`（末步开始、末条助手消息、进程关闭）和本地 `inputTokens`、`outputTokens`、`cacheReadTokens`、`reasoningTokens`。
- `records` 每项为一个含 `event` 的 Requests 投影，仅取请求与会话 ID、`requestHeaders` 中的 `x-opencode-session`、协议及路径、提供方及模型、推理强度、状态、结束原因、尝试、时间及用量等比对字段。排除其他请求头、账号、位置和正文。不要将原始记录写入仓库。

该模式限本次两条末步请求的格式。要求单次成功、缓存写入为零、摘要与用量精确匹配、末个 Token 不晚于本地消息且请求在进程关闭前完成。缺项、重复、跨会话、型号冲突或时间窗不符均非零退出。成功只返回 `matches: true` 和 `verified: false`，来源和任务对应关系仍由复核者确认。

从源码根目录运行 `node examples/verify-handoff.mjs --self-test`。该脚本独立于 `trellis run` 和 Console，不启动宿主、不写账本。以下示例只使用合成数据。

```sh
node examples/verify-handoff.mjs --receipt <<'JSON'
{
  "host": "codex", "taskId": "T-001", "attemptId": "example-attempt",
  "sessionId": "example-session", "turnId": "example-turn",
  "events": [
    {"type":"response.created","response":{"id":"example-response","model":"example-build-1"}},
    {"type":"response.completed","response":{"id":"example-response","model":"example-build-1"}}
  ]
}
JSON
```

一次处理一个提供方响应。经授权的观察器可在内存调用 `summarizeReceipt`，或将上述结构通过管道送入 `--receipt`（单个 JSON，最多 1 MiB）。真实数据只取必要的事件元数据。不要复制整个宿主日志、在命令参数或脚本中写入真实 ID，也不要采集消息正文、认证信息或其他会话。流式接入可为每个响应新建 `createReceipt(host)`，依次 `push(event)`，正常结束后调用一次 `finish()`。流式接口只返回响应摘要，观察器须另行关联本次任务与回合。解析、传输或关联失败时丢弃该响应，不拼接不同请求。

| 入口 | 接受的事件 | 失败条件举例 |
| --- | --- | --- |
| Codex，T-001 | 同一 ID 的 `response.created` 和 `response.completed`。完成事件须有 `response.model` 或 `openai-model` 响应头 | 只有配置或创建事件、模型与响应头冲突、回执缺失、重复终态 |
| DSH，T-002 或 T-003 | OpenCode Go 的 Chat Completions 响应块，结束块须带模型和正常 `finish_reason`，可附一个同 ID 用量尾包 | 只有 headless 用量、多个选择、截断、重复尾包、响应 ID 变化。其他协议需另行复核 |

在已授权的独立 DSH 进程中，先用 `isGoChatRequest` 筛选本次请求的来源、方法和路径。只允许 `https://opencode.ai` 的 POST 请求。本机 OpenCode Go 0.7.3 默认基址对应 `/inference/go/v1/chat/completions`，[公开模型目录](https://models.dev/api.json)的 `opencode-go` 条目对应 `/inference/go/openai/v1/chat/completions`。完整路径须精确匹配，带查询串、其他域名、模型列表和其他协议均不处理。目录只用于核对接口和请求型号。观察器还须检查成功状态和完整流终止信号，仅在正常结束后取摘要。不要在共享宿主中仅靠路径筛选会话。

### 第三次调度前的离线联调

2026-12-29 UTC，`verifier:preflight` 在基线 `f15a73e` 的未提交工作区使用隔离样例和两个模拟程序。子进程的搜索路径只包含模拟程序和 Node.js。运行 `run-add06d9670479ba6` 中 A、B 的进程重叠 854 毫秒。C 读取两份报告和两份文件，提交结果 `(19 + 4) × 6 = 138`。样例报告 `RP-003` 引用了 `RP-001`、`RP-002` 和两份上游证据。独立验证器重算通过，分别变更两份输入后均拒绝旧答案。三个响应均保留 `verified: false`。

另用内存事件检查隔离观察器。在只识别插件默认路径时，公开目录路径的合成响应被遗漏，其他协议也被错误接收。改用上述精确筛选后，两条路径的分片明文和 gzip 对照均取得预期摘要，七类无关请求均被排除。真实 DSH 启动器在空输入下两次完成路由注册，关闭凭据服务时拦截。此轮没有发送模型任务，不能证明真实网关返回了哪些模型字段，也不改变第二次调度的失败结论。

`attemptRef`、`sessionRef`、`turnRef`、`responseRef` 和 `modelSha256` 均为相应原值按 UTF-8 计算的完整 SHA-256 十六进制摘要，数字轮次先转十进制字符串。仅展示符合目标型号及日期格式的 `reportedModel`，其余返回 `null` 并保留摘要。不同版本仍可区分。摘要可关联，低熵值可枚举，仍须限制分享范围。旧试验中的 `other` 和截短引用无法补算为完整摘要。

独立验证者从同一请求的提供方记录取得响应 ID 和实际模型版本，与先前采集的两项摘要组成单个 JSON 对象，经私有管道送入 `node examples/verify-handoff.mjs --compare`。输入字段为 `responseRef`、`modelSha256`、`responseId`、`model`。两项都精确匹配才返回 `matches: true`，否则非零退出。两种模式均保留 `verified: false`。此比对只能核对字段一致性，无法认证输入来源。遇到别名、改路由或不一致时仍需核对提供方的完整映射。任一宿主回合缺少可关联的执行回执、改路由链有缺失、缺独立复核或两个有效模型相同，均不得通过 AC-5。逐请求全量覆盖需另有证据。
