---
operation: MODIFIED
entity: element-declaration
identity: gameplay
kind: layer
parent: project.root
title: 玩法层
definition: 玩法层是游戏规则本身的集合，按玩法职责划分为角色开局、人生推进、推一把裁定、事件库、剧情池、叙事撰写和人生总结。它把“游戏怎么玩”与“怎么显示”“用哪个外部服务、怎么存”隔开，只依赖基础层，不依赖界面层。它不包含页面呈现、外部服务供应商细节或存储格式。
---

## MODIFIED Sections

### Section: Scope and Non-goals

玩法层 SHALL 承载全部游戏规则：开局、逐年推进、推一把裁定、事件库、剧情池、叙事撰写和人生总结。页面呈现、外部服务供应商的细节和存储格式不属于玩法层。

### Section: Edge Cases and Exception Handling

判断接口或撰写接口报告“需玩家重试”时，玩法层 MUST NOT 用其他规则代替这次判断或撰写；本轮不生效，由推进与界面负责暂停和重试。剧情池的后台生成不属于任何一轮：它最终失败时不影响已提交的年份，也不暂停游戏，按剧情池的规则处理。
