---
operation: MODIFIED
entity: element-declaration
identity: event.catalog.candidate-selection
kind: c4.code
parent: event.catalog
title: 候选召回与选择
definition: 候选召回与选择是事件组件内按静态画像和标签层级确定有限候选集的代码细节，表达覆盖优先、距离、fallback 与双侧玩家召回；不直接裁决发生、不生成叙事或写入状态。
---

## MODIFIED Sections

### Section: Business Logic

**标签优先覆盖**

候选召回与选择 SHALL 先根据当前画像选择的全部标签进行合取覆盖：事件叶子标签与当前标签相同或为其祖先才覆盖；仅匹配部分标签的事件不得优先于覆盖全部标签的事件。标签层级使用持久化父子引用的确定性遍历，不得依赖文本相似度或临时 LLM 判断。

**数值距离与补位**

处境六轴当前值必须完整。事件轴为不限或区间时，当前值落在区间内距离为零，区间外取到最近边界的距离；总距离为 `sqrt((d1^2 + d2^2 + d3^2 + d4^2 + d5^2 + d6^2) / 6)`。全标签覆盖事件按该距离取前 K；不足 K 时才以全部标签不覆盖的最近事件补足，并将其标记为 fallback。完全相同距离 SHALL 随机打散，不得由事件 ID 固定偏置。

**自主与玩家的独立召回**

自主轮只用处境画像召回一条最多 K 项候选路。玩家轮成功和失败分别以处境标签与对应行动、结果标签合取覆盖召回；两侧距离为 `sqrt((Dcontext^2 + Dintent^2) / 2)`，各自最多 K 项。K SHALL 可配置且默认 32；不足 K 时保留不足数量。召回只缩小第二轮 Jev 的候选集，不决定事件发生或玩家成功。

### Section: Edge Cases and Exception Handling

画像轴缺失、越界或区间无效时 SHALL 使该次召回失败并保留可重试状态，不得静默删除轴或以零距离替代。空标签兼容事件可以作为 fallback 参与数值补位，但不得伪装为全标签覆盖。

**异常类别归属**

本代码细节的异常面集中于画像轴、区间与标签覆盖；文件导入、供应商传输等其他异常类别不适用于本细节，不新增其他异常处理义务。

### Section: Key Acceptance Cases

本节验收案例 SHALL 以可观察结果固化本元素 Contract 的关键承诺：



#### Acceptance Case: 全覆盖优先于更近的部分覆盖
- **WHEN** 一个事件覆盖全部当前标签，另一个只覆盖部分标签但数值距离更近
- **THEN** 前者先进入常规候选集，后者只可在常规候选不足 K 时作为 fallback 补位

#### Acceptance Case: 玩家两侧分别检索
- **WHEN** 玩家成功和失败结果画像具有不同标签或数值
- **THEN** 系统形成两份独立候选集，第二轮不把其中一侧的匹配结果复用于另一侧
