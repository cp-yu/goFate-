## Context

`project.root` Requirement「角色初始条件」已规定性格 SHALL 作为角色自主行动的倾向依据，而不是限定玩家可以表达哪些期待的固定人格选项；`docs/设计.md` §3.2 同样明确「自由文本，不是固定人格选项列表」。当前实现与之偏离：

- `src/shared/types.ts`：`RuleConfig.personalities: string[]`。
- `src/shared/schema.ts`：`validateRuleConfig` 强制 personalities 为非空字符串数组；`validateCreationCommon` 强制 `rules.personalities.includes(personality)`。
- `data/sample-rules.json`：提供 6 个固定选项。
- `src/web/Creation.tsx`：性格用 `<select>` 下拉，初始值取 `rules.personalities[0]`。
- `scripts/verify-providers.ts`：构造 rules 时带 `personalities: ['好奇']`。
- `tests/creation.test.ts`：断言 `personality: '神秘'`（不在固定列表）被拒绝。

承载侧无需改动：`Character.personality` 本就是自由字符串，`state.ts`、Jev 上下文（`buildStateContext`）与生成上下文（`generationPrompt`）均按文本透传性格，全仓引用核查只命中上述位置。

## Goals / Non-Goals

**Goals:**
- 创建角色的性格输入为任意非空自由文本，规则层不再提供或校验固定人格选项列表。
- 类型、校验、样例数据、脚本、UI 与测试一次收敛，`npm test` 与 `npm run typecheck` 全绿。

**Non-Goals:**
- 不处理其他已识别偏离（Buff 数量限制、性别字段、心想事成度表达方式等）。
- 不改 `Character.personality` 的承载结构，不改 Jev/LLM 提示词中性格的用法。
- 不为旧 rules 文件做迁移或多余字段清理（校验只拒绝缺失必需字段，不拒绝未知多余字段，旧文件携带 `personalities` 将被忽略）。

## Decisions

- **彻底删除字段而非保留为可选提示**：`personalities` 的唯一消费方是 includes 校验与 UI 下拉；保留可选字段会留下"半固定列表"的歧义语义，与契约「不是固定人格选项列表」冲突。删除后 `RuleConfig` 更小，`sample-rules.json` 与 `verify-providers.ts` 同步收敛。
- **UI 用文本输入（`<input>` 或 `<textarea>`）替换 `<select>`**：保持现有 label「性格」与表单结构，去掉 `rules.personalities[0]` 初始化逻辑，空值仍由前端 `required` 与服务端 `requireString` 双层拦截。
- **测试改写为正反两面**：删除「未知性格被拒绝」断言，新增「列表外自由文本（如『神秘』）被接受并原样进入快照」断言；越界心想事成度、Seed 年龄、未知 Buff 的拒绝断言保持不变。
- **拒绝方案——仅放宽校验、保留 personalities 作为展示提示**：被否，理由见第一条；同理否决"UI 保留下拉但允许自定义项"的折中（datalist），避免暗示存在推荐固定集合。

## Risks / Trade-offs

- [旧 rules 文件携带 personalities 字段] → 校验不拒绝未知字段，字段被静默忽略，行为安全；文档（README 玩法要点）不依赖该字段。
- [自由文本可能过长或仅有空白] → 服务端 `requireString(value.personality, '性格')` 保留 trim 后非空校验，输入长度与意图文本一致由 UI 层约束，暂不设服务端上限（与设计一致，性格描述不参与长度敏感逻辑）。
- [删除字段属接口变化，外部若按旧 rules 模板生成配置会失败] → 本项目 rules 为服务端本地数据（`data/`），非公开 API；`formatVersion` 不变，无下游消费者。

## Open Questions

None
