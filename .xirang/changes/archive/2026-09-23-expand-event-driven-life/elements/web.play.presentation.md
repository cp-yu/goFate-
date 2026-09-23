---
operation: ADDED
entity: element-declaration
identity: web.play.presentation
kind: c4.component
parent: web.app
title: 游玩页面呈现
definition: 游玩页面呈现是浏览器界面内承接人生状态、属性、年龄历史、事件日志、推进控制和世界提示的表现组件，独立表达 goFate! 数据到 remake 风格交互视图的映射。它不拥有服务端状态、检定、事件抽样或存档写入。
---

## ADDED Requirements

### Requirement: 统一视觉承接服务端人生状态

游玩页面呈现 SHALL 以 remake 的视觉语言展示 goFate! 的主角属性、年龄时间线、每子步历史、人物、世界和推进操作；表现组件 SHALL 使用 goFate! 服务端返回的数据和命令，不引入 remake 的本地事件库、hooks 或独立游戏状态。开局和载入页面应使用相同的视觉体系。

#### Scenario: 表现层不替代服务端结果

- **WHEN** 玩家进入游玩页或重连
- **THEN** 页面显示服务端已保存的年龄、属性、历史和 pending，不根据本地动画自行增加完成节点或改变检定结果
