# Proposal: align-round-event-mechanics

## Why

当前实现与 `docs/设计.md` §6.1–§6.4 偏离：自主生活按"事件数量概率分布 + 无放回抽样"发生多件事，而设计要求每轮自主生活只发生 Jev 判断的最可能一件；玩家介入只有单个匹配事件与 LLM 自由叙事，而设计要求为原始意图分别选出成功/失败对应事件各一个、按骰子结果采用对应事件，并以程序固定句式呈现结果。语义模型（`project.root`、`event.catalog`）在早前细化时把多件机制写成了契约，需要随本次对齐一并修正。

## What Changes

- **自主事件单件化**：无输入轮在发生前提过滤后的合格候选中，按事件 Choice 权重取最可能一件（不抽数量、不随机抽样、并列时按稳定序取一）。删除事件数量分布（`countQuestion`/`sampleCount`/`eventCountOptions`）与多件抽样（`sampleAutonomous`）。保留每候选独立前提过滤、合格候选权重总和为零时补问一次、零事件平淡模板、Jev 生成路由。
- **玩家介入恢复设计原样**：Jev 分别选出「成功对应事件」与「失败对应事件」各一个（两个独立 choice 问题，均可 `no_match`）；程序按 P 投骰（R≤P 成功，等边界含）并采用对应侧事件；被采用侧缺失时由 LLM 生成即时事件补全，沿用原 P 不二次裁定；失败侧可空（什么都不发生）。
- **叙事程序拼接**：玩家轮使用固定句式（成功「{主角名}尝试了{用户描述}，成功了。{成功事件}」；失败「{主角名}尝试了{用户描述}，但是失败了。{失败事件}」；失败且无失败事件时省略事件句）；自主轮使用事件原文或平淡模板。LLM 结构化输出不再包含叙事字段。
- **轮次记录对齐设计 §13.2**：**BREAKING**——`RoundRecord`/`PendingRound` 删除 `requestedEventCount`/`actualEventCount`/`countDistribution` 多件语义；玩家检定记录改为 `check`（intent、成功/失败对应事件的 source 与文本、p、r、result）。规则配置 **BREAKING**——删除 `eventCountOptions` 字段及其数据。旧存档从简兼容、不做迁移（见 design.md）。
- **已裁决边界（supervisor 裁决 (a)）**：玩家介入轮不含自主事件；`event.catalog` 契约中的名额语义与 project.root 的「玩家事件优先排除冲突自主事件」scenario 随多件模型一并移除；冲突排除作为事件组件代码能力保留不删。

## Source Impact

### Behavior Source

#### New Specs

None

#### Modified Specs

- `project.root`: 自主轮只发生最可能一件（不再是按分布抽取的多件）；玩家轮事件仅为按骰子结果采用的对应事件（无名额、无同轮自主事件）；Jev 为原始意图分别选出成功/失败对应事件；叙事由程序固定句式与事件原文拼接，LLM 不再产出自由叙事。
- `event.catalog`: 本轮事件选择从"数量分布 + 名额 + 无放回抽样"改为"自主轮取最可能一件、玩家轮采用对应事件"；即时补全按成功/失败缺侧承接；原文记录与平淡模板边界保留。
- `event.catalog.candidate-selection`: 前提过滤后对合格候选取 Choice 最可能项，替代无放回抽样；补问不变量保留。
- `jev.judgment`: 问题清单删除"数量"；"匹配"拆分为成功对应事件与失败对应事件两个独立问题；概率分离与容差规则不变。
- `story.generation`: 结构化生成不再返回统一叙事；即时补全按被采用的缺失侧承接原目标并沿用 P/R。
- `story.generation.router`: 单次生成的返回值不再承载叙事。
- `life.state`: 经历文本明确由程序拼接（玩家轮固定句式、自主轮事件原文或平淡模板），不依赖 LLM 叙事。

### Architecture Source

#### Added Elements

None

#### Modified Elements

- `event.catalog`: Definition 范围从"数量名额、冲突、概率权重抽样"改为单件最可能选择与冲突数据边界。
- `event.catalog.candidate-selection`: Definition 从"阈值、重归一化、补问和无放回抽样"改为"阈值、补问与最可能项选取"。
- `story.generation.router`: Definition 从"当前事件、统一叙事、人物、效果和衍生事件生成"移除统一叙事。

#### Removed Elements

None

#### Architecture Relations

None

## Impact

- 代码：`src/ai/questions.ts`（删 countQuestion、match 拆两侧）、`src/game/events.ts`（删 sampleCount/sampleAutonomous、新增最可能项选取）、`src/game/round.ts`（判断/补全/选择/演绎阶段重写）、`src/game/state.ts`（recordTitle 去"N 件事"）、`src/shared/types.ts`、`src/shared/schema.ts`、`src/ai/prompts.ts`（生成 schema 删 narrative）。
- 数据：`data/sample-rules.json` 删除 `eventCountOptions`。
- 存档：完成节点 record 形状变化；`formatVersion` 保持 1，旧存档遗留字段容忍、不迁移。
- 测试：`tests/selection.test.ts`、`tests/round.test.ts`、`tests/llm-routing.test.ts`、`tests/prompts.test.ts`、`tests/commit-race.test.ts`、`tests/world-session.test.ts`、`tests/state.test.ts` 行为更新。
