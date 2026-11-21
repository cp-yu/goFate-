---
operation: ADDED
entity: element-declaration
identity: event.catalog
kind: capability
parent: gameplay
title: "事件库"
definition: "事件库是预先准备的事件与天赋数据，以及用代码按条件筛选候选的规则：remake 的事件与天赋、前置条件（include/exclude）、按年龄区分的权重、事件对属性的影响，并按当前年龄、已发生事件、属性和天赋筛出约 30～50 个候选。它独立成元素，因为内容数据与筛选规则可以单独更新。它不包含 Jev 的判断，也不保存 LLM 现写的事件。"
---

## ADDED Sections

### Section: Scope and Non-goals
事件库 SHALL 提供 remake 的事件与天赋数据，并按规则形成每一年的候选事件。Jev 的判断不属于事件库；LLM 现写的事件只记入当局人生，MUST NOT 加入事件库。

### Section: Business Logic
**数据**

数据来自 remake 上游（MIT 许可，保留版权声明）：事件文本、前置条件、对属性和生命值的影响（颜值、智力、体质、家境、快乐、生命）、后续分支；天赋；每个年龄的事件池，其中每条事件带有该年龄的权重（未标注时为 1）和优先级分层。

**候选集**

给定年龄和当前人生状态，SHALL 按以下步骤形成候选集：

1. 用前置条件过滤该年龄的事件池。
2. 选出“有符合条件事件”的最高优先级层。
3. 这一层符合条件的事件超过 50 条时，用本局种子从中等概率抽取 50 条；不超过 50 条时全部入选。
4. 每条候选带上它在该年龄的权重。

**结算**

事件对属性、生命值的影响以及后续分支，SHALL 按 remake 规则结算。

### Section: Edge Cases and Exception Handling
没有任何符合条件的事件时，SHALL 返回空候选集，由使用方处理。

### Section: Key Acceptance Cases
以下案例 SHALL 验证分层、上限和可重放。

#### Acceptance Case: 超过 50 条时随机抽 50 条
- **WHEN** 某年龄最高可用层有 120 条符合条件的事件
- **THEN** 候选集恰好 50 条；同一种子、同一年龄重放，得到同样的 50 条

#### Acceptance Case: 必然事件层优先
- **WHEN** 某年龄有一层优先级更高的必然事件符合条件
- **THEN** 候选集只来自这一层，低优先级层的事件不进入候选
