---
operation: ADDED
entity: relationship-kind
identity: writes
sourceKinds:
  - c4.container
  - c4.component
targetKinds:
  - c4.container
---

source 向 target 提交持久数据变更，方向从写入方指向数据容器。仅有此关系不授予跳过身份、状态或提交规则的能力；应用边界的写入由其声明的存档读写组件具体承接。
