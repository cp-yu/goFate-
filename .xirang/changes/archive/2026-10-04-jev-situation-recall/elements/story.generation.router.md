---
entity: element-declaration
operation: MODIFIED
identity: story.generation.router
kind: c4.code
parent: story.generation
title: 受 Jev 控制的结构化生成与补全路由
definition: 受 Jev 控制的结构化生成与补全路由是叙事生成组件内执行衍生事件和采用侧即时补全的代码细节，独立表达提示词上下文、单次调用和失败重试边界。它不决定是否介入、不执行世界版本生命周期、不自行提交存档。
---

## MODIFIED Sections

### Section: Scope and Non-goals

受 Jev 控制的结构化生成与补全路由 SHALL 仅在 `needsDerivedEvents` 为真或玩家被采用侧为 `no_match` 时执行生成：没有这些触发条件时不发起调用，同一受控需求只对应一次 LLM 调用。是否介入生成、世界版本生命周期与存档提交均不由本路由决定或执行，它只承载提示词上下文、单次调用与失败重试边界内的生成细节。

### Section: Business Logic

**主题：单次调用与完整语境**

受 Jev 控制的结构化生成与补全路由 SHALL 仅在 `needsDerivedEvents` 为真，或玩家被采用侧为 `no_match` 时调用一次 LLM，并向其提供实际年龄、时间范围、主角状态、人物关系、历史、当前世界、已选事件、同一段自然语言玩家输入和固定的 P/R 与结果；不得传递独立约束数组。

**主题：返回值承载范围**

返回值 SHALL 承载被要求的衍生事件、即时补全事件、允许状态效果、新人物和后续可能性；未要求的内容不得伪造为已发生事实。即时补全只服务当前轮，不写入事件目录；衍生事件只有通过完整静态数据校验后才进入后续候选。

**主题：失败重试边界**

结构化生成失败后 SHALL 沿用同一生成输入重试，不改变已固定的 P/R 与结果。

### Section: Edge Cases and Exception Handling

结构化生成路由的异常处理 SHALL 保留以下生成失败与未要求内容边界：

| 异常情形 | 处理承诺 |
| --- | --- |
| 结构化生成或采用侧即时补全在 P/R 已确定后失败 | 保存 pending 并重试同一生成输入，不重新投骰、不重新抽取已确定事件 |
| 返回中出现未要求内容 | 仅承载被要求内容，不得伪造为已发生事实 |

不适用说明：存档持久化异常与世界版本任务失败不在本路由边界内，本路由仅以生成错误与重试边界处理单次调用失败。

### Section: Key Acceptance Cases

本节验收案例 SHALL 以可观察结果固化本元素 Contract 的关键承诺：

#### Acceptance Case: 采用侧 no_match 或衍生路由才调用生成

- **WHEN** 采用侧为 `no_match`，或 Jev 返回 `needsDerivedEvents` 为真
- **THEN** 路由按对应边界调用一次结构化生成；即时补全只服务本轮，衍生事件进入后续候选，不创建当前事件生成必选路由

#### Acceptance Case: 单一自然语言输入进入语境

- **WHEN** 玩家提交同时表达意图和限制的一段文本
- **THEN** 生成请求携带同一段文本，不组装或发送独立玩家限制字段

#### Acceptance Case: 生成失败沿用固定结果

- **WHEN** 结构化生成在 P/R 已确定后失败
- **THEN** 保存 pending 并重试同一生成输入，不重新投骰、不重新抽取已确定事件
