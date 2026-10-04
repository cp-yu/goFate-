### Task 1: 建立静态画像数据与离线回填

**Goal**: 为事件、标签层级和世界摘要提供可校验、可持久化且兼容旧存档的数据基础。

**Files**:
- Modify: `src/shared/types.ts`
- Modify: `src/server/config.ts`
- Modify: `src/shared/schema.ts`
- Modify: `src/game/creation.ts`
- Modify: `src/storage/event-files.ts`
- Modify: `src/storage/saves.ts`
- Modify: `src/game/world.ts`
- Create: `scripts/prepare-event-profiles.ts`
- Create: `data/event-profiles.json`
- Modify: `src/server/main.ts`
- Modify: `src/game/branches.ts`
- Modify: `scripts/e2e-server.ts`
- Modify: `data/sample-events.json`
- Modify: `data/sample-rules.json`
- Test: `tests/creation.test.ts`
- Test: `tests/event-files.test.ts`
- Test: `tests/saves.test.ts`
- Test: `tests/world.test.ts`

**Sections**:
- 按 `elements/event.catalog.md` / Section "Business Logic" 定义事件六轴画像、叶子标签、显式层级和按能力维度索引的整数效果。
- 按 `elements/save.repository.md` / Section "Business Logic" 在创建、导入、读取和持久化边界校验完整工件，不支持旧存档兼容默认值；删除已废弃的旧存档数据。
- 在同一工作单元中实现受控离线准备脚本：先由 LLM 建根标签、再用用户授权的 `bigmodel/glm-5.3-flash` 批量标注既有事件，并以结构化校验作为写入门槛。
- 按 `elements/world.versions.md` / Section "Business Logic" 为开局、既有和新世界保存摘要及完整文本；导入文本摘要使用稳定派生规则。

#### Checks

- [x] C1 验证完整静态事件工件可创建和导入
  - Verifies: `elements/event.catalog.md` / Section "Key Acceptance Cases" / Acceptance Case "静态事件带完整语义"
  - Test action: modify
  - Command: `npm test -- tests/creation.test.ts tests/event-files.test.ts`
  - Expect: 包含六轴、叶子标签、父链和完整整数效果的事件被接受，缺失字段的新事件被拒绝

- [x] C2 验证无效画像不能持久化
  - Verifies: `elements/save.repository.md` / Section "Key Acceptance Cases" / Acceptance Case "无效标签引用不能入库"
  - Test action: modify
  - Command: `npm test -- tests/saves.test.ts tests/event-files.test.ts`
  - Expect: 越界轴、倒置区间、缺失标签引用、循环父链和不完整效果均不能写入

- [x] C3 验证存档完整性与复制持久化
  - Verifies: `elements/save.repository.md` / Section "Key Acceptance Cases" / Acceptance Case "缺失静态数据的存档被拒绝"
  - Test action: modify
  - Command: `npm test -- tests/saves.test.ts tests/creation.test.ts`
  - Expect: 缺失静态字段的存档读取与复制被明确拒绝且不改写文件，不触发任何模型调用

- [x] C4 验证世界摘要随版本保存且导入摘要使用派生规则
  - Verifies: `elements/world.versions.md` / Section "Business Logic"
  - Test action: modify
  - Command: `npm test -- tests/world.test.ts`
  - Expect: 开局和 ready 世界同时具有完整文本与归属正确的摘要

