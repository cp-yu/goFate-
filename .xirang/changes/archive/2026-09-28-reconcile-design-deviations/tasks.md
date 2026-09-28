### Task 1: 世界生成底稿与世界文本完整判断

**Goal**: 修复 A1/A2——世界生成以当前提交节点的世界为底稿，Jev 世界适用性判断接收完整世界文本。

**Files**:
- Modify: `src/server/app.ts`
- Modify: `src/ai/questions.ts`
- Modify: `src/game/world.ts`
- Test: `tests/world.test.ts`
- Test: `tests/jev.test.ts`

**Requirements**:
- 世界生成 prompt 的 `previousWorld` SHALL 取当前提交节点 `worldVersionId` 对应文本，不得取 `nodes[0]`（Contract: `.xirang/model/elements/world.versions.md` / Requirement "完整世界准备与推进时采用"）。
- `worldQuestion` 的 criteria SHALL 携带完整世界文本，移除 `slice(0, 120)` 截断；超容量按 `jev.judgment` 容量语义明确失败而非丢弃。

#### Checks

- [x] C1 Verify 世界生成底稿归属当前节点
  - Preserves: `.xirang/model/elements/world.versions.md` / Requirement "完整世界准备与推进时采用" / Scenario "Jev 要求世界生成但完成不等于进入"
  - Command: `npx vitest run tests/world.test.ts`
  - Expect: 触发世界生成时 prompt 底稿文本等于当前提交节点世界版本文本，而非起始节点文本
- [x] C2 Verify 世界文本不截断进入判断
  - Preserves: `.xirang/model/elements/jev.judgment.md` / Requirement "类型化答案与各类概率分离" / Scenario "年龄和人物进入判断上下文"
  - Command: `npx vitest run tests/jev.test.ts tests/world.test.ts`
  - Expect: `worldQuestion` criteria 为完整文本（超过 120 字仍完整），无 `slice` 截断

### Task 2: 自动推进颗粒度与 SSE 状态/错误事件

**Goal**: 修复 A11/A12——自动推进使用玩家所选颗粒度；SSE 补齐自动推进状态与错误事件。

**Files**:
- Modify: `src/server/app.ts`
- Modify: `src/server/sse.ts`
- Modify: `src/game/automation.ts`
- Modify: `src/web/api.ts`
- Modify: `src/web/Life.tsx`
- Modify: `src/web/World.tsx`
- Test: `tests/automation.test.ts`
- Test: `tests/sse-progress.test.ts`

**Requirements**:
- 自动推进开启请求 SHALL 携带玩家所选 `timespanId` 并校验合法性，删除 `timespans[0]` 兜底；自动子步按该颗粒度执行。
- SSE SHALL 通知自动推进状态（开启/停止）与错误事件，含真实子步序号、子步总数、进行中阶段与错误信息；界面呈现对应状态。

#### Checks

- [x] C3 Verify 自动推进采用玩家颗粒度
  - Verifies: `elements/life.advance.md` / Requirement "自动停止与等待的推进边界" / Scenario "自动推进采用玩家颗粒度"
  - Command: `npx vitest run tests/automation.test.ts`
  - Expect: 以非默认颗粒度开启自动推进后，自动子步按该颗粒度拆分执行，无默认档回退
- [x] C4 Verify SSE 状态与错误事件
  - Preserves: `.xirang/model/elements/play.session.md` / Requirement "连接通知不替代游玩命令" / Scenario "通知丢失后读取真实进度"
  - Command: `npx vitest run tests/sse-progress.test.ts`
  - Expect: 自动推进开启/停止与子步失败时客户端收到对应状态/错误事件，字段含子步序号、总数与阶段

### Task 3: Jev 单批合并与贡献前移

**Goal**: 修复 A10/A4——每子步一次 `jev.ask` 携带全部类型化问题，贡献按被采用事件取用；P 依据接通开局 Buff 与心想事成度。

**Files**:
- Modify: `src/game/round.ts`
- Modify: `src/ai/questions.ts`
- Modify: `tests/support/round-fixtures.ts`
- Modify: `tests/support/samples.ts`
- Test: `tests/round.test.ts`
- Test: `tests/selection.test.ts`
- Test: `tests/saves.test.ts`
- Test: `tests/jev-events.test.ts`
- Test: `tests/retry.test.ts`

