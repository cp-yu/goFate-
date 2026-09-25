---
entity: element-declaration
identity: event.catalog.candidate-selection
kind: c4.code
parent: event.catalog
title: 候选前提过滤与最可能项选取
operation: MODIFIED
definition: 候选前提过滤与最可能项选取是事件组件内把 Jev 的独立前提判断和相对 Choice 概率转换为本轮已有事件的代码细节，独立表达阈值、补问和最可能项选取的不变量。它不定义 Jev 问题含义、不生成叙事、不决定玩家意图成功或持久化节点。
---

## REMOVED Requirements

### Requirement: 先过滤前提再按权重抽样

## ADDED Requirements

### Requirement: 先过滤前提再取最可能项

候选前提过滤与最可能项选取 SHALL 对每个候选消费独立发生前提 `Noul`，使用全局 `eventEligibilityThreshold` 排除低于阈值的候选，再对剩余候选的 Choice 概率取最可能项；多个候选权重并列时按事件标识稳定序取一，不使用随机抽样。合格候选权重总和为零时 SHALL 对合格候选重新询问 Choice 后再取最可能项；无合格候选时 SHALL 返回零个已有事件，不用低概率或不可能事件补足。

#### Scenario: 不可能事件不能进入选取

- **WHEN** 候选的发生前提 `noul` 低于阈值而 Choice 给出较高相对概率
- **THEN** 候选被排除，后续选取和完成记录都不能包含该事件

#### Scenario: 合格候选补问

- **WHEN** 至少一个候选通过前提阈值但原 Choice 对合格候选的概率总和为零
- **THEN** 仅对合格候选补问 Choice 并使用补问分布，不把不合格候选恢复进池
