---
entity: element-declaration
identity: jev.judgment
kind: c4.component
parent: game.service
title: Jev 类型化判断
definition: Jev 类型化判断是游戏与非生成式语义判断模型之间的边界组件，独立表达已知上下文上的候选选择、概率和分级影响。包含问题语义、类型化答案、概率分布、原意图 P 与能力贡献；不包含自由文本创作、游戏随机源、状态写入或轮次控制。外部模型提供商是该边界的依赖，不是游戏内部的控制主体；LLM 生成是另一种内容能力而非本组件的降级模式。
---

## ADDED Requirements

### Requirement: LLM 介入路由判断

Jev SHALL 在同一已知子步上下文中分别提供 `needsCurrentEventGeneration`、`needsDerivedEvents` 和 `needsWorldGeneration` 三个独立的 `Noul` 判断。它们分别表示是否需要创建本轮事件、未来衍生事件或完整世界版本；LLM 不得自行决定是否介入。程序 SHALL 只执行 Jev 判定为需要的生成任务，且生成任务的时机必须符合当前子步提交和后台世界版本边界。

#### Scenario: 仅按 Jev 路由调用 LLM

- **WHEN** 三个路由判断均为否
- **THEN** 当前子步不调用 LLM；已有事件或平淡模板直接形成可提交记录

#### Scenario: 当前事件生成是必选事件

- **WHEN** `needsCurrentEventGeneration` 为真
- **THEN** 程序要求 LLM 返回本轮事件，并将其作为本子步必选事件，而不是仅保存为未来候选

#### Scenario: 世界路由与事件路由独立

- **WHEN** `needsWorldGeneration` 为真而当前事件生成为假
- **THEN** 本轮已有事件按常规路径处理，提交后单独启动后台世界生成，不为此额外生成当前事件

## MODIFIED Requirements

### Requirement: 类型化答案与各类概率分离

Jev 类型化判断 SHALL 接收包含实际年龄、模拟时间颗粒度、时间范围、性格、历史、主角状态、人物支持、原意图限制、世界和候选事件的共享上下文，提供数量、每事件发生前提、事件 Choice 分布、匹配、原意图 P、能力贡献、世界适用性及 LLM 路由判断。返回值必须保留问题对应关系和类型；事件发生前提的 `Noul`、事件 Choice 权重、行动 P、分级贡献与 confidence 不得互换，不要求自由文本。没有匹配事件仍可评估原意图和是否需要当前事件生成。

#### Scenario: 区分前提、事件权重和行动成功率

- **WHEN** 供应商返回事件前提 Noul、Choice 概率、原意图 P、confidence 和贡献 Score
- **THEN** 程序分别消费这些值；不以 Choice 最高项替代前提，不以 confidence 或 Score 代替 P，也不以 P 代替事件发生权重

#### Scenario: 年龄和人物进入判断上下文

- **WHEN** 相同候选分别用于儿童和成年角色，且人物关系不同
- **THEN** Jev 输入包含对应年龄、人物和关系，返回可以随处境变化的前提与权重判断

### Requirement: 判断依赖和候选覆盖

Jev 类型化判断 SHALL 只把同一已知上下文上的独立问题合批；每事件前提 Noul 与事件 Choice 可以同批询问，但 Choice 不得假定能够读取 Noul 答案，程序必须先过滤再消费 Choice。三个 LLM 路由问题也只能表达当前已知上下文，不读取同批答案。需要尚未返回的状态或 LLM 新内容时必须等待该输入并进行后续请求。供应商容量不足时保持所有有效候选的可判断机会与概率解释，不能静默丢条目；不可处理或响应非法时明确失败而非伪造答案。

#### Scenario: 同批判断由程序按依赖消费

- **WHEN** 同一次 Jev 请求同时返回候选前提和 Choice 分布
- **THEN** 程序先应用前提阈值，再重新归一化 Choice；不会把 Choice 当作已经读取前提答案的条件结果

#### Scenario: 候选超限仍保持覆盖

- **WHEN** 基础事件池超过一次 Choice 或供应商请求容量
- **THEN** 使用分组或层级判断覆盖全部有效候选，并明确组合概率；不得随机删除候选来适应容量
