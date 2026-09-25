---
entity: element-declaration
identity: story.generation.router
kind: c4.code
parent: story.generation
title: 受 Jev 控制的结构化生成路由
operation: MODIFIED
definition: 受 Jev 控制的结构化生成路由是叙事生成组件内执行当前事件、人物、效果和衍生事件生成的代码细节，独立表达提示词上下文、单次调用和失败重试边界。它不决定是否介入、不执行世界版本生命周期、不自行提交存档。
---

## MODIFIED Requirements

### Requirement: 单次结构化生成携带完整语境

受 Jev 控制的结构化生成路由 SHALL 仅在 Jev 路由要求当前事件或衍生事件，或玩家被采用侧缺少对应事件时调用一次 LLM，并向其提供实际年龄、时间范围、主角状态、人物关系、历史、当前世界、已选事件、玩家限制和固定的 P/R 与结果。返回值 SHALL 承载被要求的当前事件、允许状态效果、新人物和衍生事件；未要求的内容不得伪造为已发生事实。

#### Scenario: 当前事件生成必选且衍生事件留后续

- **WHEN** Jev 要求当前事件和衍生事件生成
- **THEN** 当前事件进入本子步必选事件，衍生事件进入后续候选，不在本子步追加发生

#### Scenario: 生成失败沿用固定结果

- **WHEN** 结构化生成在 P/R 已确定后失败
- **THEN** 保存 pending 并重试同一生成输入，不重新投骰、不重新抽取已确定事件
