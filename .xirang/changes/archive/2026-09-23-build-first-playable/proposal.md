## Why

第一版已经从整体玩法进入可运行架构，但原提案把浏览器、运行服务、存档和内部职责全部压在 `project.root` 的一个语义单元中，无法表达谁拥有哪项责任以及边界之间如何协作。现在需要把已确认的模块化单体组织成可审阅、可实现的 C4 Element 层级，同时保留单进程和 JSON 存档的技术选择。

## What Changes

- 保留 `project.root` 作为 goFate! 整体语义根，并把其定义更新为包含浏览器界面、游戏运行服务和人生存档库的组织架构。
- 新增三个 C4 容器：`web.app`、`game.service`、`save.store`。
- 在 `game.service` 下新增推进控制、人生状态、事件、检定、人物、世界版本、分支、Jev、叙事和存档提交等组件 Elements。
- 用 `c4.container` 与 `c4.component` 两个 Element Kind 表达层级，用 `uses`、`reads`、`writes` 关系表达协作和持久化边界，用两个 Authored View 表达容器图与运行服务组件图。
- 把原提案尚未同步、放在 `project.root` 的六项新增运行时承诺下移到相应 Elements；根仍保留整体玩法契约，已有核心玩法不被删除或改成实现说明。自主／介入、世界异步变化、共享读取与载入复制、事件交换及投骰后重试仍完整交付。
- 更新 design 和 tasks，使技术决策、文件边界和验收引用对应实际 Element，而不是把所有检查指向根。

## Source Impact

### Behavior Source

#### New Specs

- `web.app`: 浏览器操作、人生展示、历史阅读和事件交换的可观察边界。
- `game.service`: 服务端权威、完整操作和副本隔离的运行边界。
- `save.store`: 完整快照、格式校验和持久数据完整性的边界。
- `play.session`: 共享读取、独立写入和断线通知的会话边界。
- `life.advance`: 时间语境、轮次顺序、自动控制和固定结果重试。
- `life.state`: 开局状态、历史连续性和能力效果合成。
- `event.catalog`: 事件数量、冲突、候选、补全和事件交换。
- `fate.roll`: 原始意图 P、随机 R 和不可重掷规则。
- `character.cast`: 姓名唯一、NPC 更新及主角关系边界。
- `world.versions`: 世界版本准备、采用和任务归属。
- `life.branches`: 出生／Seed 起点及恢复点复制规则。
- `jev.judgment`: Jev 类型化判断、概率字段和候选覆盖。
- `story.generation`: LLM 内容生成、结构解析和无副作用边界。
- `save.repository`: 游戏服务访问存档的串行提交与 pending 处理。

#### Modified Specs

- `project.root`: 细化自主推进、原意图裁定、概率复用、叙事、时间、世界与人生分支等 9 项系统级契约；角色创建、年龄门槛、历史边界和 Seed 的另外 4 项既有承诺原样保留。

### Architecture Source

#### Added Elements

- `web.app`: 浏览器游戏界面容器。
- `game.service`: 游戏运行服务容器。
- `save.store`: 人生存档库容器。
- `play.session`, `life.advance`, `life.state`, `event.catalog`, `fate.roll`, `character.cast`, `world.versions`, `life.branches`, `jev.judgment`, `story.generation`, `save.repository`: 游戏运行服务组件。

#### Modified Elements

- `project.root`: 定义从单一整体描述扩展为包含三个容器边界的系统根。

#### Removed Elements

None

#### Architecture Relations

- `project.root` 通过 `c4.container` 容纳三个顶层容器，`game.service` 通过 `c4.component` 容纳运行服务组件。
- `web.app` 使用 `game.service`，并通过 `play.session` 进入服务端操作边界。
- `life.advance` 协调状态、事件、检定、世界、Jev、叙事和提交组件；各领域组件按职责使用彼此提供的能力。
- `game.service` 和 `save.repository` 读取、写入 `save.store`；读取和写入分别建模，避免把层级或读取权限误当成写入权限。

## Impact

- Xirang Semantic Model：新增 `c4.container`、`c4.component` 两个 Element Kind，修改 `project` Kind 的层级约束，新增 14 个 Element Contract 和 `containers`、`game-components` 两个 Authored View。
- 架构关系：新增 `uses`、`reads`、`writes` 三种 Relationship Kind 及其关系实例；这些关系表达责任协作，不改变模块化单体部署方式。
- 运行时实现：仍然是一个 Node.js 进程、一个浏览器应用和 JSON 文件存档；Element 层级不要求拆分服务或引入数据库。
- 任务与测试：现有五个端到端任务保留，但验收检查分别锚定界面、推进、状态、事件、检定、世界、分支、AI 和存档组件。
- 外部依赖：服务端通过 `.env` 的 `type_safe_api` 接入 Jev，并接入主机显式配置的 LLM；密钥、真实存档和未脱敏上下文不进入前端、版本控制或验收报告。实际模型质量与延迟需要一次性验证，不能以 mock 通过替代。
- 数据与开放访问：目前无用户数据需要迁移；新建带版本的 JSON 存档。共享访问者可读存档、载入后独立续写，不提供账号级阅读隔离；开放地址由主机承担模型费用。
- 技术参考：remake 仅作为参考，移植具体代码或内容前核对来源与许可证，不据此预定固定属性集合或运行机制。
- 本次只修订 `build-first-playable` 制品，不实现代码、不执行 `xirang sync`、不安装依赖、不调用真实模型、不提交 Git。