- [x] C5 验证离线回填输出可入库
  - Verifies: `elements/event.catalog.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `node scripts/prepare-event-profiles.ts --validate`
  - Expect: 既有目录全部通过画像、标签、效果与引用校验，未通过项不写入数据文件

### Task 2: 实现画像召回与两阶段 Jev 问题

**Goal**: 用确定性标签和数值召回限制候选规模，并将 Jev 请求改为首轮画像和第二轮精确裁决。

**Files**:
- Modify: `src/game/events.ts`
- Modify: `src/game/random.ts`
- Modify: `src/ai/questions.ts`
- Modify: `src/ai/jev.ts`
- Modify: `src/server/config.ts`
- Test: `tests/support/ai.ts`
- Test: `tests/support/round-fixtures.ts`
- Test: `tests/support/samples.ts`
- Test: `tests/llm.test.ts`
- Test: `tests/selection.test.ts`
- Test: `tests/jev-events.test.ts`
- Test: `tests/jev.test.ts`
- Test: `tests/prompts.test.ts`

**Sections**:
- 按 `elements/event.catalog.candidate-selection.md` / Section "Business Logic" 实现六轴距离、全标签覆盖优先、fallback 标记、随机同距和默认 K=32。
- 按 `elements/jev.judgment.md` / Section "Business Logic" 构造首轮完整历史与输入的处境、成功和失败画像请求，并在请求前检测实际体量。
- 按 `elements/jev.event-judgment.md` / Section "Business Logic" 仅为召回候选构造第二轮 Choice，包含自主 `no_event` 和玩家双侧 `no_match`。
- 删除逐候选前提、权重分组与能力贡献问题，以及其旧测试断言。

#### Checks

- [x] C1 验证全标签覆盖和数值补位顺序
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Key Acceptance Cases" / Acceptance Case "全覆盖优先于更近的部分覆盖"
  - Test action: modify
  - Command: `npm test -- tests/selection.test.ts`
  - Expect: 全覆盖事件先于更近的部分覆盖事件，候选不足 K 时才加入标记的 fallback

- [x] C2 验证玩家成功和失败两路独立召回
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Key Acceptance Cases" / Acceptance Case "玩家两侧分别检索"
  - Test action: modify
  - Command: `npm test -- tests/selection.test.ts tests/jev-events.test.ts`
  - Expect: 两侧使用各自结果画像、候选集和 `no_match` Choice，距离按两个画像距离的 RMS 计算

- [x] C3 验证 Jev 全量语境与体量失败边界
  - Verifies: `elements/jev.judgment.md` / Section "Key Acceptance Cases" / Acceptance Case "历史不会静默截断"
  - Test action: modify
  - Command: `npm test -- tests/jev.test.ts tests/prompts.test.ts`
  - Expect: 历史和历次输入不再截为最近若干条，超出服务能力时返回可重试错误

- [x] C4 验证第二轮候选和保底选项
  - Verifies: `elements/jev.event-judgment.md` / Section "Key Acceptance Cases" / Acceptance Case "自主轮 Choice 有明确无事件选项"
  - Test action: modify
  - Command: `npm test -- tests/jev-events.test.ts`
  - Expect: 自主轮 Choice 最多 K 个候选加 `no_event`，不生成全量权重、资格或贡献问题

- [x] C5 验证逐候选贡献机制已移除
  - Verifies: `elements/jev.judgment.md` / Section "Business Logic"
  - Test action: delete
  - Command: `! rg -n "candidateContributionQuestions|eventEligibilityQuestion|askCandidateWeights|contrib\\." src tests`
  - Expect: 运行时代码和测试不再引用逐候选贡献、资格或权重问题

### Task 3: 交付两阶段轮次、投骰与静态效果结算

**Goal**: 让轮次以首轮画像、程序召回和第二轮裁决推进，并在采用事件后一次性应用静态效果。

**Files**:
- Modify: `src/game/round.ts`
- Modify: `src/game/state.ts`
- Modify: `scripts/verify-providers.ts`
- Test: `tests/round.test.ts`
- Test: `tests/state.test.ts`
- Test: `tests/retry.test.ts`
- Test: `tests/substeps.test.ts`

**Sections**:
- 按 `elements/life.advance.md` / Section "Business Logic" 编排首轮、召回、第二轮、固定 P/R、骰中侧即时补全和 `no_event`。
- 按 `elements/fate.roll.md` / Section "Business Logic" 保持 P/R 在重试和补全中的确定性，且 P 不依赖事件匹配。
- 按 `elements/life.state.md` / Section "Business Logic" 从最终事件的静态整数效果一次性合成并钳制状态。
- 保持原有子步时间、年龄池、pending 与提交恢复边界，更新受影响的回归测试。

#### Checks

- [x] C1 验证玩家首轮固定 P 与双侧画像
  - Verifies: `elements/jev.judgment.md` / Section "Key Acceptance Cases" / Acceptance Case "玩家首轮同时得到 P 和双侧画像"
  - Test action: modify
  - Command: `npm test -- tests/round.test.ts tests/jev.test.ts`
  - Expect: 首轮返回 P 和双侧画像，第二轮匹配不改变已固定 P

- [x] C2 验证骰中侧才即时补全
  - Verifies: `elements/life.advance.md` / Section "Key Acceptance Cases" / Acceptance Case "骰中侧才即时补全"
  - Test action: modify
  - Command: `npm test -- tests/round.test.ts tests/retry.test.ts`
  - Expect: 双侧 `no_match` 时仅骰中侧调用补全，失败与重试不重算 P/R

- [x] C3 验证静态效果一次性结算
  - Verifies: `elements/life.state.md` / Section "Key Acceptance Cases" / Acceptance Case "事件效果只应用一次"
  - Test action: modify
  - Command: `npm test -- tests/state.test.ts tests/round.test.ts`
  - Expect: 采用事件的完整整数效果各维度一次结算并钳制，不读取贡献答案

- [x] C4 验证自主平淡时间
  - Verifies: `elements/event.catalog.md` / Section "Key Acceptance Cases" / Acceptance Case "自主轮允许平淡时间"
  - Test action: modify
  - Command: `npm test -- tests/round.test.ts`
  - Expect: 第二轮 `no_event` 记录平淡时间且不生成事件或抽样替代事件

- [x] C5 验证多子步失败可恢复
  - Preserves: `.xirang/model/elements/life.advance.md` / Section "Business Logic"
  - Test action: reuse
  - Command: `npm test -- tests/substeps.test.ts tests/retry.test.ts`
  - Expect: 旧的子步时间与 pending 恢复行为保持，旧的贡献阶段字段不再存在

### Task 4: 固化生成、世界延后切换与存档边界

**Goal**: 让即时与衍生内容分别处理，世界摘要参与首轮且新世界只从下一子步生效。

**Files**:
- Modify: `src/ai/prompts.ts`
- Modify: `src/game/round.ts`
- Modify: `src/game/world.ts`
- Modify: `src/storage/saves.ts`
- Test: `tests/llm-routing.test.ts`
- Test: `tests/characters.test.ts`
- Test: `tests/world.test.ts`
- Test: `tests/world-routing.test.ts`
- Test: `tests/world-session.test.ts`

**Sections**:
- 按 `elements/story.generation.md` / Section "Business Logic" 生成完整静态衍生事件和世界摘要，并限制即时补全不进入目录。
- 按 `elements/world.versions.md` / Section "Business Logic" 将首轮限定为当前世界摘要、第二轮限定为当前完整世界，ready 选择延后至下一子步。
- 按 `elements/save.store.md` / Section "Business Logic" 保证静态工件跨重启恢复，失败结果不得部分写入。

#### Checks

- [x] C1 验证衍生事件的完整数据与即时边界
  - Verifies: `elements/story.generation.md` / Section "Key Acceptance Cases" / Acceptance Case "即时事件不污染目录"
  - Test action: modify
  - Command: `npm test -- tests/characters.test.ts tests/llm-routing.test.ts tests/prompts.test.ts`
  - Expect: 未授权的衍生事件、当前事件或新标签在程序边界失败并保留 pending，重试沿用原裁决；已选事件与第二轮结果进入生成语境；新增子标签不得使目录已用叶子失效

- [x] C2 验证第二轮使用完整当前世界
  - Verifies: `elements/jev.judgment.md` / Section "Key Acceptance Cases" / Acceptance Case "第二轮使用完整世界"
  - Test action: modify
  - Command: `npm test -- tests/world-routing.test.ts tests/prompts.test.ts`
  - Expect: 首轮只传当前世界摘要，第二轮传当前世界完整文本和候选条件

- [x] C3 验证世界采用延后到下一轮
  - Verifies: `elements/world.versions.md` / Section "Key Acceptance Cases" / Acceptance Case "切换不影响当前轮"
  - Test action: modify
  - Command: `npm test -- tests/world.test.ts tests/world-session.test.ts tests/world-routing.test.ts`
  - Expect: 当前轮始终使用原世界，ready 选择仅改变下一子步的当前世界

- [x] C4 验证生成工件重启后仍可使用
  - Verifies: `elements/save.store.md` / Section "Key Acceptance Cases" / Acceptance Case "静态工件跨重启保留"
  - Test action: modify
  - Command: `npm test -- tests/saves.test.ts tests/world.test.ts`
  - Expect: 重新载入后事件画像、标签、效果和世界摘要完整恢复

### Task 5: 收敛会话 API 与游玩界面输入

**Goal**: 将玩家意图和限制收敛到一段自然语言，并移除独立约束从 UI、API 到会话的传递。

**Files**:
- Modify: `src/web/Life.tsx`
- Modify: `src/web/api.ts`
- Modify: `src/server/app.ts`
- Modify: `src/shared/types.ts`
- Test: `tests/session.test.ts`
- Test: `tests/prompts.test.ts`
- Test: `tests/e2e/play.spec.ts`

**Sections**:
- 按 `elements/web.app.md` / Section "Business Logic" 和 `elements/web.play.presentation.md` / Section "Business Logic" 删除独立约束编辑与发送。
- 按 `elements/play.session.md` / Section "Business Logic" 拒绝独立约束字段，并只向轮次、Jev 和 LLM 传递同一段自然语言。
- 按 `elements/life.state.md` / Section "Edge Cases and Exception Handling" 保留旧记录展示兼容，不让历史约束影响新轮次。

#### Checks

- [x] C1 验证会话只接受单一玩家输入
  - Verifies: `elements/play.session.md` / Section "Key Acceptance Cases" / Acceptance Case "会话只透传单一输入"
  - Test action: modify
  - Command: `npm test -- tests/session.test.ts tests/prompts.test.ts`
  - Expect: 单一文本贯穿请求语境，携带独立约束字段的请求被拒绝

- [x] C2 验证界面只有一个新输入控件
  - Verifies: `elements/web.app.md` / Section "Key Acceptance Cases" / Acceptance Case "单一玩家输入控件"
  - Test action: modify
  - Command: `npm run test:e2e -- tests/e2e/play.spec.ts`
  - Expect: 玩家轮只有自然语言输入，界面不显示独立限制控件或标签操作

- [x] C3 验证旧历史不阻碍新输入
  - Verifies: `elements/web.play.presentation.md` / Section "Key Acceptance Cases" / Acceptance Case "历次输入与新输入均为单一文本"
  - Test action: modify
  - Command: `npm run test:e2e -- tests/e2e/load.spec.ts tests/e2e/play.spec.ts`
  - Expect: 旧约束文字仍可显示，新一轮只能提交单一文本

- [x] C4 验证独立约束实现已移除
  - Verifies: `elements/life.state.md` / Section "Key Acceptance Cases" / Acceptance Case "新输入没有独立约束"
  - Test action: delete
  - Command: `! rg -n "constraints" src/web src/server src/game/round.ts src/ai/questions.ts`
  - Expect: 新轮次链路不再包含独立约束字段或参数

### Task 6: 执行项目级回归与交付检查

**Goal**: 在完整变更完成后验证类型、单元、端到端与离线数据检查共同通过。

**Files**:
- Modify: `tests/automation.test.ts`
- Modify: `tests/commit-race.test.ts`
- Modify: `tests/sse-progress.test.ts`

**Sections**:
- 将受影响的自动推进、并发提交和进度测试更新到两阶段数据结构，不新增超出已定义 Contract 的行为。
- 汇总此前任务的命令，使类型检查、单元测试、浏览器测试和离线结构验证构成最终证据。

#### Checks

- [x] C1 验证服务与界面类型边界
  - Verifies: `elements/play.session.md` / Section "Business Logic"
  - Test action: modify
  - Command: `npm run typecheck && npm test -- tests/automation.test.ts tests/commit-race.test.ts tests/sse-progress.test.ts`
  - Expect: 两阶段 pending、静态画像和单一输入在并发及自动推进中均通过类型和回归测试

- [x] C2 验证完整项目回归
  - Verifies: `elements/life.advance.md` / Section "Business Logic"
  - Test action: reuse
  - Command: `timeout 1200 npm run test:e2e`
  - Expect: 类型检查、全部单元测试、端到端测试和离线工件校验均通过

## Required Corrections

- [x] [code_fix] R1 叶子标签校验 — `validateLeafLabels` 须拒绝仍有子标签的单个非叶子标签；在 saves/event-files/prompts 测试中补单个非叶子标签用例（Task 1 C2 / save.repository 画像工件的读写校验）
  - Verifies: `elements/save.repository.md` / Section "Key Acceptance Cases" / Acceptance Case "无效标签引用不能入库"
  - Test action: modify
  - Command: `npm test -- tests/saves.test.ts tests/event-files.test.ts tests/prompts.test.ts`
  - Expect: 单个仍有子标签的非叶子标签在导入、建局与衍生生成时被拒绝
- [x] [code_fix] R2 离线画像叶子化 — 修复校验后将 69 个使用非叶子标签的既有事件重新映射到叶子标签，重跑 `--validate`（Task 1 C5 / event.catalog 静态可复用事件语义）
  - Verifies: `elements/event.catalog.md` / Section "Key Acceptance Cases" / Acceptance Case "静态事件带完整语义"
  - Test action: one-time
  - Command: `node scripts/prepare-event-profiles.ts --validate`
  - Expect: 全部既有事件只引用叶子标签并通过校验
- [x] [code_fix] R3 生产召回同距随机 — `app.ts` 的 roundEnvironment 注入 `cryptoRandomSource()` 作为 `recallRandom`，补生产环境打散同距的测试（Task 2 C1 / event.catalog.candidate-selection 数值距离与补位）
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Business Logic"
  - Test action: add
  - Command: `npm test -- tests/world-routing.test.ts`
  - Expect: 服务环境多次推进时同距候选顺序不固定为目录顺序
- [x] [artifact_fix] R4 记账补登 — main.ts 删除 remake 天赋并入开局 Buff 候选（使候选恢复为 life.state 规定的 10 个，修复建局失败）并删除由此孤立的 `validateBuffDefinition`；Task 1 Files 补 `src/server/main.ts`、`src/game/branches.ts`、`scripts/e2e-server.ts`、`data/event-profiles.json`，Task 3 Files 补 `scripts/verify-providers.ts`（Task 1 C5 / life.state 出生开局状态）
  - Verifies: `elements/life.state.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `! rg -n "validateBuffDefinition" src scripts tests`
  - Expect: 开局 Buff 候选为规则配置的 10 个，孤立校验函数已删除，相关文件已登记
