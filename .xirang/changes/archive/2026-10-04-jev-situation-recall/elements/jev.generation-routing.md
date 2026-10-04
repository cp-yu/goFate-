---
entity: element-declaration
operation: MODIFIED
identity: jev.generation-routing
kind: c4.code
parent: jev.judgment
title: 衍生与世界生成路由判断
definition: 衍生与世界生成路由判断是 Jev 组件内决定是否请求生成衍生事件或世界版本的代码细节，并承接玩家采用侧 `no_match` 的即时补全触发。它不生成自然语言、不执行 LLM 请求、不写入状态，也不由 LLM 反向决定是否介入。
---

## MODIFIED Sections

### Section: Scope and Non-goals

衍生与世界生成路由判断 SHALL 只承担 Jev 组件内是否请求生成衍生事件或世界版本的路由决策，并承接玩家采用侧 `no_match` 的即时补全触发。本代码细节 SHALL 不生成自然语言、不执行 LLM 请求、不写入状态，也不由 LLM 反向决定是否介入。

### Section: Business Logic

**两类生成路由独立可消费**

衍生与世界生成路由判断 SHALL 返回 `needsDerivedEvents` 和 `needsWorldGeneration` 两个独立的 `Noul` 结果；程序 SHALL 能分别消费每个结果，并保证衍生事件生成随本步结构化内容处理、世界生成发生在子步提交后后台处理。本轮不设置当前事件生成路由。

**采用侧即时补全触发**

玩家轮的成功或失败侧被骰中且第二轮返回 `no_match` 时，程序 SHALL 触发该采用侧的即时结构化补全；该路径不写入事件目录、不改变另一侧匹配结果，也不构成当前事件生成路由。

### Section: Edge Cases and Exception Handling

本代码细节的异常处理 SHALL 保留以下边界：

**全否路由**

两个生成路由结果均为假且没有骰中侧 `no_match` 是合法判断结果而非异常，程序按已有事件原文或平淡记录路径处理，不触发任何生成任务。

**异常类别归属**

本代码细节不执行 LLM 请求，供应商瞬态失败与响应非法等异常由父组件 jev.judgment 统一承担，此处无其他额外适用的异常类别。

### Section: Key Acceptance Cases

本节验收案例 SHALL 以可观察结果固化本元素 Contract 的关键承诺：

#### Acceptance Case: 衍生路由结果控制调用

- **WHEN** 只有 `needsDerivedEvents` 为真
- **THEN** 程序只请求当前子步结构化生成以返回衍生事件，不创建新的当前必选事件，也不启动世界任务

#### Acceptance Case: 采用侧 no_match 触发即时补全

- **WHEN** 玩家成功或失败侧被骰中且该侧 Choice 为 `no_match`
- **THEN** 程序只为采用侧请求即时补全，不把结果写入事件目录，也不触发未采用侧补全

#### Acceptance Case: 两个生成路由均为假

- **WHEN** `needsDerivedEvents` 与 `needsWorldGeneration` 均为假且没有骰中侧 `no_match`
- **THEN** 程序不调用 LLM，返回已有事件原文或平淡记录路径
