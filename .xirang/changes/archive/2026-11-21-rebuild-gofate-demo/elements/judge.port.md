---
operation: ADDED
entity: element-declaration
identity: judge.port
kind: capability
parent: foundation
title: "判断接口"
definition: "判断接口是玩法层提出类型化判断问题的抽象接口：支持选择题（Choice）、是非题（Noul）、打分题（Score），返回带概率的答案；同一次请求中的多个问题并行作答。当前由 Jev 实现，更换实现不影响玩法层。它不决定问什么问题，问题内容由使用方负责。"
---

## ADDED Sections

### Section: Scope and Non-goals
判断接口 SHALL 让玩法层提出类型化的判断问题并得到带概率的回答。问什么问题由使用方决定。

### Section: Business Logic
- 一次请求包含一份状态和若干命名问题。问题类型有：选择题（返回每个选项的概率和选中项）、是非题（返回“是”的概率）、打分题（返回各有序档位的概率）。
- 同一次请求里的问题并行作答，彼此看不到对方的回答。
- 当前实现为 Jev，模型和密钥通过服务端配置提供；每次调用 SHALL 遵守调用失败处理的规则。

### Section: Edge Cases and Exception Handling
请求超出模型上下文长度时，作为不可重试的失败报告，MUST NOT 静默截断状态。

### Section: Key Acceptance Cases
以下案例 SHALL 验证一次请求返回全部回答。

#### Acceptance Case: 一次请求多道题
- **WHEN** 推一把裁定在一次请求中提出 8 道题
- **THEN** 接口一次返回全部 8 个带概率的回答，只发出一次外部请求
