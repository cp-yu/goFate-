## Why

核心玩法已通过 `establish-core-gameplay` 进入正式语义模型，但仓库尚无可运行游戏。本 Change 将已确认的第一版功能架构落实为可实现、可验证的浏览器人生游戏方案，使自主生活、玩家介入、世界变化及载入分支形成完整闭环。

## What Changes

- 交付本地运行、浏览器游玩的模块化单体，支持手动和自动推进、停止与断线收尾，并通过 HTTP / SSE 操作和呈现进度。
- 细化 Jev 批量判断、事件数量、无放回抽取、冲突消解、原意图成功概率及各能力维度影响；玩家事件占用一个名额，生成路径复用原 P。
- 增加按需演化的具名人物、当前人生的衍生事件复用及事件导出载入，不建设 NPC 间社会关系或通用事件加工平台。
- 采用完整世界版本与推进时切换；以 JSON 节点快照承载共享读取、载入即复制、独立续写，只复制已提交内容。
- 保留待提交轮次，使模型失败后的重试复用已确定的事件、P 和骰值，不把半轮结果当成已发生历史。
- 保留既有角色创建、观察期、自然语言限制、历史不可改写和前置人生契约，不预定固定五维、大成败阈值或模型供应商。

## Source Impact

### Behavior Source

#### New Specs

None

#### Modified Specs

- `project.root`: 细化自主事件与检定、时间推进、世界版本和分支契约；补充浏览器游玩、事件数量与冲突、人物范围、事件交换、轮次提交和断线行为。

### Architecture Source

#### Added Elements

None

#### Modified Elements

None

#### Removed Elements

None

#### Architecture Relations

None

## Impact

- 基线：正式 `.xirang/model/elements/project.root.md` 已含 13 项 Requirements；前序 Change 已归档于 `.xirang/changes/archive/2026-09-22-establish-core-gameplay/`，本次不修改该历史，不重复新增既有 Requirements。
- 运行时：新增 TypeScript 工程、React / Vite 浏览器界面、Node.js 本地服务、JSON 数据与测试。功能模块属于实现分工，不自动成为新的 Element、Relationship、Kind 或 View。
- 外部依赖：接入 TypeSafe Jev 与可配置 LLM；服务端读取 `.env` 的 `type_safe_api`。不把密钥、真实存档或未脱敏模型上下文放进前端构建、版本控制或验收报告。
- 数据：首次建立存档格式、节点快照、人物和事件数据、完整世界文本及待提交轮次。当前没有运行时用户数据可迁移。
- 共享：所有访问者能看到存档；载入后各自创建副本并独立写入。开放地址消耗主机配置的模型额度，不提供账号级隐私保证。
- 技术参考：remake 是玩法与复用参考；复用前核对实际版本及许可证，不将其目录、默认属性和运行机制视为本项目既定接口。
- 本次 Propose 仅写本 Change 制品，不执行运行时实现、安装依赖、真实模型调用、同步、归档或 Git 提交。