**Requirements**:
- 每子步 SHALL 以一次 `jev.ask` 下发：候选前提 Noul、Choice、匹配×2、原意图 P、逐候选×逐维度贡献、LLM 路由；程序先按 Noul 过滤再消费 Choice，按被采用事件取用贡献答案（Contract: `elements/jev.judgment.md` / Requirement "判断依赖和候选覆盖"）。
- 生成事件不发起贡献提问，效果沿用生成结果携带的 `llmEffects`；贡献答案缺失或非法按初始判断失败处理，不产骰（Contract: `elements/life.advance.md` / Requirement "轮次阶段与固定结果重试"）。
- 原意图 P 的问题上下文 SHALL 显式包含开局 Buff 与心想事成度。
- 供应商容量不足时保持候选覆盖、明确失败；应急退化路径（判断/选择双批）仅作容量开关，非默认。

#### Checks

- [x] C5 Verify 单批下发与依赖消费
  - Verifies: `elements/jev.judgment.md` / Requirement "判断依赖和候选覆盖" / Scenario "同批判断由程序按依赖消费" Scenario "被采用事件的贡献按候选取用"
  - Command: `npx vitest run tests/round.test.ts tests/selection.test.ts`
  - Expect: 一个子步仅发生一次 Jev 请求且包含全部问题组；状态合成使用被采用候选的贡献答案
- [x] C6 Verify 生成事件不经贡献提问
  - Verifies: `elements/jev.judgment.md` / Requirement "判断依赖和候选覆盖" / Scenario "生成事件效果不经贡献提问"
  - Command: `npx vitest run tests/jev-events.test.ts`
  - Expect: 被采用事件为 LLM 生成时无该事件贡献问题，效果来自生成携带数值，且无重复计入
- [x] C7 Verify 贡献失败不产骰
  - Verifies: `elements/life.advance.md` / Requirement "轮次阶段与固定结果重试" / Scenario "贡献判断失败不产骰"
  - Command: `npx vitest run tests/retry.test.ts`
  - Expect: 贡献答案缺失时子步以判断失败进入待重试，无骰值产生，重试复用已固定结果
- [x] C8 Verify P 依据接通 Buff 与心想事成度
  - Verifies: `elements/jev.judgment.md` / Requirement "类型化答案与各类概率分离" / Scenario "开局 Buff 与心想事成度进入判断上下文"
  - Command: `npx vitest run tests/round.test.ts tests/jev.test.ts`
  - Expect: P 判断上下文包含开局 Buff 与心想事成度字段

### Task 4: 开局资料补齐与 Seed 开局下线

**Goal**: 落实 A3/A5/A7——出生配置与人物资料补性别与 NPC 资料，Buff 10 选 3，仅保留出生开局并移除 Seed 开局面。

**Files**:
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `src/game/creation.ts`
- Modify: `src/game/state.ts`
- Modify: `src/game/characters.ts`
- Modify: `src/ai/prompts.ts`
- Modify: `src/server/app.ts`
- Modify: `src/server/main.ts`
- Modify: `data/sample-rules.json`
- Modify: `scripts/e2e-server.ts`
- Modify: `package.json`
- Create: `tsconfig.scripts.json`
- Modify: `src/web/api.ts`
- Modify: `src/web/Creation.tsx`
- Delete: `data/sample-seed.json`
- Test: `tests/creation.test.ts`
- Modify: `tests/substeps.test.ts`
- Modify: `tests/support/samples.ts`
- Modify: `tests/support/round-fixtures.ts`
- Test: `tests/session.test.ts`
- Test: `tests/characters.test.ts`
- Test: `tests/world-routing.test.ts`
- Test: `tests/world-session.test.ts`
- Test: `tests/sse-progress.test.ts`
- Test: `tests/prompts.test.ts`

