# 05 — Agent 可用性

Type: research
Status: resolved

## Question

从 Agent 的视角看，Trellis 的错误与返回值是否可行动？请评估：错误信息是否包含「下一步该做什么」（抽样所有错误码，统计有多少带修复指引）、返回体是否有分页与截断标记、失败时是否区分「用法错」「状态不允许」「环境问题」、以及一个 Agent 只读 skill 是否能完成 claim→work→finish 全流程（用 skill 文本与 CLI 实际行为逐步比对）。给出 1–5 分扣分点。
## Answer

**2/5。** 四条致命/严重：skill 教的 `next --batch --role <role>` 会被严格等值比较挡住（`executor:me` → waiting，Agent 按 skill 停机）；`next --context` 从未被转发（空操作）；skill 教的 `task add` 会静默把 G3/G4 置 stale，随后 G5 被拒；`doc check` 在 init 的空模板上判 PASS 且 `gate --approve` 不跑 checks。错误码：338 处构造 / 86 个 code，参数类 81% 点名缺什么，**状态类仅 18% 给下一步，64/86 个 code 任何消息都不给指引**。分页：16 个集合面仅 4 个带信号，且 CLI 内部两套约定。
