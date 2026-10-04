---
entity: element-declaration
identity: web.play.presentation
kind: c4.component
parent: web.app
title: 游玩页面呈现
definition: 游玩页面呈现是浏览器界面内将人生状态、历史、世界和推进状态映射为交互视图的组件，负责单一自然语言输入与等待反馈；不拥有服务端状态、检定、事件裁决或存档写入。
---

## Specification

### Section: Scope and Non-goals

游玩页面呈现 SHALL 承接 goFate! 人生状态到 remake 风格交互视图的展示：以 remake 的视觉语言展示主角属性、年龄时间线、每子步历史、人物、世界和推进操作；表现组件 SHALL 使用 goFate! 服务端返回的数据和命令。

责任边界：本组件不拥有服务端状态，也不承担检定、事件抽样或存档写入职责；不得引入 remake 的本地事件库、hooks 或独立游戏状态作为替代数据源。

### Section: Business Logic

**主题：统一视觉体系**

- 游玩页面呈现 SHALL 以 remake 的视觉语言展示 goFate! 的主角属性、年龄时间线、每子步历史、人物、世界和推进操作。
- 开局和载入页面应使用相同的视觉体系。

**主题：数据来源约束**

- 表现组件 SHALL 使用 goFate! 服务端返回的数据和命令。
- 不引入 remake 的本地事件库、hooks 或独立游戏状态；显示内容一律来自服务端返回的数据。

**主题：单一自然语言输入**

- 游玩界面呈现 SHALL 在玩家可介入轮显示单一自然语言编辑控件，并在同一轮显示提交、推进、等待和可重试状态。历次输入和限制 SHALL 以其完整自然语言文本展示；不提供旧独立约束字段的兼容视图，也不得提供独立约束控件或把标签、画像、候选距离暴露为玩家操作。

### Section: Edge Cases and Exception Handling

- 玩家进入游玩页或重连：页面显示服务端已保存的年龄、属性、历史和 pending，不根据本地动画自行增加完成节点或改变检定结果。
- 适用性说明：本组件不引入本地游戏状态，不存在本地状态偏离服务端已提交状态的异常路径；服务端状态、检定与存档写入相关异常由 goFate! 服务端负责。

### Section: Key Acceptance Cases

本节验收案例 SHALL 以可观察结果固化本元素 Contract 的关键承诺：

#### Acceptance Case: 表现层不替代服务端结果

- **WHEN** 玩家进入游玩页或重连
- **THEN** 页面显示服务端已保存的年龄、属性、历史和 pending，不根据本地动画自行增加完成节点或改变检定结果

#### Acceptance Case: 历次输入与新输入均为单一文本

- **WHEN** 页面加载当前格式存档并展示历次声明
- **THEN** 意图与限制均按原文本展示，新一轮也只能通过单一自然语言输入提交
