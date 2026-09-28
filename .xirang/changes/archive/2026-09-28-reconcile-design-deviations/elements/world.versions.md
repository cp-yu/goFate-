---
entity: element-declaration
identity: world.versions
kind: c4.component
parent: game.service
title: 世界版本与异步变化
definition: 世界版本与异步变化是外部社会环境的版本和待兑现变化组件，独立表达世界内容准备与人生实际进入该世界的区别。包含完整世界文本、来源、准备任务、ready 候选和采用判断；不包含人物当前资产与关系、整轮游戏时间控制或存档文件事务。它区别于 LLM 生成的是版本生命周期和因果归属，而不是文本创作。
---

## ADDED Requirements

### Requirement: 开局世界与导入文本

本局 SHALL 以玩家在创建时导入的完整世界文本作为第一个生效版本；未导入时使用默认世界文本。导入文本 SHALL 完整保存，不做合并或改写；导入本身不触发世界生成任务，也不视为版本切换判断。

#### Scenario: 导入文本成为首个生效版本

- **WHEN** 玩家创建时附带世界文本
- **THEN** 本局起始节点使用该文本对应的生效版本，而非默认世界

#### Scenario: 未导入时使用默认世界

- **WHEN** 玩家创建时未附带世界文本
- **THEN** 本局以默认世界文本作为第一个生效版本

