---
entity: element-declaration
identity: event.catalog.candidate-selection
kind: c4.code
parent: event.catalog
title: 候选前提过滤与最可能项选取
definition: 候选前提过滤与最可能项选取是事件组件内把 Jev 的独立前提判断和相对 Choice 概率转换为本轮已有事件的代码细节，独立表达阈值、补问和最可能项选取的不变量。它不定义 Jev 问题含义、不生成叙事、不决定玩家意图成功或持久化节点。
---

## Specification

### Section: Scope and Non-goals

候选前提过滤与最可能项选取 SHALL 只承担事件组件内把 Jev 的独立前提判断和相对 Choice 概率转换为本轮已有事件的职责，独立表达阈值、补问和最可能项选取的不变量。本代码细节 SHALL 不定义 Jev 问题含义、不生成叙事、不决定玩家意图成功，也不负责持久化节点。

### Section: Business Logic

**先过滤前提再取最可能项**

候选前提过滤与最可能项选取 SHALL 对每个候选消费独立发生前提 `Noul`，使用全局 `eventEligibilityThreshold` 排除低于阈值的候选，再对剩余候选的 Choice 概率取最可能项；多个候选权重并列时按事件标识稳定序取一，不使用随机抽样。

### Section: Edge Cases and Exception Handling

**合格候选权重总和为零**

合格候选权重总和为零时 SHALL 对合格候选重新询问 Choice 后再取最可能项；补问只面向合格候选并使用补问分布，不把不合格候选恢复进池。

**无合格候选**

无合格候选时 SHALL 返回零个已有事件，不用低概率或不可能事件补足。

**异常类别归属**

本代码细节的异常面集中于上述权重边界；文件导入、供应商传输等其他异常类别不适用于本细节，不新增其他异常处理义务。

### Section: Key Acceptance Cases

本节以下列验收案例固化本元素 Contract 的关键承诺：

#### Acceptance Case: 不可能事件不能进入选取

- **WHEN** 候选的发生前提 `noul` 低于阈值而 Choice 给出较高相对概率
- **THEN** 候选被排除，后续选取和完成记录都不能包含该事件

#### Acceptance Case: 合格候选补问

- **WHEN** 至少一个候选通过前提阈值但原 Choice 对合格候选的概率总和为零
- **THEN** 仅对合格候选补问 Choice 并使用补问分布，不把不合格候选恢复进池
