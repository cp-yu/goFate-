## Why

旧版 goFate! 一次性铺开了世界版本、多子步时间粒度、存档分支等过多能力，导致迟迟做不出来。本次从空的 Semantic Model 重新建立一个可玩的 demo：做成人生模拟器的进阶版，快节奏，一局约 10 分钟。玩家大部分时间在看，偶尔“推一把”，用规则和骰子与酒馆式的自由对话拉开差距。

## What Changes

- 建立新的语义模型：根元素 `project.root` 下分为界面层 `play.web`、玩法层 `gameplay`、基础层 `foundation` 三部分，新增元素类型 `layer`、`capability`，以及 5 种关系类型。
- 开局：随机给出 10 个天赋，选 3 个；按 remake 方式分配属性；5 项性格在 -5～5 之间分配点数，总和不超过开局随机上限 X。
- 逐年推进：一年一轮，可自动播放或手动推进。没推的年份由 Jev 判断候选事件是否合理，再按权重抽一件；9 岁起可以推一把，成功率由公式算出，掷骰子定成败；事件库里没有合适的事件时，由 LLM 写新事件；推一把留下的命运方向在之后 5 年内影响抽取。
- 一局结束（死亡或到达 100 岁）后，给出 remake 式的打分评级，以及 LLM 写的称号和总结。
- 外部服务（Jev、LLM）通过接口元素抽象，统一失败处理：重试后仍失败就暂停，不降级。每一轮作为原子整体提交，随机结果由“本局种子 + 年龄”决定。
- 网页游玩，可在局域网访问；每局人生有独立链接，刷新后能接着玩。
- 不在本次范围：可配置时间粒度、存档分支（只预留接口）；动态世界生成、多人玩法、分享图、没推的年份由 Jev 判断是否需要 LLM、候选召回优化（均为后续 TODO）；心想事成度不做。

## Source Impact

### Behavior Source

#### New Specs

- `play.web`：开局页、游玩页、总结页；自动/手动推进；输入暂停；成功率组成展示；流式文字；错误暂停与重试；人生链接与续玩。
- `gameplay`：玩法层边界与依赖规则。
- `foundation`：基础层边界与依赖规则。
- `character.creation`：种子、天赋 10 选 3、属性分配、性格点数与上限 X。
- `life.advance`：一年一轮、没推年份的判断与加权抽取、命运方向、原子提交与种子重放、死亡与 100 岁上限、结束时触发总结。
- `push.resolution`：9 岁起的推一把、成功率公式、骰子、成功/失败事件匹配、转交 LLM 撰写。
- `event.catalog`：remake 事件与天赋数据、前置条件、分层与按年龄权重、属性影响、候选集形成（最多 50 条）。
- `story.writing`：按既定成败由 LLM 写新事件，由 Jev 判定属性档位与是否死亡。
- `life.summary`：打分评级、称号与总结、推一把记录、总结重试。
- `judge.port`：类型化判断接口（Choice/Noul/Score，带概率）。
- `writer.port`：流式文字撰写接口。
- `call.failure`：外部调用的重试、超时与最终失败报告。
- `life.save`：一局完整记录的持久化、原子提交与按 ID 读取；预留分支接口。

#### Modified Specs

- `project.root`：新增整体定位与全局承诺（一局流程、等待目标、密钥只在服务端、局域网访问、各访问者独立人生）。

### Architecture Source

#### Added Elements

- `play.web`：界面层，玩家的唯一入口。
- `gameplay`：玩法层分组。
- `foundation`：基础层分组。
- `character.creation`、`life.advance`、`push.resolution`、`event.catalog`、`story.writing`、`life.summary`：玩法层职责元素。
- `judge.port`、`writer.port`、`call.failure`、`life.save`：基础层职责元素。

#### Modified Elements

None

#### Removed Elements

None

#### Architecture Relations

- 元素类型 `project` 改为必须有契约（business-specification），子级为 `layer`、`capability`；新增 `layer`、`capability`。`element`、`perspective` 保留不变。
- 新增关系类型 `uses`、`reads`、`writes`、`triggers`、`governed-by`。依赖只能从上层指向下层，或者在同一层内部。
- 界面层使用开局、推进、总结三个玩法元素；推进与裁定使用事件库和判断接口；叙事与总结使用撰写接口；开局、推进、总结读写人生存档；推进在人生结束时触发总结；两个外部接口都遵守调用失败处理的规则。

## Impact

- 代码：从空仓库新建 Node 22 + TypeScript 服务端、React + Vite 网页、Vitest 与 Playwright 测试。
- 依赖：`@typesafe-ai/sdk`（Jev）、OpenAI Chat Completions 兼容端点（LLM）。
- 数据：从 VickScarlet/remake 上游（MIT）导入事件、天赋、年龄事件池（含权重与分层）以及属性影响；人生存档为 `SAVE_DIR` 下每局一个 JSON 文件。
- 运维：密钥通过服务端环境变量配置；默认只监听本机，开放局域网访问需设置 `HOST`。
