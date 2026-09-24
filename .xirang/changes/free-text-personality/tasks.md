### Task 1: 性格自由文本实现对齐

**Goal**: 删除规则层固定人格选项列表（`RuleConfig.personalities` 及其校验、样例数据、脚本引用），创建页性格输入改为自由文本，测试改为「列表外自由文本被接受」的断言，使实现对齐 `project.root` 契约「角色初始条件」已规定的语义。

**Files**:
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `data/sample-rules.json`
- Modify: `scripts/verify-providers.ts`
- Modify: `src/web/Creation.tsx`
- Test: `tests/creation.test.ts`
- Test: `tests/e2e/play.spec.ts`

**Requirements**:
- 删除 `RuleConfig.personalities` 字段、`validateRuleConfig` 中的 personalities 校验（含「性格列表不能为空」）、`validateCreationCommon` 中的 `rules.personalities.includes` 校验；`requireString(value.personality, '性格')` 非空校验保留。
- `data/sample-rules.json` 删除 `personalities` 字段；`scripts/verify-providers.ts` 构造 rules 处删除 `personalities`；全仓不再有 `personalities` 引用。
- `src/web/Creation.tsx` 性格输入由 `<select>` 下拉改为自由文本输入，删除 `rules.personalities[0]` 初始化逻辑，创建请求照常透传文本；Buff 数量、心想事成度输入、其他表单部分不动。
- `tests/creation.test.ts`：删除「未知性格被拒绝」断言，新增「固定列表之外的自由文本（如『神秘』）创建成功且 `personality` 原样进入快照」断言；越界心想事成度、Seed 年龄、未知 Buff 的拒绝断言保留。

## Required Corrections

- [x] [code_fix] C2 Verify 全量行为套件在删除字段后保持绿色 —— e2e 套件残留失败：tests/e2e/play.spec.ts 出生开局用例依赖已删除的 rules.personalities[0] 默认选中行为，新 required 空文本输入拦截表单提交，运行时验证失败于 play.spec.ts:23。下一步：在 tests/e2e/play.spec.ts 创建步骤中填充性格自由文本输入后重跑 npx playwright test 至绿色。
- [x] [artifact_fix] C2 Verify 全量行为套件在删除字段后保持绿色 —— Task 1 Files 未声明 tests/e2e/play.spec.ts，但其「默认选中首个固定选项」假设被本 change 行为变化失效，属需同步的测试范围（proposal「tests/creation.test.ts 等」）。下一步：在 Task 1 Files 补充 Test: tests/e2e/play.spec.ts 并记录 e2e 修复证据。

#### Checks

- [x] C1 Verify 自由文本性格被接受且原有创建行为不变
  - Preserves: `.xirang/model/elements/project.root.md` / Requirement "角色初始条件" / Scenario "带有性格与主角优势的开局"
  - Command: `npm test -- tests/creation.test.ts`
  - Expect: 「固定列表之外的自由文本性格被接受并原样进入快照」用例通过；「未知性格被拒绝」用例已不存在；保留的越界心想事成度、Seed 年龄、未知 Buff 拒绝用例仍通过
- [x] C2 Verify 全量行为套件在删除字段后保持绿色
  - Preserves: `.xirang/model/elements/project.root.md` / Requirement "角色初始条件" / Scenario "带有性格与主角优势的开局"
  - Command: `npm test`
  - Expect: 全部测试通过，无 personalities 相关断言残留失败
- [x] C3 Verify personalities 从类型、校验、数据、脚本与 UI 中彻底移除
  - Preserves: `.xirang/model/elements/project.root.md` / Requirement "角色初始条件" / Scenario "带有性格与主角优势的开局"
  - Command: `grep -rn "personalities" src/ data/ scripts/ tests/`
  - Expect: 无任何匹配（旧形式 `RuleConfig.personalities`、`validateRuleConfig` 性格列表校验、`includes` 校验、下拉数据源均不存在）
- [x] C4 Verify 类型检查覆盖 TSX 与服务端改动
  - Preserves: `.xirang/model/elements/project.root.md` / Requirement "角色初始条件" / Scenario "带有性格与主角优势的开局"
  - Command: `npm run typecheck`
  - Expect: 两个 tsconfig 均通过，无类型错误（一次性证据，无持久测试文件）