- [x] [artifact_fix] R5 候选召回元素层级还原 — delta 将 `event.catalog.candidate-selection` 由 `c4.code`/`event.catalog` 静默改为 `c4.component`/`game.service`，与 proposal「Modified Elements: None」及其代码级定义矛盾；还原 `kind: c4.code` 与 `parent: event.catalog` 并重跑 `xirang validate`（Task 2 C1 / event.catalog.candidate-selection 元素声明）
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 该元素差异只含 definition 与 title，kind 与 parent 与主模型一致
- [x] [artifact_fix] R6 会话与存档库契约保留 — `play.session` 与 `save.store` 的 MODIFIED 段落整体替换了基线正文，删去了共享读取/写入凭据、密钥排除、路径与伪造输入拒绝、断线语义、原子写入、分支隔离、明确格式错误与快照/pending 分离；在基线正文上补入单一输入与静态工件规则（Task 5 C1 / play.session、save.store Business Logic 与 Edge Cases）
  - Verifies: `elements/play.session.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 授权、密钥、路径、原子写入、分支隔离与格式错误承诺不再显示为删除
- [x] [artifact_fix] R7 无关验收案例保留 — 14 个元素的 MODIFIED Key Acceptance Cases 与 Edge Cases 整体替换，静默删除约 80 条与本次无关的验收案例或边界行；只删除与逐候选前提、权重、贡献、独立约束和当前事件生成路由绑定的条目，其余基线条目保留（Task 4 C3 / 全部 MODIFIED 元素的 Key Acceptance Cases 与 Edge Cases）
  - Verifies: `elements/world.versions.md` / Section "Key Acceptance Cases"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 剩余的 `- acceptance-case` 删除项只对应本次被取代的机制
- [x] [code_fix] R8 衍生事件路由携带候选证据 — R7 保留的 `jev.judgment`「生成路由问题携带候选证据」要求路由问题包含候选数量与原文样例及保守默认；`needsDerivedEvents` 原只含数量，补入样例与保守措辞（Task 2 C4 / jev.judgment 生成路由问题携带候选证据）
  - Verifies: `elements/jev.judgment.md` / Section "Key Acceptance Cases" / Acceptance Case "候选证据约束路由判断"
  - Test action: add
  - Command: `npm test -- tests/jev-events.test.ts`
  - Expect: 路由问题含召回数量、原文样例与“不应生成”的保守边界，无候选时明确告知
- [x] [code_fix] R9 删除死导入 — `scripts/verify-providers.ts` 重写后不再使用 `JevQuestion` 类型导入（Task 3 C1 / 清洁度）
  - Verifies: `elements/jev.judgment.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `npx tsc -p tsconfig.scripts.json --noEmit --noUnusedLocals`
  - Expect: 不再报告 verify-providers.ts 的未使用导入
