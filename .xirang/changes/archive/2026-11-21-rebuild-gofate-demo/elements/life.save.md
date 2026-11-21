---
operation: ADDED
entity: element-declaration
identity: life.save
kind: capability
parent: foundation
title: "人生存档"
definition: "人生存档负责一局人生完整记录的持久保存与读取：每局一个 JSON 文件，包含本局种子、初始状态、每年的事件和推一把记录；以整轮为单位原子提交；为将来的存档分支预留接口。它独立成元素，因为存储方式与推进规则可以各自演进。它不包含分支功能本身，本次只预留接口。"
---

## ADDED Sections

### Section: Scope and Non-goals
人生存档 SHALL 持久保存和读取一局人生的完整记录。存档分支只预留接口，本次不提供分支操作。

### Section: Business Logic
- 每局人生在存档目录下保存为一个 JSON 文件，按人生 ID 读取。
- 记录包含：格式版本、人生 ID、本局种子、初始状态（天赋、属性、性格、X）、当前状态、逐年经历（年龄、事件文字、来源、属性变化）、推一把记录、命运方向、是否结束，以及人生总结。
- 写入以整轮为单位原子进行：写入成功前，旧的完整记录 SHALL 始终可以读取，读者不会看到半份记录。
- 记录保存了种子和完整历史，足以复现任意已提交的年份，作为以后存档分支的基础。

### Section: Edge Cases and Exception Handling
以下情形 SHALL 按表中方式处理：

| 情形 | 处理 |
|---|---|
| 人生 ID 不存在 | 报告未找到 |
| 文件损坏或格式版本未知 | 明确报错，不修复、不覆盖原文件 |
| 写入失败 | 不报告成功，旧记录保持完整可读 |

### Section: Key Acceptance Cases
以下案例 SHALL 验证原子写入和读取。

#### Acceptance Case: 写入中途失败
- **WHEN** 提交 36 岁这一轮时，写入在替换文件前失败
- **THEN** 读取这局人生仍得到完整的 35 岁记录，写入方收到失败

#### Acceptance Case: 重新读取
- **WHEN** 服务重启后按人生 ID 读取
- **THEN** 得到与重启前一致的种子、经历、推一把记录和总结
