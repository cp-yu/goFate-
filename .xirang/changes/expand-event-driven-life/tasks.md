### Task 1: 转换全量基础事件与 Buff 数据

**Goal**: 将 remake 的事件和天赋内容转换为可追溯、可校验的 goFate! 基础数据，并建立两个年龄粗召回池；不把 remake 固定效果和条件树直接带入运行时。

**Files**:
- Create: `scripts/convert-remake-data.ts`
- Create: `data/remake-source/`
- Create: `data/remake-events.json`
- Create: `data/remake-buffs.json`
- Create: `data/remake-event-pools.json`
- Create: `data/remake-conflicts.json`（转换脚本续跑缓存，工具生成产物）
- Create: `data/THIRD_PARTY_NOTICES.md`
- Modify: `package.json`
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `data/sample-rules.json`
- Modify: `src/server/main.ts`
- Test: `tests/remake-data.test.ts`

**Requirements**:
- 全量转换 remake `event.xlsx` 的有效事件，保留原始 ID、来源映射、冲突标记和两个年龄池归属。
- 将 remake 天赋语义适配为 goFate! Buff/能力维度，不新增独立天赋运行系统。
- 事件转换结果通过 schema、唯一 ID、池归属和来源完整性校验。
- 保留 MIT 版权及第三方来源说明，运行时不执行 remake 固定 effect、`include`、`exclude` 或 branch 条件树。

#### Checks

- [x] C1 验证 remake 事件全量转换和来源追踪
  - Verifies: `elements/event.catalog.remake-adapter.md` / Requirement "全量内容转换与来源追踪" / Scenario "转换覆盖和 ID 可追溯"
  - Test action: add
  - Command: `npm test -- --run tests/remake-data.test.ts`
  - Expect: 源事件全部有唯一目标 ID、来源引用和 `child-observation`/`intervention` 池归属；重复 ID、漏归属或无效文本使测试失败。

- [x] C2 验证转换不携带 remake 固定效果树
  - Verifies: `elements/event.catalog.remake-adapter.md` / Requirement "全量内容转换与来源追踪" / Scenario "转换不携带固定效果树"
  - Test action: add
  - Command: `npm test -- --run tests/remake-data.test.ts`
  - Expect: 转换结果不执行源 effect、`include`、`exclude` 或 branch；Buff 映射只落入现有 Buff/能力语义。

- [x] C27 验证按请求起始年龄锁定候选池
  - Verifies: `elements/event.catalog.md` / Requirement "候选事件前提与年龄粗召回" / Scenario "起始年龄锁定候选池"
  - Test action: add
  - Command: `npm test -- --run tests/selection.test.ts tests/substeps.test.ts`
  - Expect: 5 岁起始的多次请求内全部子步使用儿童池；9 岁以上专属事件在请求内不可召回；新建请求按新起始年龄选池。

- [x] C3 一次性校验来源许可证与转换覆盖
  - Verifies: `elements/event.catalog.remake-adapter.md` / Requirement "全量内容转换与来源追踪" / Scenario "转换覆盖和 ID 可追溯"
  - Test action: one-time
  - Command: `npm run convert:remake -- --verify && test -s data/THIRD_PARTY_NOTICES.md`
  - Expect: 转换命令报告源数据、目标事件、目标 Buff 和年龄池数量；MIT 声明存在，转换证据可归档。

### Task 2: 扩展 Jev 事件判断与 LLM 路由

**Goal**: 让 Jev 在同一已知上下文中分别判断事件前提、事件相对权重和三类 LLM 生成路由，并保持类型化答案边界。

**Files**:
- Modify: `src/ai/ports.ts`
- Modify: `src/ai/questions.ts`
- Modify: `src/ai/jev.ts`
- Modify: `src/game/round.ts`
- Modify: `src/shared/types.ts`
- Modify: `tests/support/ai.ts`
- Test: `tests/jev.test.ts`
- Test: `tests/jev-events.test.ts`

