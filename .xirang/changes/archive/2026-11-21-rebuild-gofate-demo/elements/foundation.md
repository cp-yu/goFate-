---
operation: ADDED
entity: element-declaration
identity: foundation
kind: layer
parent: project.root
title: "基础层"
definition: "基础层为玩法层提供与供应商和存储方式无关的能力：判断接口、撰写接口、调用失败处理和人生存档。它的存在让更换 AI 模型、供应商或存储方式时玩法层无需改动，测试也可以在此接入假实现。它不依赖玩法层或界面层，也不包含任何游戏规则。"
---

## ADDED Sections

### Section: Scope and Non-goals
基础层 SHALL 为玩法层提供与供应商和存储方式无关的能力：判断接口、撰写接口、调用失败处理和人生存档。基础层不包含任何游戏规则。

### Section: Business Logic
- 基础层 MUST NOT 依赖玩法层或界面层。
- 更换判断或撰写的供应商、模型或存储实现时，SHALL 只改动基础层，玩法层不需要改动。
- 判断接口和撰写接口的每一次外部调用 SHALL 受调用失败处理统一约束。
- 外部服务的地址、模型和密钥 SHALL 通过服务端配置提供。

### Section: Edge Cases and Exception Handling
所需配置缺失时，相关接口的调用 SHALL 明确报错并指出缺少哪一项，不返回伪造的结果。

### Section: Key Acceptance Cases
以下案例 SHALL 验证接口可以替换。

#### Acceptance Case: 接入假实现
- **WHEN** 测试在判断接口和撰写接口上接入假实现
- **THEN** 玩法层不经修改即可运行一整局，不发出任何真实的外部网络请求