- [x] [artifact_fix] R10 项目根契约同步 — `project.root` 仍要求按 Choice 权重从合格候选中选取、逐维 Jev 能力贡献；需人工确认后新增 MODIFIED delta，改为两阶段画像召回、`no_event` 与事件静态效果，并登记到 proposal Modified Specs（Task 2 C5 / project.root Business Logic 与 Key Acceptance Cases）
  - Verifies: `elements/project.root.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 项目根不再要求逐候选前提、权重选取或能力贡献判断
- [x] [artifact_fix] R11 生成路由子元素同步 — `jev.generation-routing` 仍要求含 `needsCurrentEventGeneration` 的三路由；新增 MODIFIED delta，改为两路由与骰中侧 `no_match` 触发即时补全（Task 2 C5 / jev.generation-routing Business Logic）
  - Verifies: `elements/jev.generation-routing.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 路由子元素与 `jev.judgment` 及实现一致
- [x] [artifact_fix] R12 生成调用路由子元素同步 — `story.generation.router` 仍有“当前事件生成必选”验收案例并以独立“玩家限制”表述；新增 MODIFIED delta，调用触发改为骰中侧 `no_match` 或 `needsDerivedEvents`，限制只来自单一文本（Task 4 C1 / story.generation.router Business Logic 与 Key Acceptance Cases）
  - Verifies: `elements/story.generation.router.md` / Section "Key Acceptance Cases"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 不再存在当前事件生成路由相关验收案例
