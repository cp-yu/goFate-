## Why

实现当前用固定人格选项列表约束性格输入：`validateCreationCommon` 强制 `rules.personalities.includes(personality)`，创建页以 `<select>` 下拉呈现，规则数据只提供 6 个固定选项。这与 `docs/设计.md` §3.2「自由文本，不是固定人格选项列表」及语义模型 `project.root` Requirement「角色初始条件」已经规定的语义直接冲突——语义模型早已要求性格 SHALL 作为角色自主行动的倾向依据，而不是限定玩家可以表达哪些期待的固定人格选项。本 change 是实现对齐，不引入新的产品决策。

## What Changes

- 删除规则层的固定人格选项列表：`RuleConfig.personalities` 字段、`validateRuleConfig` 中的 personalities 校验、`validateCreationCommon` 中的 includes 校验。
- 清理数据与脚本中的 personalities：`data/sample-rules.json` 删除该字段；`scripts/verify-providers.ts` 中构造的 rules 同步删除。
- 创建页性格输入由下拉选择改为自由文本输入（`src/web/Creation.tsx`），创建请求照常透传文本；`Character.personality` 本就是自由文本承载，状态、Jev 上下文与生成上下文不变。
- 同步更新引用 personalities 与固定选项假设的测试（`tests/creation.test.ts` 等）。
- 范围外不动：Buff 数量限制、性别字段、心想事成度表达方式（保持 0–`desireMax` 数值输入）及其他已知偏离。

## Source Impact

### Behavior Source

#### New Specs

None

#### Modified Specs

None

语义模型无需契约变更：`project.root` Requirement「角色初始条件」已规定性格为自由描述而非固定人格选项；`character.cast`、`life.state`、`jev.judgment` 对性格仅作资料与上下文引用，不含固定列表约束。本 change 全部工作是把实现收敛到已生效的契约，无新增或修改的可观察规范承诺。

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

- 代码：`src/shared/types.ts`（`RuleConfig.personalities` 字段删除）、`src/shared/schema.ts`（两处校验删除）、`src/web/Creation.tsx`（下拉改文本输入）。
- 数据：`data/sample-rules.json` 删除 `personalities`。
- 脚本：`scripts/verify-providers.ts` 构造 rules 处删除 `personalities`。
- 测试：`tests/creation.test.ts`（固定选项校验用例删除/改写为自由文本用例）、`tests/support` 中构造 rules 的夹具若含 personalities 一并清理。
- 兼容性：已存档 JSON 中的 `personality` 字符串不受影响；旧 rules 文件若仍携带 `personalities` 字段将被忽略（校验只拒绝缺失，不拒绝多余字段），无需存档迁移。