**Requirements**:
- 每个候选构造独立的发生前提 `Noul`，同时提供“接下来会发生什么事件”的 Choice。
- Jev 上下文包含实际年龄、模拟时间、主角状态、人物关系、历史、世界和候选原文。
- Choice、前提 Noul、行动 P、贡献 Score 与 confidence 保持独立字段。
- 增加 `needsCurrentEventGeneration`、`needsDerivedEvents` 和 `needsWorldGeneration` 三个独立路由问题。
- 候选数量超过供应商容量时覆盖全部候选，不静默丢弃。

#### Checks

- [x] C4 验证事件问题包含完整年龄和人物上下文
  - Verifies: `elements/jev.event-judgment.md` / Requirement "候选事件问题覆盖完整上下文" / Scenario "儿童上下文排除成年事件"
  - Verifies: `elements/jev.event-judgment.md` / Requirement "候选事件问题覆盖完整上下文" / Scenario "事件权重不等于成功 P"
  - Test action: add
  - Command: `npm test -- --run tests/jev-events.test.ts`
  - Expect: 记录的 Jev questions 含起始年龄、时间颗粒度、主角状态、人物关系、历史、世界和候选 ID；事件权重与玩家 P 使用不同问题和字段。

- [x] C5 验证三个 LLM 路由可独立消费
  - Verifies: `elements/jev.generation-routing.md` / Requirement "三类生成路由独立可消费" / Scenario "路由结果控制调用"
  - Verifies: `elements/jev.generation-routing.md` / Requirement "三类生成路由独立可消费" / Scenario "三个路由均为假"
  - Test action: add
  - Command: `npm test -- --run tests/jev-events.test.ts`
  - Expect: 三个路由答案可分别为真或假；程序不会把世界路由当作当前事件路由，也不会因全否而调用 LLM。

- [x] C6 验证大候选集不被静默裁剪
  - Verifies: `elements/jev.judgment.md` / Requirement "判断依赖和候选覆盖" / Scenario "候选超限仍保持覆盖"
  - Test action: add
  - Command: `npm test -- --run tests/jev.test.ts tests/jev-events.test.ts`
  - Expect: 超过单次容量的候选通过分组/层级问题全部获得判断机会，并保留可解释的组合权重。

### Task 3: 实现前提过滤、重归一化与零事件记录

**Goal**: 将 Jev 的独立前提判断真正接入事件选择，修复儿童期不合理事件进入抽样池的问题，并支持生成路由未触发时的平淡记录。

**Files**:
- Modify: `src/game/events.ts`
- Modify: `src/game/round.ts`
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `data/sample-rules.json`
- Test: `tests/selection.test.ts`
- Test: `tests/round.test.ts`
- Test: `tests/characters.test.ts`
- Test: `tests/commit-race.test.ts`
- Test: `tests/event-files.test.ts`

**Requirements**:
- 使用全局 `eventEligibilityThreshold` 过滤 `noul < threshold` 的候选，等于阈值时保留。
- 对过滤后的候选重新归一化 Choice 概率并无放回抽样；合格项总权重为零时补问 Choice。
- 没有合格已有事件且没有当前生成事件时允许零事件，并记录平淡模板。
- 当前生成事件占一个必选名额；N 为零时提升为一；衍生事件不在本轮追加发生。

#### Checks

- [x] C7 验证不可能事件不能进入抽样池
  - Verifies: `elements/event.catalog.candidate-selection.md` / Requirement "先过滤前提再按权重抽样" / Scenario "不可能事件不能进入骰池"
  - Test action: add
  - Command: `npm test -- --run tests/selection.test.ts`
  - Expect: 低于阈值的高权重事件不会被抽中；等于阈值的事件保留；过滤不改变同轮无重复和冲突消解规则。

- [x] C8 验证合格候选零权重时补问 Choice
  - Verifies: `elements/event.catalog.candidate-selection.md` / Requirement "先过滤前提再按权重抽样" / Scenario "合格候选补问"
  - Test action: add
  - Command: `npm test -- --run tests/selection.test.ts tests/round.test.ts`
  - Expect: 补问只包含合格候选；不把不合格候选恢复进池，也不错误均匀化原始全池。