- [x] [artifact_fix] R13 出生开局契约同步 — `project.root` 与 `web.app` 仍承诺 Seed/前置人生切片开局，和 `life.state` 及服务端仅支持 birth 的实现冲突；同步为出生创建与已提交恢复点分支，移除成年 Seed 和跳过童年的验收案例（超时 Review 预检 / Project Root 与 Web App）
  - Verifies: `elements/project.root.md` / Section "Business Logic"；`elements/web.app.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 变更元素不再承诺 Seed 或前置人生切片开局
- [x] [code_fix] R14 多标签画像 Noul — 首轮为每个叶子标签独立发起 Noul 判断，适用概率至少 0.5 时保留并完整传递给合取召回；经生产 TypeSafeJev 边界验证（Task 2 C1/C2）
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Business Logic" / 标签优先覆盖
  - Test action: modify
  - Command: `npm test -- tests/jev-events.test.ts`
  - Expect: 多个选定标签全部保留，非法标签仍明确失败
- [x] [code_fix] R15 存档写入叶子校验 — 静态事件校验始终执行叶子标签约束，同时允许旧兼容事件保留空标签；新增 SaveRepository 非叶子标签写入拒绝测试（Task 1 C2）
  - Verifies: `elements/save.repository.md` / Section "Business Logic"
  - Test action: modify
  - Command: `npm test -- tests/saves.test.ts tests/event-files.test.ts`
  - Expect: 新事件不能以非叶子标签写入，旧兼容事件仍可读取
- [x] [code_fix] R16 离线 LLM 准备阶段 — `prepare-event-profiles.ts` 增加根标签生成、画像批量生成与逐批校验的 `--generate-labels`、`--generate-profiles`、`--generate` 阶段，LLM 产物只先写入 `.tmp/event-profiles`（Task 1 C5）
  - Verifies: `elements/event.catalog.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `npm run typecheck && node scripts/prepare-event-profiles.ts --validate`
  - Expect: 脚本可编译，已交付数据仍通过完整校验；生成阶段失败不会写入最终 data 文件
