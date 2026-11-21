---
operation: ADDED
entity: element-declaration
identity: story.writing
kind: capability
parent: gameplay
title: "叙事撰写"
definition: "叙事撰写负责在某一轮中由 LLM 现写一个新事件：按已经确定的成败结果写文字，并让 Jev 从 -2/-1/0/+1/+2 中判定五项属性的变化档位、判断是否导致死亡。它独立成元素，因为 LLM 只负责写、不定数值的约束需要集中保证。它不决定成败，也不撰写人生总结。"
---

## ADDED Sections

### Section: Scope and Non-goals
叙事撰写 SHALL 在推一把那一年没有合适事件时，由 LLM 按已定的成败写一个新事件，并判定它带来的属性变化和是否致死。它不决定成败，也不撰写人生总结。

### Section: Business Logic
1. 以角色状态、经历、玩家原文和已定的成败为输入，通过撰写接口边生成边返回一段事件文字。文字 SHALL 体现已定的成败，MUST NOT 改变它。
2. 文字完成后，发一次判断请求：颜值、智力、体质、家境、快乐各问一道选择题，选项为 -2 / -1 / 0 / +1 / +2，取概率最高的一档作为变化值；再问是非题“这件事是否导致死亡”，概率 ≥ 0.8 时判定死亡。
3. 这个新事件只记入当局人生，不加入事件库。

### Section: Edge Cases and Exception Handling
撰写或判断最终失败时，SHALL 报告“需玩家重试”；本轮不生效，已生成的部分文字作废。

### Section: Key Acceptance Cases
以下案例 SHALL 验证属性档位和死亡门槛。

#### Acceptance Case: 属性只在固定档位内变化
- **WHEN** LLM 写完一段“考试失败、大病一场”的事件
- **THEN** 五项属性的变化都在 -2～+2 之内，取各题概率最高的一档

#### Acceptance Case: 死亡门槛 0.8
- **WHEN** “是否导致死亡”的概率为 0.79
- **THEN** 角色没有死亡；概率为 0.8 时，角色死亡，人生结束