**Requirements**:
- `Character`/`Npc`/`BirthConfig` SHALL 增加 `gender`，`Npc` SHALL 具备能力、资产、性格资料；新人物生成提示词要求返回完整字段（Contract: `elements/character.cast.md` / Requirement "姓名唯一与人物按需演化"）。
- 创建校验 SHALL 固化开局 Buff 候选 10 个、至多选 3（候选清单以占位内容补足）与心想事成度 0–100 边界（Contract: `elements/life.state.md` / Requirement "开局资料形成可继续的状态"）。
- 移除 Seed 开局面：`mode: 'seed'`、`GET /api/seeds`、`SeedConfig`、seed 延续路径与前端选择页；创建接口仅接受出生配置。

#### Checks

- [x] C9 Verify 超量 Buff 选择被拒绝
  - Verifies: `elements/life.state.md` / Requirement "开局资料形成可继续的状态" / Scenario "超量 Buff 选择被拒绝"
  - Command: `npx vitest run tests/creation.test.ts`
  - Expect: 选择 4 个 Buff 的创建请求被拒绝并明确报告，状态不生成
- [x] C10 Verify 仅支持出生开局
  - Verifies: `elements/life.state.md` / Requirement "开局资料形成可继续的状态" / Scenario "仅支持出生开局"
  - Command: `npx vitest run tests/session.test.ts tests/world-routing.test.ts tests/world-session.test.ts tests/sse-progress.test.ts && grep -rn "SeedConfig\|mode.*seed" src/server src/game src/shared --include="*.ts" | grep -v "^Binary" || true`
  - Expect: seed 模式创建被拒绝；`SeedConfig` 与 seed 延续路径无残留引用
- [x] C11 Verify 新人物资料字段完整
  - Verifies: `elements/character.cast.md` / Requirement "姓名唯一与人物按需演化" / Scenario "新人物资料字段完整"
  - Command: `npx vitest run tests/characters.test.ts tests/prompts.test.ts`
  - Expect: 生成新人物携带性别、年龄、能力、资产与性格，缺失字段被拒绝或补全校验失败

- [x] C17 Verify 出生性别写入状态
  - Verifies: `elements/life.state.md` / Requirement "开局资料形成可继续的状态" / Scenario "出生性别写入状态"
  - Command: `npx vitest run tests/creation.test.ts`
  - Expect: 以性别创建后出生状态携带该性别

### Task 5: 世界文本导入

**Goal**: 落实 A6——创建时可选导入世界文本，成为本局第一个生效版本。

**Files**:
- Modify: `src/server/app.ts`
- Modify: `src/game/creation.ts`
- Modify: `src/game/state.ts`
- Modify: `src/web/api.ts`
- Modify: `src/web/Creation.tsx`
- Test: `tests/creation.test.ts`
- Test: `tests/world.test.ts`

**Requirements**:
- 创建请求 SHALL 接受可选世界文本，导入文本完整保存并作为本局第一个生效版本；未导入时使用默认世界文本（Contract: `elements/world.versions.md` / Requirement "开局世界与导入文本"）。
- 导入不触发世界生成任务，也不视为版本切换判断；界面提供导入入口。

#### Checks

- [x] C12 Verify 导入与默认世界口径
  - Verifies: `elements/world.versions.md` / Requirement "开局世界与导入文本" / Scenario "导入文本成为首个生效版本" Scenario "未导入时使用默认世界"
  - Command: `npx vitest run tests/creation.test.ts tests/world.test.ts`
  - Expect: 附带世界文本创建后起始节点使用该版本；未附带时使用默认世界文本

### Task 6: 衍生事件保留字段

**Goal**: 落实 A8——衍生事件保留相关人物、产生原因、适用条件与可能内容，并可在当前人生内复用。

**Files**:
- Modify: `src/shared/types.ts`
- Modify: `src/game/events.ts`
- Modify: `src/ai/prompts.ts`
- Modify: `src/game/state.ts`
- Test: `tests/state.test.ts`
- Test: `tests/llm-routing.test.ts`

**Requirements**:
- 衍生事件结构 SHALL 携带 `relatedCharacters`、`cause`、`conditions` 与可能内容字段；生成提示词要求返回，存储与召回消费这些字段（Contract: `elements/event.catalog.md` / Requirement "衍生事件保留与复用边界"）。
- 未被后续轮次选中落实的衍生事件不得写入任何已完成节点经历。

#### Checks