- [x] [code_fix] R17 删除权重抽样残留 — 删除未使用的 `sampleIndex`，移除 round 测试中的 weights 夹具与断言（Task 2 C5）
  - Verifies: `elements/jev.judgment.md` / Section "Business Logic"
  - Test action: delete
  - Command: `! rg -n "sampleIndex|weights" src tests`
  - Expect: 运行时代码和测试不再包含旧权重抽样残留
- [x] [artifact_fix] R18 配置文件记账 — 将 `src/server/config.ts` 登记到 Task 1 Files，记录 `RECALL_K` 与 `MAX_REQUEST_CHARS` 的默认值和环境配置入口（Task 1 C1/C5）
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `npm run typecheck`
  - Expect: 配置入口与 RoundEnvironment 接线有明确任务归属
- [x] [code_fix] R19 多标签合取召回 — 多个适用标签同时保留并全部参与合取召回，缺失或非法答案明确失败（最新 Review / Task 2 C1/C2）
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Business Logic" / 标签优先覆盖
  - Test action: modify
  - Command: `npm test -- tests/jev-events.test.ts`
  - Expect: 多个标签均传入召回，非法标签仍拒绝
- [x] [code_fix] R20 写入边界叶子校验 — `validateStaticData` 始终执行叶子标签校验，同时兼容事件仍可使用空标签默认值（最新 Review / Task 1 C2）
  - Verifies: `elements/save.repository.md` / Section "Business Logic"
  - Test action: modify
  - Command: `npm test -- tests/saves.test.ts tests/event-files.test.ts`
  - Expect: SaveRepository 拒绝新非叶子事件标签并保持原文件
