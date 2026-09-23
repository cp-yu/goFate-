---
operation: ADDED
entity: relationship-kind
identity: uses
sourceKinds:
  - c4.container
  - c4.component
targetKinds:
  - c4.container
  - c4.component
---

source 为实现自身 Contract 使用 target 提供的操作、规则或判断能力。方向从使用方指向能力提供方；返回数据沿既有请求返回，不为返回值反造依赖关系。此关系表达稳定协作，不表示层级、数据所有权或必须直接调用某个函数。容器边界关系可概括其内部组件协作，数据读写使用专门关系。
