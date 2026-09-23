---
operation: ADDED
entity: relationship-kind
identity: reads
sourceKinds:
  - c4.container
  - c4.component
targetKinds:
  - c4.container
---

source 从 target 取得持久数据以完成自身职责，方向从读取方指向数据容器。读取不授予写入、取消任务或修改历史的权限，也不意味着每个字段另有数据副本。