- [x] [code_fix] R21 离线 LLM 生成阶段 — 增加根标签、画像批量生成和逐批结构校验命令，最终 data 文件只由 `--commit` 写入（最新 Review / Task 1 C5）
  - Verifies: `elements/event.catalog.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `npm run typecheck && node scripts/prepare-event-profiles.ts --validate`
  - Expect: 脚本可编译，已有产物完整有效，生成失败不改最终数据
- [x] [code_fix] R22 权重机制残留清理 — 删除 `sampleIndex`（`src/game/random.ts`）和 round 测试 weights 夹具/路径（最新 Review / Task 2 C5）
  - Verifies: `elements/jev.judgment.md` / Section "Business Logic"
  - Test action: delete
  - Command: `! rg -n "sampleIndex|weights" src tests`
  - Expect: 无匹配
- [x] [artifact_fix] R23 canonical 模型改动归位 — 恢复未纳入变更范围的 `.xirang/model/elements/project.root.md`，Project Root 新语义仅由 change delta 声明（最新 Review / Semantic Model Alignment）
  - Verifies: `elements/project.root.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: canonical model 无工作区直接改动，delta 仍覆盖根契约变更
- [x] [artifact_fix] R24 文件尾与完整回归清理 — 删除 `src/ai/jev.ts` 文件尾空行，并在清理 4173 残留服务后重跑完整 e2e（最新 Review / Cleanliness）
  - Verifies: `elements/jev.judgment.md` / Section "Edge Cases and Exception Handling"
  - Test action: one-time
  - Command: `git diff --check && npm run test:e2e`
  - Expect: 无 whitespace 错误，14 个 e2e 全部通过