- [x] C9 验证零事件与生成事件名额
  - Verifies: `elements/event.catalog.md` / Requirement "本轮事件数量与冲突选择" / Scenario "生成事件占用零数量名额"
  - Verifies: `elements/event.catalog.md` / Requirement "候选选择与即时补全边界" / Scenario "无生成路由时直接记录事件"
  - Test action: add
  - Command: `npm test -- --run tests/round.test.ts`
  - Expect: 无合格事件时历史为“这是平淡的 {时间周期}，什么都没发生。”；Jev 要求当前生成且 N=0 时生成事件成为唯一必选事件。

### Task 4: 拆分模拟子步并持久化独立历史节点

**Goal**: 将模拟时间颗粒度和单次推进时间分离，按整数倍连续执行子步，每个完成子步形成独立节点，并实现中途失败和停止边界。

**Files**:
- Modify: `src/game/round.ts`
- Modify: `src/game/automation.ts`
- Modify: `src/server/app.ts`
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `src/game/events.ts`
- Modify: `data/sample-rules.json`
- Modify: `tests/support/round-fixtures.ts`
- Test: `tests/substeps.test.ts`
- Test: `tests/automation.test.ts`
- Test: `tests/saves.test.ts`

**Requirements**:
- 配置并校验独立的模拟颗粒度和单次推进时间，单次推进必须为正整数倍。
- 每个子步重新读取上一完成快照，独立运行 Jev、事件、生成和合成，并提交一个节点。
- 子步失败保留当前 pending 与固定结果，前面已完成节点保留，未开始子步不执行。
- 停止或断线完成当前子步后不启动后续子步，自动模式不自行恢复。

#### Checks

- [x] C10 验证整数倍配置和五子步历史
  - Verifies: `elements/life.advance.substeps.md` / Requirement "子步拆分与停止边界" / Scenario "整数倍拆分为节点"
  - Verifies: `elements/life.advance.md` / Requirement "模拟颗粒度与单次推进时间" / Scenario "五年请求形成五个一年节点"
  - Test action: add
  - Command: `npm test -- --run tests/substeps.test.ts`
  - Expect: 1 年×5 年形成五个连续完成节点；每个节点年龄、历史和状态来自前一节点。

- [x] C11 验证非整除请求拒绝
  - Verifies: `elements/life.advance.md` / Requirement "模拟颗粒度与单次推进时间" / Scenario "非整除请求先于推进被拒绝"
  - Test action: add
  - Command: `npm test -- --run tests/substeps.test.ts`
  - Expect: 3 年颗粒度与 5 年单次推进在创建 pending 前返回明确错误，不产生余数或补齐子步。

- [x] C12 验证中途失败和停止边界
  - Verifies: `elements/life.advance.md` / Requirement "轮次阶段与固定结果重试" / Scenario "中途失败保留已完成子步"
  - Verifies: `elements/life.advance.md` / Requirement "自动停止与等待的推进边界" / Scenario "多子步请求中途停止"
  - Verifies: `elements/save.repository.md` / Requirement "分支串行更新与完成提交" / Scenario "两个子步提交后第三个失败"
  - Test action: add
  - Command: `npm test -- --run tests/substeps.test.ts tests/automation.test.ts tests/saves.test.ts`
  - Expect: 已完成节点保留；失败子步可沿用固定 P/R 重试；停止后未开始子步不启动，重复提交不重复追加。

### Task 5: 按 Jev 路由实现事件生成与提示词上下文

**Goal**: 让当前事件、统一叙事、人物、状态效果和衍生事件只在 Jev 要求时通过一次 LLM 调用生成，并补齐年龄、人物和固定结果上下文。

**Files**:
- Modify: `src/ai/prompts.ts`
- Modify: `src/game/round.ts`
- Modify: `src/game/state.ts`
- Modify: `src/shared/types.ts`
- Test: `tests/prompts.test.ts`
- Test: `tests/llm-routing.test.ts`
- Test: `tests/retry.test.ts`

**Requirements**:
- 无生成路由时不调用 LLM，已有事件使用原文，零事件使用平淡模板。
- 当前事件生成、统一叙事、人物、效果和衍生事件由一次结构化调用返回；当前生成事件必选，衍生事件只进入后续候选。
- LLM 提示词包含实际年龄、时间范围、主角状态、人物关系、历史、世界、限制、已选事件和固定 P/R。
- 生成失败进入 pending，重试沿用已固定输入、事件和 P/R。

#### Checks

