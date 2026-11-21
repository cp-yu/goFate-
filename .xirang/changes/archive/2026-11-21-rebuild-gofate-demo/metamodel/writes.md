---
operation: ADDED
entity: relationship-kind
identity: writes
sourceKinds:
  - capability
targetKinds:
  - capability
---

source 向 target 提交持久数据变更。提交必须遵守 target 声明的原子性与格式规则，不能写入半份结果。
