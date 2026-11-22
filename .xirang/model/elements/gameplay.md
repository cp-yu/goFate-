---
entity: element-declaration
identity: gameplay
kind: layer
parent: project.root
title: 玩法层
definition: 玩法层是游戏规则本身的集合，按玩法职责划分为角色开局、人生推进、推一把裁定、事件库、剧情池、叙事撰写和人生总结。它把“游戏怎么玩”与“怎么显示”“用哪个外部服务、怎么存”隔开，只依赖基础层，不依赖界面层。它不包含页面呈现、外部服务供应商细节或存储格式。
---

## Specification

### Section: Scope and Non-goals

玩法层 SHALL 承载全部游戏规则：开局、逐年推进、推一把裁定、事件库、剧情池、叙事撰写和人生总结。页面呈现、外部服务供应商的细节和存储格式不属于玩法层。

### Section: Business Logic

- 玩法层 SHALL 只通过基础层的接口使用外部判断、文字撰写和存储，MUST NOT 直接调用 Jev、LLM 供应商或文件系统。
- 一局内所有随机结果 SHALL 由本局种子、年龄和用途共同决定：输入相同，重放结果也相同。
- 使用判断接口的是非题（Noul）概率时，0.5 表示“是”与“否”可能性相当，MUST NOT 当作“是”的门槛；具体门槛由各玩法元素规定。

### Section: Edge Cases and Exception Handling

判断接口或撰写接口报告“需玩家重试”时，玩法层 MUST NOT 用其他规则代替这次判断或撰写；本轮不生效，由推进与界面负责暂停和重试。剧情池的后台生成不属于任何一轮：它最终失败时不影响已提交的年份，也不暂停游戏，按剧情池的规则处理。

### Section: Key Acceptance Cases

以下案例 SHALL 验证玩法层只依赖接口、随机结果可重放。

#### Acceptance Case: 同一种子重放结果相同

- **WHEN** 在判断接口和撰写接口上接入回答固定的假实现，用同一种子、同样的开局选择和同样的推一把输入各玩一局
- **THEN** 两局的逐年事件、骰子结果、属性变化和结局完全相同