- [x] C13 验证无路由时不调用 LLM
  - Verifies: `elements/story.generation.md` / Requirement "受原意图与结果约束的内容创造" / Scenario "自主生成本轮事件"
  - Verifies: `elements/event.catalog.md` / Requirement "候选选择与即时补全边界" / Scenario "无生成路由时直接记录事件"
  - Test action: add
  - Command: `npm test -- --run tests/llm-routing.test.ts`
  - Expect: 三个路由均为假时 LLM 调用次数为零；已有事件原文或平淡模板进入完成记录。

- [x] C14 验证单次生成与必选/衍生边界
  - Verifies: `elements/story.generation.router.md` / Requirement "单次结构化生成携带完整语境" / Scenario "当前事件生成必选且衍生事件留后续"
  - Verifies: `elements/story.generation.md` / Requirement "受原意图与结果约束的内容创造" / Scenario "自主生成本轮事件"
  - Test action: add
  - Command: `npm test -- --run tests/llm-routing.test.ts tests/round.test.ts`
  - Expect: 当前事件占本子步名额并写入本轮，衍生事件只进入后续候选；同一子步事件相关内容只调用一次结构化生成。

- [x] C15 验证提示词年龄/关系/固定结果上下文
  - Verifies: `elements/story.generation.md` / Requirement "结构化生成输出与无副作用边界" / Scenario "年龄与关系约束生成"
  - Verifies: `elements/story.generation.router.md` / Requirement "单次结构化生成携带完整语境" / Scenario "生成失败沿用固定结果"
  - Test action: add
  - Command: `npm test -- --run tests/prompts.test.ts tests/retry.test.ts`
  - Expect: 5 岁上下文不缺少年龄和身份，提示词包含人物关系、历史、世界、限制及 P/R；生成失败后重试不重骰、不重抽已确定事件。

### Task 6: 将世界生成接入 Jev 路由

**Goal**: 让后台世界版本只在 Jev 要求时创建，并保持当前子步提交、ready 和后续采用边界。

**Files**:
- Modify: `src/server/app.ts`
- Modify: `src/game/world.ts`
- Modify: `src/ai/prompts.ts`
- Test: `tests/world-routing.test.ts`
- Test: `tests/world-session.test.ts`

**Requirements**:
- `needsWorldGeneration` 为假时普通提交不启动世界任务。
- 为真时只在当前子步成功提交后启动后台任务，并保留分支、来源节点和 ownerSession 归属。
- ready 不自动进入，后续子步最多采用一个 ready 世界，未采用版本继续保留。
- 取消、迟到结果、断线和跨分支隔离沿用既有行为。

#### Checks

- [x] C16 验证世界路由关闭时不启动任务
  - Verifies: `elements/world.versions.md` / Requirement "完整世界准备与推进时采用" / Scenario "普通提交不必生成世界"
  - Test action: add
  - Command: `npm test -- --run tests/world-routing.test.ts`
  - Expect: 普通提交后生成任务数量为零，当前世界不变。

- [x] C17 验证世界路由开启后的后台边界
  - Verifies: `elements/world.versions.md` / Requirement "完整世界准备与推进时采用" / Scenario "Jev 要求世界生成但完成不等于进入"
  - Preserves: `.xirang/model/elements/world.versions.md` / Requirement "版本集合与任务因果归属" / Scenario "本轮期间又有版本 ready"
  - Test action: add
  - Command: `npm test -- --run tests/world-routing.test.ts tests/world-session.test.ts`
  - Expect: 子步提交后才启动世界任务；ready 不自动切换，后续子步至多采用一个，未采用版本和任务归属不丢失。

### Task 7: 发送真实推进阶段与子步 SSE 通知

**Goal**: 扩展服务端状态通知，使长时间 Jev/LLM 处理可以被浏览器真实展示，并保持通知丢失后的安全恢复。

**Files**:
- Modify: `src/server/sse.ts`
- Modify: `src/server/app.ts`
- Modify: `src/game/round.ts`
- Modify: `src/game/automation.ts`
- Test: `tests/sse-progress.test.ts`
- Test: `tests/session.test.ts`