- [x] C13 Verify 衍生事件字段保留与复用
  - Verifies: `elements/event.catalog.md` / Requirement "衍生事件保留与复用边界" / Scenario "衍生事件字段随生成保留" Scenario "未落实衍生事件不入经历"
  - Command: `npx vitest run tests/state.test.ts tests/llm-routing.test.ts`
  - Expect: 生成衍生事件后保存条目含四类字段并可被后续轮召回；未落实事件不出现在完成节点经历中

### Task 7: 存档列表补列与核验脚本文案

**Goal**: 落实 C1/C2a——存档列表显示来源、起始节点、当前年龄；`verify-providers.ts` 样例文案更新。

**Files**:
- Modify: `src/server/app.ts`
- Modify: `src/web/api.ts`
- Modify: `src/web/Load.tsx`
- Modify: `src/storage/saves.ts`
- Modify: `scripts/verify-providers.ts`
- Test: `tests/session.test.ts`

**Requirements**:
- `GET /api/saves` SHALL 返回来源存档、起始节点与当前年龄，界面列表呈现（设计 §13.4 建议项）。
- `scripts/verify-providers.ts` 过时的「N 件事」样例字符串更新为现行口径。

#### Checks

- [x] C14 Verify 存档列表字段
  - Preserves: `.xirang/model/elements/save.store.md` / Requirement "恢复所需数据的完整保存" / Scenario "重新打开已保存人生"
  - Command: `npx vitest run tests/session.test.ts`
  - Expect: 存档列表条目包含来源存档、起始节点与当前年龄字段
- [x] C15 Verify 核验脚本文案（一次性）
  - Preserves: `.xirang/model/elements/jev.judgment.md` / Requirement "生成路由问题携带候选证据" / Scenario "候选证据约束路由判断"
  - Command: `grep -n "N 件事" scripts/verify-providers.ts || echo "clean"`
  - Expect: 无旧样例字符串残留（一次性核验，无持久测试）

### Task 8: 设计文档回写

**Goal**: 落实 B 类追认与 A7/A9/A13 口径——`docs/设计.md` 与裁决后的模型语义一致。

**Files**:
- Modify: `docs/设计.md`

**Requirements**:
- 按裁决回写：§3.1 仅出生开局；§3.2 心想事成度 0–100；§4.2/5.2 池锁定与玩家文本作用域、颗粒度×整数倍多子步；§6.2 单批贡献合成重写；§8.4/16.1 OpenAI 兼容 Chat Completions；§11.1 仅持久化 `ready`、`active` 隐含、无 history；§11.4 路由触发与重启不复活；§13.x BREAKING 不迁移。

#### Checks

- [x] C16 Verify 文档落定口径（一次性）
  - Preserves: `.xirang/model/elements/life.advance.md` / Requirement "模拟颗粒度与单次推进时间" / Scenario "五年请求形成五个一年节点"
  - Command: `grep -c "正整数倍\|needsWorldGeneration\|0–100\|仅支持从 0\|不迁移" docs/设计.md`
  - Expect: 各裁决口径在对应章节可检索到（一次性核验，无持久测试）

## Required Corrections（已完成，评审记录见 quality log）

- RESOLVED [code_fix] C7 场景无任何测试覆盖：补 retry.test.ts 用例（FakeJev 缺省 contrib.* 答案 → 判断阶段 RoundError、不落 r、重试重跑判断），完成后重新勾选 C7
- RESOLVED [code_fix] C13 GENERATION_SYSTEM 的 JSON 形状缺 derivedEvents 三字段（合规 LLM 必然解析失败）；且 recallByPool 池过滤使衍生事件在生产环境永远不可召回。修复提示词形状 + 召回纳入本人生衍生候选 + 补带 eventPools 的回归测试，完成后重新勾选 C13
- RESOLVED [code_fix] C10 scripts/e2e-server.ts 引用已删除的 validateSeedConfig/sample-seed.json/seeds 与 origin 'seed'；origin 类型联合仍含 'seed'（RestorePointInfo/recordTitle/RestorePointView）。改造为 birth 开局并收窄类型联合，完成后重新勾选 C10
- RESOLVED [code_fix] C14 Load.tsx 存档卡缺「起始节点」呈现：渲染 startNodeId
- RESOLVED [code_fix] C5 删除孤儿导出 contributionQuestions（src/ai/questions.ts）
