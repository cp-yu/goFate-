# Design: align-round-event-mechanics

## Context

现状（代码证据）：`src/ai/questions.ts` 的 `countQuestion` 让 Jev 给出本轮事件总数的概率分布，`src/game/events.ts` 的 `sampleCount` 抽取数量 N、`sampleAutonomous` 无放回抽样多件；`matchQuestion` 只为玩家意图选一个匹配事件；LLM 生成的 `narrative` 字段承担轮次叙事。语义模型 `event.catalog` 的「本轮事件数量与冲突选择」与 `project.root` 的名额/多件 scenario 把该机制固化成了契约，与 `docs/设计.md` §6.1–§6.4、§13.2 冲突。

关键裁决（supervisor，裁决 (a)）：玩家介入轮**不含**自主事件；名额语义与「玩家事件优先排除冲突自主事件」scenario 删除；冲突排除仅作为事件组件代码能力保留，不再是轮次管线契约。

## Goals / Non-Goals

**Goals:**

- 自主轮：发生前提过滤后的合格候选中，按事件 Choice 权重取最可能一件。
- 玩家轮：成功/失败对应事件各一个（独立 choice 问题），按 P 投骰采用对应侧；缺侧 LLM 补全沿用原 P/R；失败可空。
- 叙事由程序拼接（固定句式 / 事件原文 / 平淡模板），LLM 结构化输出不再含叙事。
- record 对齐设计 §13.2：删除 count 字段，玩家检定改为 `check`（intent、successEvent/failureEvent 的 source 与文本、p、r、result）。
- 删除事件数量机制的数据与校验（`eventCountOptions`）。

**Non-Goals:**

- 能力贡献分机制、心想事成度 P 依据、worldQuestion 120 字截断、性别字段、Buff 10 选 3、世界文本导入、Seed 同构与年龄限制、子步机制、Jev 请求合批策略均不动（范围外偏离不处理）。
- 不做存档迁移；不引入新语义元素或关系。

## Decisions

1. **单件选取算法**：前提过滤（`eventEligibilityThreshold`）→ 合格候选的 Choice 权重 → 取最大者；权重并列时按 `eventId` 字典序稳定取一（确定性、可测试，替代原随机源抽样）。合格候选权重总和为零时对合格候选补问一次 Choice，仍为零则零事件（平淡模板）。备选"保留抽样只把 N 固定为 1"被否：决策明确"不做随机抽样"。
2. **两侧匹配问题**：`matchQuestion` 拆为 `match.success` 与 `match.failure` 两个独立 choice 问题，criteria 均含全部候选与 `no_match`，与现有 basicQuestions 同批发送；`successQuestion`（原意图 P）不变。备选"单问题返回两侧"被否：Jev 同批问题不能读取彼此答案，两侧必须独立。
3. **投骰时机不变**：沿用现状在判断阶段（`runJudgment`）取得 P 后立即 `rollCheck`，P/R 先固定、后补全，满足 `fate.roll`/`story.generation` 的"补全沿用原检定"契约；补全 prompt 继续携带 `determinedOutcome` 与 `fixedCheck`。
4. **缺侧补全**：只补被骰子结果采用的缺失侧；被采用侧匹配到已有事件时不调 LLM。生成路由（`needsCurrentEventGeneration`/`needsDerivedEvents`/`needsWorldGeneration`）语义不变，自主轮当前事件补全走既有通道；玩家侧补全复用 `GenerationDraft.currentEvent` 并在 prompt 标注侧别（成功/失败）。
5. **叙事拼接规则**（程序，`runNarration`）：玩家轮成功「{主角名}尝试了{用户描述}，成功了。{成功事件文本}」、失败「{主角名}尝试了{用户描述}，但是失败了。{失败事件文本}」、失败且无失败事件时只保留前半句；自主轮为事件原文（含 LLM 生成事件文本）；零事件「这是平淡的 {timespanYears} 年，什么都没发生。」。`GenerationDraft` 删除 `narrative` 字段，`generationPrompt` 的 JSON 契约与 `GENERATION_SYSTEM` 同步移除叙事；`parseGenerationResult` 忽略 LLM 残留的 narrative 字段（未知字段容忍）。
6. **record 形状**：`PlayerEventRecord` 改为 `CheckRecord`：`{ intent, successEvent: { source: 'existing'|'llm'|'none', text: string|null, eventId? }, failureEvent: 同构, p, r, result: 'success'|'failure' }`；两侧匹配结果均记录（未被采用且 no_match 的侧记 `source: 'none'`）。`RoundRecord` 删 `requestedEventCount`/`actualEventCount`；`PendingRound` 删 `countDistribution`/`requestedEventCount`；`recordTitle` 删除「N 件事」前缀，仅保留叙事摘要。
7. **旧存档兼容（从简，不迁移）**：`formatVersion` 保持 1；`validateNode` 删除 count 字段校验后，旧存档 record 的遗留字段作为未知字段被容忍（该校验本就只检查部分字段）；旧节点无 `check` 字段时历史呈现按存在性降级为叙事摘要。推进总是从最新节点 `snapshot` 起步，不读取旧 record 数值，无功能耦合。
8. **规则数据**：`data/sample-rules.json` 删除 `eventCountOptions`；`RuleConfig` 删字段、`validateRuleConfig` 删校验、`EventCountOption` 类型删除。校验器对未知字段不报错，旧 rules 文件残留该字段可被忽略加载。
9. **裁决 (a) 落地**：`runSelection` 仅在无玩家输入时执行单件选取；玩家轮跳过自主选取（名额计算删除）。`excludeConflictingWithKeys`/`resolveConflicts`/`excludeEventId` 保留导出（事件数据边界与交换能力），轮次管线不再调用。
10. **UI**：web 层无 `eventCountOptions` 引用（已核实），历史与叙事呈现消费服务端 record，无需接口变更。

## Risks / Trade-offs

- [合格候选并列或全零导致无可选] → 补问一次后仍为零则零事件平淡记录；并列按 eventId 稳定序，测试锁定。
- [两侧均 `no_match`] → 只补被采用侧，另一侧记录 `source: 'none'`；不伪造未采用侧内容。
- [旧存档旧 record 无 check] → 呈现降级为叙事摘要；不影响推进与检定（检定只发生在新轮次）。
- [叙事信息量下降] → 固定句式是设计 §6.4 的产品决策；事件细节由对应事件文本与 LLM 即时事件承载。
- [删除 count 字段对测试的波及] → `tests/selection.test.ts`、`round.test.ts`、`llm-routing.test.ts`、`commit-race.test.ts`、`world-session.test.ts`、`prompts.test.ts`、`state.test.ts` 随两个任务分别更新。

## Migration Plan

单服务本地部署，无独立数据迁移：新代码写新 record 形状，旧存档按决策 7 容忍读取。回滚 = 代码回退；新写节点在旧代码下会因 count 字段缺失被 `validateNode` 拒绝，因此回滚前如需保留新存档须接受手工修复或放弃该段进度（本地单机场景可接受，记录于风险）。

## Open Questions

无。玩家轮是否含自主事件已由 supervisor 裁决为 (a)。
