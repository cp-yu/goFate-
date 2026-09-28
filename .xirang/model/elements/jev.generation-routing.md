---
entity: element-declaration
identity: jev.generation-routing
kind: c4.code
parent: jev.judgment
title: LLM 生成路由判断
definition: LLM 生成路由判断是 Jev 组件内决定是否请求生成当前事件、衍生事件或世界版本的代码细节，独立表达三个语义路由和它们的执行时机。它不生成自然语言、不执行 LLM 请求、不写入状态，也不由 LLM 反向决定是否介入。
---

## Specification

### Section: Scope and Non-goals

LLM 生成路由判断 SHALL 只承担 Jev 组件内是否请求生成当前事件、衍生事件或世界版本的路由决策，独立表达三个语义路由和它们的执行时机。本代码细节 SHALL 不生成自然语言、不执行 LLM 请求、不写入状态，也不由 LLM 反向决定是否介入。

### Section: Business Logic

**三类生成路由独立可消费**

LLM 生成路由判断 SHALL 返回 `needsCurrentEventGeneration`、`needsDerivedEvents` 和 `needsWorldGeneration` 三个独立的 `Noul` 结果；程序 SHALL 能分别消费每个结果，并保证当前事件生成发生在子步提交前、衍生事件生成随本步结构化内容处理、世界生成发生在子步提交后后台处理。

### Section: Edge Cases and Exception Handling

**全否路由**

三个路由结果均为假是合法判断结果而非异常，程序按已有事件原文或平淡记录路径处理，不触发任何生成任务。

**异常类别归属**

本代码细节不执行 LLM 请求，供应商瞬态失败与响应非法等异常由父组件 jev.judgment 统一承担，此处无其他额外适用的异常类别。

### Section: Key Acceptance Cases

本节以下列验收案例固化本元素 Contract 的关键承诺：

#### Acceptance Case: 路由结果控制调用

- **WHEN** 只有 `needsDerivedEvents` 为真
- **THEN** 程序只请求当前子步结构化生成以返回衍生事件，不创建新的当前必选事件，也不启动世界任务

#### Acceptance Case: 三个路由均为假

- **WHEN** 三个路由结果均为假
- **THEN** 程序不调用 LLM，返回已有事件原文或平淡记录路径
