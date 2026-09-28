---
entity: element-declaration
identity: web.play.progress
kind: c4.code
parent: web.play.presentation
title: 推进阶段与 loading 呈现
definition: 推进阶段与 loading 呈现是游玩页面内将服务端 SSE 子步和阶段通知转换为真实等待反馈的代码细节，独立表达阶段显示、已完成节点刷新和重连恢复边界。它不启动推进、不改变服务端状态、不把本地计时当作完成进度。
---

## Specification

### Section: Scope and Non-goals

推进阶段与 loading 呈现 SHALL 将服务端 SSE 子步和阶段通知转换为真实等待反馈：显示当前子步序号、总数和服务端报告的实际阶段。

责任边界：本细节不启动推进、不重放命令、不改变所显示的服务端状态；阶段与进度一律来源于服务端通知与已保存状态，不得把未经服务端确认的本地计时当作完成进度。

### Section: Business Logic

**主题：真实阶段反馈**

- 推进阶段与 loading 呈现 SHALL 显示当前子步序号、总数和服务端报告的实际阶段。
- 已完成子步可立即显示；当前子步在收到提交前不得显示为完成。
- 模型等待期间呈现对应阶段与处理中反馈，不能呈现静态无反馈页面。

**主题：安全恢复**

- SSE 通知丢失或重连时 SHALL 重新读取服务端状态和历史，按服务端已保存节点和 pending 恢复显示。
- 恢复过程不重放命令、不重骰、不重复提交。

### Section: Edge Cases and Exception Handling

- SSE 通知丢失或页面在子步完成通知到达前断线并重新连接：重新读取服务端状态和历史，按已保存节点和 pending 恢复显示；不重放命令、不重骰、不重复提交，不创建第二个子步或重复调用推进命令。
- 未提交的当前子步（如正在等待 Jev 或 LLM）：在收到提交通知前不得显示为完成。
- 适用性说明：本细节不拥有服务端状态，服务端保存或写入失败等异常不属于本细节的处理职责。

### Section: Key Acceptance Cases

本节以下列验收案例固化本元素 Contract 的关键承诺：

#### Acceptance Case: 模型等待期间明确显示阶段

- **WHEN** 当前子步正在等待 Jev 或 LLM
- **THEN** 页面显示对应阶段和子步进度，按钮状态说明正在处理，不能呈现静态无反馈页面

#### Acceptance Case: 断线恢复不重复推进

- **WHEN** 页面在子步完成通知到达前断线并重新连接
- **THEN** 页面按服务端已保存节点和 pending 恢复显示，不创建第二个子步或重复调用推进命令
