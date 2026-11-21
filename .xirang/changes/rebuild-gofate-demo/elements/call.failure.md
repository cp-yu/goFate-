---
operation: ADDED
entity: element-declaration
identity: call.failure
kind: capability
parent: foundation
title: "调用失败处理"
definition: "调用失败处理是所有外部服务调用共用的失败规则：自动重试 2 次；Jev 请求超时 5 秒、LLM 首字超时 10 秒；最终失败时不降级为其他规则，向使用方报告“需玩家重试”。它独立成元素，因为“怎样算失败、重试几次”是全局统一策略。失败之后游戏怎么回应（整轮回滚、暂停、总结重试）由各使用方负责，不属于本元素。"
---

## ADDED Sections

### Section: Scope and Non-goals
调用失败处理 SHALL 规定所有外部调用共用的失败规则：怎样算失败、重试几次、最终失败时报告什么。失败之后游戏怎么回应，由各使用方负责。

### Section: Business Logic
- 每次外部调用最多自动重试 2 次，共 3 次尝试。
- 判断接口每次尝试的超时为 5 秒；撰写接口每次尝试 SHALL 在 10 秒内收到第一段文字，否则视为超时。
- 超时、网络错误、限流或服务过载、服务端错误可以重试；密钥或配置错误、请求格式错误不重试，直接最终失败。
- 最终失败时，SHALL 向使用方报告“需玩家重试”及原因，MUST NOT 返回降级或伪造的结果。

### Section: Edge Cases and Exception Handling
密钥缺失或无效时，SHALL 在第一次尝试后就最终失败，原因中指出配置问题。

### Section: Key Acceptance Cases
以下案例 SHALL 验证重试次数和不重试的情形。

#### Acceptance Case: 第 3 次尝试成功
- **WHEN** 一次判断调用前两次超时，第三次成功
- **THEN** 使用方得到第三次的回答，不感知到失败

#### Acceptance Case: 3 次都失败
- **WHEN** 一次判断调用 3 次尝试都超时
- **THEN** 使用方收到“需玩家重试”，没有任何回答

#### Acceptance Case: 密钥错误不重试
- **WHEN** 撰写调用返回密钥无效
- **THEN** 只尝试 1 次，立即报告最终失败，原因指出密钥配置有误
