---
operation: ADDED
entity: element-declaration
identity: web.play.progress
kind: c4.code
parent: web.play.presentation
title: 推进阶段与 loading 呈现
definition: 推进阶段与 loading 呈现是游玩页面内将服务端 SSE 子步和阶段通知转换为真实等待反馈的代码细节，独立表达阶段显示、已完成节点刷新和重连恢复边界。它不启动推进、不改变服务端状态、不把本地计时当作完成进度。
---

## ADDED Requirements

### Requirement: 真实阶段反馈与安全恢复

推进阶段与 loading 呈现 SHALL 显示当前子步序号、总数和服务端报告的实际阶段；已完成子步可立即显示，当前子步在收到提交前不得显示为完成。SSE 通知丢失或重连时 SHALL 重新读取服务端状态和历史，不重放命令、不重骰、不重复提交。

#### Scenario: 模型等待期间明确显示阶段

- **WHEN** 当前子步正在等待 Jev 或 LLM
- **THEN** 页面显示对应阶段和子步进度，按钮状态说明正在处理，不能呈现静态无反馈页面

#### Scenario: 断线恢复不重复推进

- **WHEN** 页面在子步完成通知到达前断线并重新连接
- **THEN** 页面按服务端已保存节点和 pending 恢复显示，不创建第二个子步或重复调用推进命令