- [x] [artifact_fix] R25 Review 证据与文件归属同步 — 完整 e2e 使用 1200 秒预算完成 14/14；显式在 Task 2 归属 `src/server/config.ts`，并确认 Task 3/4/5 不再声明未修改文件（最新 Review）
  - Verifies: `elements/life.advance.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `timeout 1200 npm run test:e2e && git diff --check`
  - Expect: 14 个浏览器测试全部通过，任务文件归属与工作区变更一致

- [x] [code_fix] R26 固定事件生成语境 — 生成请求携带第二轮裁决结果、实际采用事件与已用叶子标签，并验证实际 LLM 请求载荷（重启 Review / Task 4 C1）
  - Verifies: `elements/story.generation.router.md` / Section "Business Logic"
  - Test action: modify
  - Command: `npm test -- --run tests/llm-routing.test.ts tests/prompts.test.ts`
  - Expect: 衍生生成请求包含已经固定的第二轮选择与实际采用事件语境，不重新判断
- [x] [artifact_fix] R27 标签增长政策闭合 — 禁止给目录已引用叶子新增子标签：生成解析阶段失败并保留 pending，事件导入执行同一校验（重启 Review / Task 4 C1）
  - Verifies: `elements/event.catalog.md` / Section "Business Logic"；`elements/story.generation.md` / Section "Business Logic"
  - Test action: modify
  - Command: `npm test -- --run tests/prompts.test.ts tests/saves.test.ts tests/retry.test.ts`
  - Expect: 生成和写入遵守同一授权的标签增长政策，既有事件不因未闭合规则永久阻塞提交
- [x] [artifact_fix] R28 候选职责语义同步 — candidate-selection 新增 Scope and Non-goals Delta：仅承担画像/标签/粗池召回与 fallback，不执行前提阈值、权重或补问（重启 Review / Task 2 C5）
  - Verifies: `elements/event.catalog.candidate-selection.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: 目标完整 Contract 的职责范围与画像召回及两阶段裁决一致，不再保留被移除机制
- [x] [artifact_fix] R29 分支开局语义同步 — life.branches 增加出生开局 Delta：仅出生配置创建新局，历史经恢复点复制，Seed 请求明确拒绝（重启 Review / R13）
  - Verifies: `elements/project.root.md` / Section "Business Logic"
  - Test action: one-time
  - Command: `xirang validate jev-situation-recall`
  - Expect: life.branches 与根契约的 birth-only 创建及恢复点复制边界一致，不再承诺成年 Seed 开局
