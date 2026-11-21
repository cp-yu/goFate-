---
operation: ADDED
entity: relationship-kind
identity: uses
sourceKinds:
  - capability
targetKinds:
  - capability
---

source 为履行自身 Contract，调用 target 提供的操作、判断或规则。方向从使用方指向提供方；返回数据沿调用返回，不反向建立依赖。持久数据的读写使用 reads/writes。
