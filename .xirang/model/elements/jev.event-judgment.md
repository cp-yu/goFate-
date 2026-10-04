---
entity: element-declaration
identity: jev.event-judgment
kind: c4.code
parent: jev.judgment
title: 两阶段事件判断问题
definition: 两阶段事件判断问题是 Jev 组件内把首轮画像和程序召回结果转为第二轮有限 Choice 的代码细节，表达自主与玩家双侧候选以及世界摘要选择；不调用 LLM、不投骰或写入存档。
---

## Specification

### Section: Scope and Non-goals

事件前提与权重判断 SHALL 只承担 Jev 组件内为当前模拟子步构造候选事件判断问题的职责，独立表达年龄、身份、历史、人物、世界和时间语境到类型化答案的映射。本代码细节 SHALL 不执行随机抽样、不调用 LLM、不写入存档。

### Section: Business Logic

两阶段事件判断问题 SHALL 构造两阶段的事件问题，而非为全量候选逐项询问发生前提、权重和能力贡献。首轮构造当前处境画像；有玩家输入时构造成功、失败结果画像和原意图 P。程序在首轮返回后执行画像检索。

第二轮 SHALL 为无输入轮构造包含至多 K 个候选与 `no_event` 的 Choice；为玩家轮构造成功、失败各自包含至多 K 个候选与 `no_match` 的 Choice。每个候选显示事件原文、适用条件、相关人物、缘起和是否为 `labelFallback`。第二轮问题使用完整当前世界和完整状态，不要求或消费逐候选能力贡献答案。

世界采用问题若存在 ready 世界，只能以当前世界摘要和 ready 世界摘要比较，并记录供下一轮使用的选择；它不得与本轮事件候选共享将来世界语境。

### Section: Edge Cases and Exception Handling

候选不足 K 时 Choice SHALL 仅包含实际候选和相应保底选项。无输入轮收到 `no_event` 时不得回退为旧的全量权重补问；玩家侧收到 `no_match` 时不得改变 P 或提前生成未骰中侧内容。

**边界语境下的第二轮判断**

候选语境处于边界（如儿童观察期的实际年龄与当前状态）时，第二轮 Choice SHALL 仍按真实完整语境作答；召回距离或标签覆盖不得使不具备条件的候选直接被采用。

**异常类别归属**

供应商瞬态失败、响应非法与概率分布失真等异常由父组件 jev.judgment 统一承担，本代码细节不重复定义该类异常处理，无其他额外适用的异常类别。

### Section: Key Acceptance Cases

本节验收案例 SHALL 以可观察结果固化本元素 Contract 的关键承诺：

#### Acceptance Case: 自主轮 Choice 有明确无事件选项

- **WHEN** 程序为自主轮召回 18 个候选且 K 为 32
- **THEN** 第二轮 Choice 含这 18 个候选和 `no_event`，不补齐虚构事件，也不发起贡献问题

#### Acceptance Case: 玩家两侧各有独立 no_match

- **WHEN** 成功和失败候选集合不同
- **THEN** 第二轮分别构造两道 Choice，各自只显示对应侧候选并提供 `no_match`

#### Acceptance Case: 儿童语境下第二轮不选成年事件

- **WHEN** 召回候选包含成年工作事件而主角处于儿童观察期
- **THEN** 第二轮问题收到儿童年龄和完整当前状态，可选择其他候选或 `no_event`，召回结果不得直接绕过该判断

#### Acceptance Case: 事件选择不等于成功 P

- **WHEN** 同一子步既构造玩家意图 P 又构造第二轮事件 Choice
- **THEN** 两者保持不同问题与数据字段，事件采用只使用第二轮 Choice，行动检定只使用首轮 P
