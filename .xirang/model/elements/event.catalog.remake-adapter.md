---
entity: element-declaration
identity: event.catalog.remake-adapter
kind: c4.code
parent: event.catalog
title: remake 基础内容适配
definition: remake 基础内容适配是将外部开源人生模拟内容转换为 goFate! 候选语义的代码细节，独立表达来源映射、年龄池归类和 goFate! 数据校验边界。它包含事件与天赋的受控转换、原始标识追踪和转换证据；不包含运行时 Jev 判断、固定条件树执行、LLM 自主决策或存档提交。
---

## Specification

### Section: Scope and Non-goals

remake 基础内容适配 SHALL 只承担将外部开源人生模拟内容转换为 goFate! 候选语义的受控转换，独立表达来源映射、年龄池归类和 goFate! 数据校验边界，并保留原始标识追踪与转换证据。本代码细节 SHALL 不包含运行时 Jev 判断、固定条件树执行、LLM 自主决策或存档提交。

### Section: Business Logic

**全量内容转换与来源追踪**

remake 基础内容适配 SHALL 转换 `event.xlsx` 的全部有效事件，并按 `age.xlsx` 归并为 `child-observation` 与 `intervention` 粗召回池；每条结果 SHALL 保留原始事件 ID、来源和转换映射。remake 的固定 effect、`include`、`exclude`、branch 和独立天赋规则不得直接成为 goFate! 的运行时硬规则；天赋语义只能映射到 goFate! Buff 与既有能力维度。

### Section: Edge Cases and Exception Handling

**重复标识或未归类内容**

转换结果出现重复事件标识或未归类内容时，转换验证失败，相关内容不得以含糊归属进入 goFate! 候选。

除转换校验失败外，本代码细节不执行运行时判断、LLM 请求或存档提交，无其他额外适用的异常类别；源 effect 或条件树只作为来源证据保留，不在运行时自动执行。

### Section: Key Acceptance Cases

本节以下列验收案例固化本元素 Contract 的关键承诺：

#### Acceptance Case: 转换覆盖和 ID 可追溯

- **WHEN** 转换脚本完成 remake 数据导入
- **THEN** 所有有效源事件都有唯一 goFate! 标识、来源引用和年龄池归属，重复标识或未归类内容使验证失败

#### Acceptance Case: 转换不携带固定效果树

- **WHEN** 源事件带有 remake effect 或条件字段
- **THEN** 转换结果只保留 goFate! 事件语义和来源证据，不在运行时自动执行源 effect 或条件树
