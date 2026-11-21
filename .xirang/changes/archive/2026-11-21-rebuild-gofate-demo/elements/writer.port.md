---
operation: ADDED
entity: element-declaration
identity: writer.port
kind: capability
parent: foundation
title: "撰写接口"
definition: "撰写接口是玩法层请求生成文字的抽象接口：给定事实与写作要求，以流式方式逐段返回文字。当前由 OpenAI Chat Completions 兼容的 LLM 实现，更换实现不影响玩法层。它不决定写什么内容，也不给出任何数值。"
---

## ADDED Sections

### Section: Scope and Non-goals
撰写接口 SHALL 让玩法层按给定事实和要求得到边生成边返回的文字。写什么由使用方决定；撰写接口不给出任何数值判定。

### Section: Business Logic
- 输入为写作要求和事实，输出为逐段到达的文字流，结束时给出完成标志。
- 当前实现为 OpenAI Chat Completions 兼容接口，地址、模型和密钥通过服务端配置提供；每次调用 SHALL 遵守调用失败处理的规则。

### Section: Edge Cases and Exception Handling
文字流中途断开时，SHALL 视为这次尝试失败，已收到的部分作废，按调用失败处理的规则重试或最终失败。

### Section: Key Acceptance Cases
以下案例 SHALL 验证流式返回。

#### Acceptance Case: 边生成边返回
- **WHEN** 叙事撰写请求写一段事件
- **THEN** 第一段文字到达后立即交给使用方，不等整段写完
