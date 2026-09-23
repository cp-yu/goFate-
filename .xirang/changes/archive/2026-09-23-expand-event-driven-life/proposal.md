## Why

当前版本将每轮叙事生成和部分世界内容生成当作常规路径，事件基础库过小，且候选事件只有相对 Choice 权重而没有独立的发生前提判断，导致年龄和处境不匹配的事件可能被选中；长时间推进也缺少真实进度反馈，玩家难以判断服务是否仍在处理。

本变更把 remake 的可复用内容适配为足量基础事件，由 Jev 控制候选可发生性、事件选择以及 LLM 是否介入，并将连续时间推进、真实 loading 和统一视觉界面落实为可验证的完整游玩闭环。

## What Changes

- 全量适配 remake 基础事件和部分天赋数值语义到 goFate! 的事件库、能力维度与 Buff，不引入 remake 的固定条件树和独立天赋运行系统。
- 将候选事件按 `0–8 岁观察期` 与 `9 岁以上可介入期`形成粗召回池；每条候选先由 Jev 独立判断发生前提，再使用 Choice 概率进行程序抽取。
- 由 Jev 独立判断当前事件生成、衍生事件生成和世界生成是否需要 LLM；没有生成路由时不调用 LLM，Jev 要求生成的本轮事件必选。
- 将单次推进拆为多个固定模拟颗粒度的子步，每个子步独立形成历史节点；单次推进时间必须是模拟颗粒度的整数倍。
- 通过 SSE 呈现子步和阶段进度；停止自动推进时完成当前子步后停止未开始子步。
- 统一开局、载入和游玩页面的 remake 风格视觉层，同时保留 goFate! 的服务端状态、分支、世界和事件操作。
- 补齐 Jev 与 LLM 提示词中的年龄、人物、关系、历史、世界、限制和固定检定结果上下文。

## Source Impact

### Behavior Source

#### New Specs

- None

#### Modified Specs

- `event.catalog`: 增加年龄池粗召回、独立发生前提判断、全局阈值过滤、零事件平淡记录及生成事件名额规则。
- `jev.judgment`: 增加候选事件独立 `Noul`、Choice 重归一化所需结果和三个 LLM 路由判断，并约束完整候选覆盖。
- `life.advance`: 增加模拟颗粒度与单次推进时间的分离、多子步提交、整除约束和子步停止边界。
- `life.state`: 增加多子步历史连续性、适配后的 Buff/能力输入和无 LLM 常规事件记录语义。
- `save.repository`: 增加每个已完成模拟子步作为独立恢复节点的持久化语义。
- `story.generation`: 增加由 Jev 路由、单次结构化事件生成调用和生成事件必选语义。
- `world.versions`: 增加由 Jev 路由世界生成，并保持后台世界生成与当前子步提交边界。
- `play.session`: 增加推进阶段与子步进度通知语义。
- `web.app`: 增加真实进度 loading、双时间配置、统一 remake 风格界面及新生成/平淡事件呈现。

### Architecture Source

#### Added Elements

- `c4.code`: 新增允许挂在 `c4.component` 下的 Code 细化 Kind。
- `event.catalog.remake-adapter`: remake 基础事件与 Buff 的受控转换细节。
- `event.catalog.candidate-selection`: 候选粗召回、前提过滤、Choice 重归一化和抽样细节。
- `jev.event-judgment`: 候选事件独立前提与 Choice 判断的细节。
- `jev.generation-routing`: Jev 控制三类 LLM 生成路由的细节。
- `life.advance.substeps`: 模拟颗粒度、多子步提交、停止和重试的细节。
- `story.generation.router`: 生成路由下的结构化事件、衍生内容和提示词细节。
- `web.play.presentation`: goFate! 游玩呈现的组件边界。
- `web.play.progress`: SSE 阶段进度与 loading 呈现细节。

#### Modified Elements

- `c4.component`: 允许 `c4.code` 作为组件内部的下一层细化。
- `web.app`: 由新增的游玩呈现组件承接 remake 风格与 goFate! 状态适配。

#### Removed Elements

- None

#### Architecture Relations

- 新增 Element 的父子 refinement：Code Elements 细化 `event.catalog`、`jev.judgment`、`life.advance` 和 `story.generation`；`web.play.presentation` 细化 `web.app`，`web.play.progress` 细化 `web.play.presentation`。
- 不新增跨 Element 的 `reads`、`uses` 或 `writes` Relationship；既有组件协作关系保持不变。

## Impact

- 受影响代码：`src/game/events.ts`、`src/game/round.ts`、`src/game/state.ts`、`src/game/creation.ts`、`src/ai/questions.ts`、`src/ai/prompts.ts`、`src/ai/ports.ts`、`src/server/app.ts`、`src/server/sse.ts`、`src/shared/types.ts`、`src/shared/schema.ts`、`src/web/*`。
- 新增或调整数据：remake 事件全量转换结果、年龄粗召回池、事件来源映射、全局事件可发生性阈值、双时间配置、推进进度事件。
- 新增转换与验证工具：使用 `bigmodel/glm-5.3-flash` 辅助事件/天赋适配，保留 MIT 来源和转换证据。
- 依赖保持：React + Vite + TypeScript、Node.js + TypeScript、JSON 存档、HTTP + SSE、Jev + LLM；不引入数据库、账号系统或独立服务。
- 测试影响：扩展 Vitest 单元/服务测试与 Playwright 端到端测试，并增加转换、真实 Jev 阈值和真实 LLM 的一次性验证。
