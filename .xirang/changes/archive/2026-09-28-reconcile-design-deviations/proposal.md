## Why

上一轮评审以 `docs/设计.md` 为基线，对语义模型与实现做了三方比对，得出 26 条偏离（A 类：设计明确而实现缺失或不符；B 类：设计未定项被实现代答；C 类：轻微项）。这些偏离若不处理，`docs/设计.md`、语义模型与代码三方将继续漂移。本变更执行已确认的逐项裁决：真缺陷修代码、实现已被语义模型正当化的选择回写文档、设计与模型都缺的补齐，使三方恢复一致。

## What Changes

- 修复真缺陷：世界生成底稿取初始世界而非当前节点世界；Jev 世界适用性判断截断世界文本至 120 字；自动推进写死默认时间颗粒度；SSE 缺自动推进状态与错误事件；存档列表缺来源/起始节点/当前年龄。
- Jev 判断合批改造：每子步合并为一次请求，候选发生前提、Choice、匹配、原意图 P、逐候选×逐维度能力贡献与 LLM 路由同批下发，程序按依赖消费；生成事件的效果沿用生成结果携带的数值，不再对已确定事件二次请求。
- **BREAKING**：第一版开局方式仅保留「从 0 创建（出生开局）」，移除服务端预置 Seed 开局面（API、数据、类型与界面入口）；前置人生切片导入整体延后。
- **BREAKING**：补齐开局与人物资料——主角与 NPC 增加 `gender`，NPC 增加能力、资产、性格资料；开局 Buff 从规则配置提供的 10 个候选中至多选择 3 个；心想事成度为 0–100 连续数值。旧存档不迁移。
- 补齐能力贡献判断依据（开局 Buff、心想事成度进入问题语义）与世界文本导入（创建时可选导入，成为本局首个生效版本）。
- 衍生事件保留相关人物、产生原因、适用条件与可能内容，不再只存文本与冲突键。
- 回写 `docs/设计.md`：时间颗粒度×整数倍多子步、世界生成触发路由、世界版本持久化边界、LLM 供应商、玩家文本作用域与候选池锁定、贡献合成机制、旧存档兼容口径。

## Source Impact

### Behavior Source

#### New Specs

- None

#### Modified Specs

- `life.state`: 开局构造仅支持出生配置并显式包含性别；开局 Buff 候选数量与至多可选数量成为规范承诺；心想事成度取值范围固定为 0–100；移除 Seed 延续与 remake 天赋适配开局语义。
- `character.cast`: 人物资料字段显式枚举（性别、年龄、能力、资产、性格），NPC 资料按同一字段集维护。
- `jev.judgment`: 判断上下文显式包含开局 Buff 与心想事成度；能力贡献判断以逐候选条件化问题随主批下发，程序按被采用事件取用。
- `life.advance`: 自动模式必须使用玩家配置的模拟颗粒度；能力贡献判断失败归入初始判断失败（不产骰），投骰后失败仅指生成或状态合成。
- `event.catalog`: 衍生事件保留相关人物、产生原因、适用条件与可能内容，并明确当前人生内复用边界。
- `world.versions`: 创建时导入的世界文本成为本局首个生效版本，未导入时使用默认世界文本。

### Architecture Source

#### Added Elements

- None

#### Modified Elements

- `character.cast`: Definition 的包含枚举显式加入性别，与人物资料字段承诺保持一致。

#### Removed Elements

- None

#### Architecture Relations

- None

## Impact

- 模型：`character.cast` Definition 声明级修订（包含枚举加性别），其余均为 Contract 层修订。
- 代码：`src/server/app.ts`（世界底稿、创建入口、auto 请求、存档列表）、`src/ai/questions.ts`（世界文本、P 依据、逐候选贡献问题）、`src/game/round.ts`（单批合并与阶段机）、`src/game/automation.ts`、`src/game/creation.ts`、`src/game/state.ts`、`src/game/events.ts`、`src/game/characters.ts`、`src/shared/types.ts`、`src/shared/schema.ts`、`src/web/api.ts` 与 Web 界面（开局表单、Buff 选择、导入入口、存档列表列）、`verify-providers.ts`。
- 数据：存档结构新增 `gender` 与 NPC 资料字段、衍生事件字段，**BREAKING** 不迁移；`data/sample-seed.json` 与 Seed 配置移除。
- 接口：创建接口移除 `mode: 'seed'`；新增世界文本导入；自动推进开启请求携带颗粒度；SSE 新增自动推进状态与错误事件。
- 文档：`docs/设计.md` §3.1/3.2/4.2/5.2/6.2/8.4/11.1/11.4/13.x/16.1 按已裁决口径回写。
- 测试：`tests/` 下 round、selection、jev-events、retry、sse-progress、world、automation、creation、session、world-routing、world-session 等套件修改；新增世界导入持久测试；C2 样例文案属一次性核验。
