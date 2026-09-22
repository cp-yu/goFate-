## Why

前期讨论已形成 goFate! 的核心玩法共识，但现有语义模型只有项目定义，尚未记录角色自主生活、玩家插手、Jev 裁定、LLM 创造事实与人生分支之间的行为边界。本次将已确认内容建立为可追溯的玩法基线，避免继续讨论或后续实现时把早期候选方案误当成定案。

## What Changes

- 为现有项目补充产品级行为契约，涵盖角色创建与观察期、自主演化与玩家声明、意图检定与即时事件、世界影响、人生回顾与前置人生。
- 明确 Jev 对原始意图给出成功概率，事件缺失时由 LLM 补充内容且沿用原概率；明确性格、限制、历史及分支的作用边界。
- 将本次范围限定为核心玩法语义基线及其一致性验证，不交付可运行游戏，不选择技术栈或引入未经确认的子系统层级。
- 后续实现选型、数值平衡和原型范围另行讨论，不沿用旧草案中的固定五维、单一事件池、固定大成功阈值或题材包架构作为强制规则。

## Source Impact

### Behavior Source

#### New Specs

- `project.root`: 新增核心玩法契约，约束人生演化、自然语言介入、意图检定、生成内容、异步世界影响及人生分支。

#### Modified Specs

None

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

- 语义源：向 `project.root` 添加 Contract；保留现有 Declaration、父子结构及 Metamodel，无 Relationship 或 View 变更。
- 当前仓库只有语义模型、工作流资料和 `docs/jev.md`，没有游戏代码、运行配置或测试套件；本次不创建应用代码、供应商接入或运行时存档。
- 技术背景：以 VickScarlet/remake 为参考基础；具体复用范围留待后续核对。`docs/jev.md` 仅作为 Jev 非生成式输入输出边界的本地依据，不将其中价格、延迟或模型能力描述当成已验证的运行保证。
- 用户另行要求的后续讨论记录将在 Propose 完成后写入 `docs/next-discussion.md`，仅承载讨论议程与指向本 Change 的引用，不作为第二份规范源或本次游戏实现任务。
