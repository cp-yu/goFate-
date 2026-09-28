---
entity: element-declaration
identity: jev.event-judgment
kind: c4.code
parent: jev.judgment
title: 事件前提与权重判断
definition: 事件前提与权重判断是 Jev 组件内为当前模拟子步构造候选事件判断问题的代码细节，独立表达年龄、身份、历史、人物、世界和时间语境到类型化答案的映射。它不执行随机抽样、不调用 LLM、不写入存档。
---

## Specification

### Section: Scope and Non-goals

事件前提与权重判断 SHALL 只承担 Jev 组件内为当前模拟子步构造候选事件判断问题的职责，独立表达年龄、身份、历史、人物、世界和时间语境到类型化答案的映射。本代码细节 SHALL 不执行随机抽样、不调用 LLM、不写入存档。

### Section: Business Logic

**候选事件问题覆盖完整上下文**

事件前提与权重判断 SHALL 为每个粗召回候选构造独立的“是否具备发生前提” `Noul`，并在同一已知上下文中构造“接下来会发生什么事件”的 Choice；问题输入 SHALL 包含实际年龄、模拟时间、主角状态、人物关系、历史、当前世界和候选原文。程序 SHALL 保存问题与候选 ID 的一一对应，不以 Choice 结果替代前提答案；前提答案未通过的候选不得进入选取，Choice 的相对概率不得使任何候选绕过该前提过滤。

### Section: Edge Cases and Exception Handling

**边界语境下的前提判断**

候选语境处于边界（如儿童观察期的实际年龄与当前状态）时，前提问题仍按真实语境独立作答，程序据独立答案排除不具备前提的候选；该排除不因 Choice 概率而改变。

**异常类别归属**

供应商瞬态失败、响应非法与概率分布失真等异常由父组件 jev.judgment 统一承担，本代码细节不重复定义该类异常处理，无其他额外适用的异常类别。

### Section: Key Acceptance Cases

本节以下列验收案例固化本元素 Contract 的关键承诺：

#### Acceptance Case: 儿童上下文排除成年事件

- **WHEN** 事件池包含成年工作事件而主角处于儿童观察期
- **THEN** 前提问题收到儿童年龄和当前状态，程序可据独立答案排除该事件，Choice 不得直接绕过过滤

#### Acceptance Case: 事件权重不等于成功 P

- **WHEN** 同一子步同时询问自主事件 Choice 和玩家意图成功 P
- **THEN** 两者保持不同问题与数据字段，抽样只使用事件权重，行动检定只使用 P
