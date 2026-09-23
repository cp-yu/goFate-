---
operation: ADDED
entity: element-declaration
identity: life.advance.substeps
kind: c4.code
parent: life.advance
title: 多子步推进协调
definition: 多子步推进协调是时间与人生推进组件内把用户配置的单次推进时间拆为固定模拟颗粒度子步的代码细节，独立表达整数倍校验、连续快照、逐步提交和停止边界。它不拥有事件选择、状态语义或存档格式。
---

## ADDED Requirements

### Requirement: 子步拆分与停止边界

多子步推进协调 SHALL 在执行前验证单次推进时间是模拟颗粒度的正整数倍，按倍数顺序执行子步并为每个成功子步提交一个节点。每个子步从上一节点重新读取状态；停止或断线后当前已开始子步完成或进入 pending，尚未开始的子步不执行。

#### Scenario: 整数倍拆分为节点

- **WHEN** 模拟颗粒度为 1 年且单次推进时间为 5 年
- **THEN** 连续执行 5 个子步并产生 5 个完成节点，每个节点使用前一节点状态

#### Scenario: 停止放弃未开始子步

- **WHEN** 五子步请求完成第三个子步后收到停止
- **THEN** 保留前三个节点，不启动第四和第五个子步
