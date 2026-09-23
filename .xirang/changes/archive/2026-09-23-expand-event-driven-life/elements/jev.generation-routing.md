---
operation: ADDED
entity: element-declaration
identity: jev.generation-routing
kind: c4.code
parent: jev.judgment
title: LLM 生成路由判断
definition: LLM 生成路由判断是 Jev 组件内决定是否请求生成当前事件、衍生事件或世界版本的代码细节，独立表达三个语义路由和它们的执行时机。它不生成自然语言、不执行 LLM 请求、不写入状态，也不由 LLM 反向决定是否介入。
---

## ADDED Requirements

### Requirement: 三类生成路由独立可消费

LLM 生成路由判断 SHALL 返回 `needsCurrentEventGeneration`、`needsDerivedEvents` 和 `needsWorldGeneration` 三个独立的 `Noul` 结果；程序 SHALL 能分别消费每个结果，并保证当前事件生成发生在子步提交前、衍生事件生成随本步结构化内容处理、世界生成发生在子步提交后后台处理。

#### Scenario: 路由结果控制调用

- **WHEN** 只有 `needsDerivedEvents` 为真
- **THEN** 程序只请求当前子步结构化生成以返回衍生事件，不创建新的当前必选事件，也不启动世界任务

#### Scenario: 三个路由均为假

- **WHEN** 三个路由结果均为假
- **THEN** 程序不调用 LLM，返回已有事件原文或平淡记录路径