**Requirements**:
- 服务端发送请求 ID、当前子步序号、总子步数、阶段、提交和错误等真实进度。
- SSE 只作通知，不改变存档和推进命令语义；通知丢失时可读取服务端状态恢复。
- 断线停止后续自动子步，但当前子步正常完成或进入 pending，后台世界任务不被普通断线取消。

#### Checks

- [x] C18 验证真实阶段通知
  - Verifies: `elements/play.session.md` / Requirement "连接通知不替代游玩命令" / Scenario "通知丢失后读取真实进度"
  - Test action: add
  - Command: `npm test -- --run tests/sse-progress.test.ts`
  - Expect: 阶段顺序和子步序号与实际处理一致；通知不直接追加节点或触发第二次推进。

- [x] C19 验证断线收尾与后台任务边界
  - Verifies: `elements/play.session.md` / Requirement "连接通知不替代游玩命令" / Scenario "断线只停止后续子步"
  - Preserves: `.xirang/model/elements/world.versions.md` / Requirement "版本集合与任务因果归属" / Scenario "迟到与别人的任务不越界"
  - Test action: add
  - Command: `npm test -- --run tests/sse-progress.test.ts tests/session.test.ts tests/world-session.test.ts`
  - Expect: 当前子步只收尾一次，后续子步不启动，普通断线不取消独立世界任务，取消任务的迟到结果不落盘。

### Task 8: 适配 remake 风格并接入双时间配置与 loading

**Goal**: 统一开局、载入和游玩页面视觉，提供模拟颗粒度/单次推进时间配置，并呈现真实服务端阶段进度。

**Files**:
- Create: `src/web/components/ProgressOverlay.tsx`
- Create: `src/web/components/Timeline.tsx`
- Create: `src/web/third-party/remake-license.ts`
- Modify: `src/web/App.tsx`
- Modify: `src/web/Creation.tsx`
- Modify: `src/web/Load.tsx`
- Modify: `src/web/Life.tsx`
- Modify: `src/web/World.tsx`
- Modify: `src/web/api.ts`
- Modify: `src/web/styles.css`
- Modify: `scripts/e2e-server.ts`
- Modify: `playwright.config.ts`
- Test: `tests/e2e/play.spec.ts`
- Test: `tests/e2e/load.spec.ts`

**Requirements**:
- 开局、载入、游玩页统一使用 remake 风格的属性、时间线、日志、按钮、卡片和 loading 表现，并保留许可证说明。
- 页面分别配置模拟时间颗粒度和单次推进时间，只提交服务端接受的整数倍组合。
- 页面显示当前子步、总数和真实阶段，已完成子步立即进入历史，当前子步未提交前不显示为完成。
- 页面重连从服务端恢复，不触发重复推进或本地伪造结果。

#### Checks

- [x] C20 验证双时间配置和多节点页面行为
  - Verifies: `elements/web.app.md` / Requirement "游玩操作与服务端结果呈现" / Scenario "两项时间配置联动"
  - Verifies: `elements/web.play.presentation.md` / Requirement "统一视觉承接服务端人生状态" / Scenario "表现层不替代服务端结果"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/play.spec.ts`
  - Expect: 3 年颗粒度不能选择 5 年单次推进；合法配置产生对应数量历史节点，页面数据来自服务端。

- [x] C21 验证真实 loading 与已完成子步显示
  - Verifies: `elements/web.play.progress.md` / Requirement "真实阶段反馈与安全恢复" / Scenario "模型等待期间明确显示阶段"
  - Verifies: `elements/web.app.md` / Requirement "世界生成与游玩进度呈现" / Scenario "长模型调用期间显示真实阶段"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/play.spec.ts`
  - Expect: 模型处理期间显示实际子步和阶段；已完成节点可见，当前未提交子步不提前出现在历史。

- [x] C22 验证统一视觉入口与许可证记录
  - Verifies: `elements/web.play.presentation.md` / Requirement "统一视觉承接服务端人生状态" / Scenario "表现层不替代服务端结果"
  - Test action: one-time
  - Command: `test -s src/web/third-party/remake-license.ts && npm run test:e2e -- tests/e2e/load.spec.ts`
  - Expect: 开局、载入和游玩页使用统一视觉层，MIT 来源声明存在；E2E 只验证可观察行为，不锁定 remake 内部 hooks。

