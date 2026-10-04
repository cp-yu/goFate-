## Why

现有轮次会把全量候选及其逐能力贡献判断一并交给 Jev，候选规模增长后超过 Choice 和请求体量边界，也让事件召回与最终发生判断混在一起。需要将事件转为可复用的静态语义画像，以两次 Jev 判断完成宽召回和精确裁决，同时保留玩家意图、P/R、世界版本与历史连续性的既有语义。

## What Changes

- 为事件目录、世界版本和存档补充经过校验的静态画像、标签层级、能力效果与世界摘要数据。
- 将轮次改为“首轮画像与 P、程序召回、第二轮精确选择”的两阶段 Jev 流程；自主轮支持 `no_event`，玩家轮按成功和失败两路匹配并仅补全骰中侧。
- **BREAKING** 将玩家操作合并为单一自然语言输入，移除独立约束字段；取消运行时逐候选能力贡献提问，改为应用事件自带效果。
- 保持即时补全只服务当前轮、衍生事件可复用、世界切换影响下一轮，删除旧存档并取消向后兼容，读取和写入都要求完整当前结构。

## Source Impact

### Behavior Source

#### New Specs

None。

#### Modified Specs

- `event.catalog`: 将全量候选改为画像召回，并规定事件静态数据、标签和持久化边界。
- `event.catalog.candidate-selection`: 规定标签优先、区间距离、K 限制和补位选取。
- `jev.judgment`: 规定两阶段画像与精确判断的类型化职责。
- `jev.event-judgment`: 规定首轮及第二轮的事件判断问题与选项边界。
- `life.advance`: 规定两阶段轮次编排、P/R 与补全顺序。
- `life.state`: 规定事件静态效果和统一玩家输入的状态合成。
- `fate.roll`: 移除对运行时贡献评分的依赖，保持 P/R 对原意图独立。
- `story.generation`: 规定新事件和世界摘要的结构化生成数据。
- `world.versions`: 规定世界摘要与完整世界文本的分层使用及下一轮切换。
- `save.repository`: 规定画像工件的严格读写校验，不支持旧存档兼容。
- `save.store`: 保存可复用事件画像、标签层级和世界摘要。
- `play.session`: 接收统一玩家输入并保持服务端轮次边界。
- `web.app`: 移除独立约束输入操作。
- `web.play.presentation`: 呈现统一玩家输入与服务端结果。
- `project.root`: 同步根契约中的两阶段画像召回、`no_event`、静态事件效果和世界下一子步生效语义。
- `jev.generation-routing`: 移除当前事件生成路由，保留衍生事件、世界生成和采用侧 `no_match` 即时补全边界。
- `story.generation.router`: 将结构化生成触发收敛为衍生事件路由或采用侧 `no_match`，并只传递单一自然语言玩家输入。
- `life.branches`: 同步出生创建与已提交恢复点复制边界，移除 Seed 开局承诺。
- `src/server/config.ts`: 提供召回 K 与 Jev 请求体量上限的环境配置，默认值保持 32 与 400000。

### Architecture Source

#### Added Elements

None。

#### Modified Elements

None。

#### Removed Elements

None。

#### Architecture Relations

None；既有 `uses`、`reads` 和 `writes` 关系仍覆盖本次组件协作，变更只调整其 Contract 内的数据与轮次语义。

## Impact

- `src/shared` 的事件、世界、输入、存档 schema 与兼容读取。
- Jev 问题构建、两阶段请求、候选检索和事件选择。
- LLM 结构化生成与本次离线画像准备脚本/产物。
- 轮次合成、重试、事件目录与世界版本持久化。
- 浏览器输入控件及相关 API 校验。
- 现有 Jev、轮次、状态、世界、存档和界面测试。