- [x] C23 验证重连恢复不重复推进
  - Verifies: `elements/web.play.progress.md` / Requirement "真实阶段反馈与安全恢复" / Scenario "断线恢复不重复推进"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/play.spec.ts`
  - Expect: 重连后历史与 pending 以服务端结果恢复，不增加额外节点或重复提交。

### Task 9: 完成全量回归与真实模型一次性验收

**Goal**: 在所有行为任务完成后验证语义制品、类型、构建、完整测试、转换覆盖和真实 Jev/LLM 生成边界。

**Files**:
- Modify: `scripts/verify-providers.ts`
- Modify: `README.md`
- Test: `tests/jev.test.ts`
- Test: `tests/llm.test.ts`
- Test: `tests/e2e/play.spec.ts`
- Test: `tests/e2e/world.spec.ts`

**Requirements**:
- 全部既有回归行为继续通过，历史、分支、世界、事件交换和重试不回归。
- 真实模型验收覆盖儿童/成年前提过滤、阈值边界、当前事件生成、衍生事件和世界生成。
- 供应商密钥不得进入测试输出或归档报告；验证报告去秘密后保存。
- Change 语义、Code 层 Delta 和任务结构通过 Xirang 确定性校验。

#### Checks

- [x] C24 全量单元与端到端回归
  - Verifies: `elements/life.advance.md` / Requirement "轮次阶段与固定结果重试" / Scenario "重试不重算确定结果"
  - Verifies: `elements/web.app.md` / Requirement "世界生成与游玩进度呈现" / Scenario "重连不重复提交"
  - Test action: reuse
  - Command: `npm test -- --run && npm run test:e2e`
  - Expect: 所有既有 Vitest 和 Playwright 用例，以及本变更新增用例全部通过。

- [x] C25 类型检查、构建和 Change 校验
  - Verifies: `elements/jev.judgment.md` / Requirement "判断依赖和候选覆盖" / Scenario "候选超限仍保持覆盖"
  - Test action: one-time
  - Command: `npm run typecheck && npm run build && xirang arch validate --change expand-event-driven-life --json && xirang validate --change expand-event-driven-life --json`
  - Expect: 类型检查、生产构建、Semantic Delta 校验和联合 Change 校验均成功，无错误。

- [x] C26 真实 Jev/LLM 与转换报告去秘密归档
  - Verifies: `elements/jev.judgment.md` / Requirement "类型化答案与各类概率分离" / Scenario "年龄和人物进入判断上下文"
  - Verifies: `elements/story.generation.md` / Requirement "结构化生成输出与无副作用边界" / Scenario "年龄与关系约束生成"
  - Test action: one-time
  - Command: `npm run verify:providers`
  - Expect: 真实模型通过代表性儿童/成年、不可能/罕见候选、当前事件/衍生事件/世界生成验证；输出报告不含 API key 或秘密值。

## Required Corrections

- 已完成 [code_fix] R1 remake 事件接入运行时事件目录 — main.ts 合并 remakeEvents 与 sample events 后传入 createApp，新增守护运行时目录规模的持久测试（C1 / 基础事件来源与转换边界）
- 已完成 [code_fix] R2 年龄粗召回池运行时化 — 按请求起始年龄选池并锁定整个请求，补选池 Check 与测试（候选事件前提与年龄粗召回 / 起始年龄锁定候选池）
- 已完成 [code_fix] R3 冲突标记合并 — 重跑 convert 默认模式合并缓存进 remake-events.json，测试断言非零冲突标记（C3 / Task 1 冲突标记条款）
- 已完成 [code_fix] R4 删除调试残留 tests/e2e/debug-birth.spec.ts 并重跑 test:e2e（C24 清洁度）
- 已完成 [artifact_fix] R5 记账补登：Task 8 Files 补 Modify: src/web/api.ts；Task 8/9 Files 补 scripts/e2e-server.ts 与 playwright.config.ts；Task 1 Files 补 package.json、data/remake-source/（C20 / C24 记账）
- 已完成 [code_fix] R6 Buff adjustments 运行时生效 — buildProtagonist 按既有能力维度应用 Buff 调整并夹紧上下限（开局资料形成可继续的状态）
