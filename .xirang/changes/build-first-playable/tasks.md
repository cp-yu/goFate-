### Task 1: 从浏览器创建人生并独立载入已提交快照

**Goal**: 建立最小可运行工程，让玩家通过浏览器创建出生角色或载入 Seed，查看共享存档并复制指定节点到独立副本；该闭环不依赖后续 AI 推进任务。

**Files**:
- Create: `package.json`
- Create: `package-lock.json`
- Create: `tsconfig.json`
- Create: `tsconfig.server.json`
- Create: `vite.config.ts`
- Create: `vitest.config.ts`
- Create: `playwright.config.ts`
- Create: `index.html`
- Create: `.env.example`
- Modify: `.gitignore`
- Create: `src/shared/types.ts`
- Create: `src/shared/schema.ts`
- Create: `src/game/state.ts`
- Create: `src/game/creation.ts`
- Create: `src/storage/saves.ts`
- Create: `src/server/config.ts`
- Create: `src/server/session.ts`
- Create: `src/server/app.ts`
- Create: `src/server/main.ts`
- Create: `src/web/main.tsx`
- Create: `src/web/App.tsx`
- Create: `src/web/api.ts`
- Create: `src/web/styles.css`
- Create: `src/web/Creation.tsx`
- Create: `src/web/Load.tsx`
- Create: `src/web/Life.tsx`
- Create: `data/sample-rules.json`
- Create: `data/sample-seed.json`
- Create: `data/sample-events.json`
- Test: `tests/support/fixtures.ts`
- Test: `tests/creation.test.ts`
- Test: `tests/saves.test.ts`
- Test: `tests/session.test.ts`
- Test: `tests/e2e/load.spec.ts`

**Requirements**:
- 实现设计中的单 npm 工程、Node.js / TypeScript / React / Vite 与共享 schema；样例规则声明实际量纲和参数，不把示例维度变成固定游戏框架。
- 复用正式 `project.root` 的角色创建、1～8 岁观察期和成年 Seed 语义，保留性格、Buff、心想事成度与初始历史，不增加独立天赋配置。
- 完成格式版本、完整节点快照、JSON 读取／同目录原子替换、共享列表和载入复制；只复制所选节点可达的已提交状态，未知格式明确报错。
- 创建服务器会话写入凭据并绑定副本；共享读取不授予他人写入权限，不暴露环境秘密，不允许任意路径访问。自动生成的运行文件和本地秘密必须被忽略。
- 本任务的 GREEN 使用静态多节点样例证明复制和隔离，不要求尚未实现的世界后台调度或推进；前后端、配置、schema 与行为测试同任务交付。

#### Checks

- [ ] C1 开局资料与前置人生从浏览器保存后可恢复
  - Verifies: `elements/project.root.md` / Requirement "本地浏览器游玩与共享读取" / Scenario "浏览器创建并载入人生"
  - Test action: add
  - Command: `npm test -- --run tests/creation.test.ts`
  - Expect: 出生开局保留性格、Buff、心想事成度并从观察期起步；成年 Seed 保留原年龄和履历，不调用 AI 重演童年；保存再读取后数据一致。输入格式非法时不产生损坏存档。

- [ ] C2 恢复点复制不带走未来或未提交数据
  - Verifies: `elements/project.root.md` / Requirement "选择回顾与人生分支隔离" / Scenario "恢复只继承当时的已提交内容" / Scenario "共享存档分别续写"
  - Test action: add
  - Command: `npm test -- --run tests/saves.test.ts`
  - Expect: 使用独立临时目录、多节点快照和不同世界／人物关系样例；最新点与历史点载入都创建新 ID，源文档保持不变，修改一副本不影响另一副本；历史点只含当时可达 ready 版本，不复制 pendingRound 或运行任务。模拟文件替换失败仍能读取旧完整 JSON。

- [ ] C3 共享只读与会话写入边界有效
  - Verifies: `elements/project.root.md` / Requirement "本地浏览器游玩与共享读取" / Scenario "可读源存档不授予其他副本写权限"
  - Test action: add
  - Command: `npm test -- --run tests/session.test.ts`
  - Expect: 两个会话都能读取源存档，各自创建副本；不持有对应凭据时不能写另一副本。伪造路径不能越出存档目录，响应不含注入测试环境中的密钥值。

- [ ] C4 浏览器只在载入入口选择恢复点
  - Verifies: `elements/project.root.md` / Requirement "选择回顾与人生分支隔离" / Scenario "游戏中不能跳转恢复点" / Scenario "共享存档分别续写"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/load.spec.ts`
  - Expect: 使用临时静态源存档启动服务，两个独立浏览器上下文从列表载入；进行中页面可以看历史但不能原地跳回，回到载入入口选择点后创建副本。断言用户可见状态和源文件未变化，不锁定组件树或 CSS 结构。

### Task 2: 手动推进一次完整人生并在失败后安全重试

**Goal**: 在 Task 1 GREEN 后交付一轮可玩的自主／介入流程，贯通 Jev、事件数量与冲突、投骰、即时补全、人物与衍生内容、JSON 提交及浏览器重试；本阶段使用当前完整世界，后台世界生成由后续任务增加。

**Files**:
- Modify: `package.json`
- Modify: `.env.example`
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `src/game/state.ts`
- Create: `src/game/time.ts`
- Create: `src/game/random.ts`
- Create: `src/game/events.ts`
- Create: `src/game/characters.ts`
- Create: `src/game/round.ts`
- Create: `src/ai/ports.ts`
- Create: `src/ai/jev.ts`
- Create: `src/ai/questions.ts`
- Create: `src/ai/llm.ts`
- Create: `src/ai/prompts.ts`
- Modify: `src/storage/saves.ts`
- Modify: `src/server/config.ts`
- Modify: `src/server/app.ts`
- Modify: `src/web/api.ts`
- Modify: `src/web/Life.tsx`
- Create: `src/web/Characters.tsx`
- Modify: `data/sample-rules.json`
- Modify: `data/sample-events.json`
- Test: `tests/support/ai.ts`
- Test: `tests/selection.test.ts`
- Test: `tests/jev.test.ts`
- Test: `tests/round.test.ts`
- Test: `tests/retry.test.ts`
- Test: `tests/characters.test.ts`
- Test: `tests/e2e/play.spec.ts`

**Requirements**:
- 同任务接通手动推进 UI、HTTP、真实 HTTP 模型适配器和 pending 提交；测试替身只在测试使用，不作为正式玩法降级。初始化 Jev 从 `type_safe_api` 读取，LLM 使用配置的兼容端点，不写死供应商。
- 先决定状态和世界语境，再按设计批量判断；同请求问题不读取彼此答案。实现数量抽样、无放回事件选择、玩家事件优先、冲突高概率优先、候选不足全选，不加随机载入限制。
- 原始意图的 Noul 值作为 P，程序投骰；即时补全复用 P/R，在取得玩家事件冲突信息后才最终选择剩余事件。各维度 Score 影响状态但不替换 P，也不重复应用 LLM 的数值效果。
- 人物按姓名唯一、按需演化，只保存主角关系；即时事件不入通用库，衍生事件进入当前人生候选，未来可能性不提前作为事实。前轮意图、结果和限制进入后续上下文，不能只更换文案。
- pending 按已完成阶段持久化，解析／网络／写入失败停止完成提交，重试不重投骰、不重复扣代价；同分支一轮在途、文件更新串行，完整 JSON 提交才完成。出生观察期、历史只追加和玩家限制继续生效。

#### Checks

- [ ] C5 数量、无重复与不足全选使用同一抽取行为
  - Verifies: `elements/project.root.md` / Requirement "本轮事件数量与冲突选择" / Scenario "玩家事件占一个数量" / Scenario "候选不足不生成补足"
  - Verifies: `elements/project.root.md` / Requirement "性格与经历驱动的连续演化" / Scenario "自主推进在一轮内不重复事件"
  - Test action: add
  - Command: `npm test -- --run tests/selection.test.ts`
  - Expect: 注入确定随机序列，证明不是始终取 argmax；同轮不重复，有输入占一个名额，候选不足全选且无补足生成，零候选不死循环。调用 selection 公共行为，不断言私有函数数量。

- [ ] C6 冲突过滤不被随机顺序或玩家结果覆盖
  - Verifies: `elements/project.root.md` / Requirement "本轮事件数量与冲突选择" / Scenario "自主冲突保留较高概率项"
  - Verifies: `elements/project.root.md` / Requirement "玩家声明与角色自主行动" / Scenario "玩家事件优先排除冲突自主事件"
  - Test action: add
  - Command: `npm test -- --run tests/selection.test.ts tests/round.test.ts`
  - Expect: 玩家事件即使失败也排除冲突自主候选；高概率自主项在抽样前胜出，平概率规则稳定；即时补全才得知冲突标记时也不会先提交冲突的剩余事件。

- [ ] C7 Jev 的状态、事件分布、P 和能力贡献含义可区分
  - Verifies: `elements/project.root.md` / Requirement "对原始意图进行综合裁定" / Scenario "没有匹配事件仍能评估原始意图" / Scenario "行动成功概率与能力贡献分别生效"
  - Verifies: `elements/project.root.md` / Requirement "时间尺度参与行动判断" / Scenario "不同时间范围下的同一期待"
  - Test action: add
  - Command: `npm test -- --run tests/jev.test.ts tests/round.test.ts`
  - Expect: 假 HTTP 端点返回不同的 choice、probabilities、confidence、noul 和 Score，应用消费正确字段；状态包含性格、历史、原意图、限制、时间与规则配置。超过 255 个事件的样例全部覆盖，分层概率按路径组合，不拼接局部分布或随机丢弃事件。依赖实际 B 的判断不会读到尚未计算的结果。

- [ ] C8 介入检定保持原目标且没有隐式二次裁定
  - Verifies: `elements/project.root.md` / Requirement "即时事件补全与概率复用" / Scenario "新事件沿用原意图的概率" / Scenario "复用已有事件内容"
  - Verifies: `elements/project.root.md` / Requirement "随机检定决定不确定结果" / Scenario "骰值落在阈值边界" / Scenario "失败不会被叙事改成原目标成功"
  - Verifies: `elements/project.root.md` / Requirement "玩家声明与角色自主行动" / Scenario "在声明边界内自主选择做法"
  - Test action: add
  - Command: `npm test -- --run tests/round.test.ts`
  - Expect: 相同原意图覆盖匹配与 no_match 路径，补全不产生新 P；R 等于 P 通过、大于 P 失败，失败保留在记录和传给叙事的约束中。限制不被候选或状态操作绕过，不新增逐项人工审批。

- [ ] C9 重试只完成缺失阶段并恰好提交一次
  - Verifies: `elements/project.root.md` / Requirement "一轮推进的原子提交" / Scenario "外部生成失败后重试" / Scenario "成功提交后清除待提交轮次"
  - Verifies: `elements/project.root.md` / Requirement "随机检定决定不确定结果" / Scenario "内容生成重试沿用原检定"
  - Verifies: `elements/project.root.md` / Requirement "生成叙事与衍生事实" / Scenario "无法解析的生成结果不提交人生"
  - Test action: add
  - Command: `npm test -- --run tests/retry.test.ts`
  - Expect: 分别在即时补全、最终演绎、结构解析和文件替换处注入失败；重试保留已确定的 P/R、事件和世界语境，前一完成节点不改变。重复 HTTP 命令、提交响应丢失、读取 pending 后重试都不能产生重复代价或重复节点；初始 Jev 失败不掷骰。

- [ ] C10 人物、关系和衍生内容真正进入后续人生
  - Verifies: `elements/project.root.md` / Requirement "人物与主角关系" / Scenario "生成并复用同名人物资料" / Scenario "只记录主角关系"
  - Verifies: `elements/project.root.md` / Requirement "生成叙事与衍生事实" / Scenario "失败引出新的后续关系"
  - Verifies: `elements/project.root.md` / Requirement "即时事件补全与概率复用" / Scenario "衍生事件留待后续复用"
  - Verifies: `elements/project.root.md` / Requirement "性格与经历驱动的连续演化" / Scenario "插手结束后继续生活"
  - Test action: add
  - Command: `npm test -- --run tests/characters.test.ts tests/round.test.ts`
  - Expect: 失败后相遇可创建人物，未来帮助不记成到账；同姓名是引用不是另建一人，冲突创建被拒绝；主角关系变化不改旧经历。停止输入后的下一轮能读取旧意图、状态及候选衍生事件，NPC 间关系和履历不进入存档。

- [ ] C11 浏览器完成自主推进、介入与重试
  - Verifies: `elements/project.root.md` / Requirement "本地浏览器游玩与共享读取" / Scenario "浏览器创建并载入人生"
  - Verifies: `elements/project.root.md` / Requirement "一轮推进的原子提交" / Scenario "外部生成失败后重试"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/play.spec.ts`
  - Expect: 通过浏览器触发一轮自主生活和一轮带限制的介入，能看到事件、状态和人物；8 岁时不能插手、9 岁允许，成年 Seed 不重演。生成失败后显示重试，重试得到一个完成节点且骰值不变；不要求后续世界后台任务才能使本任务 GREEN。

### Task 3: 自动生活与世界版本在推进边界协作

**Goal**: 在 Task 2 GREEN 后实现自动推进、停止／断线、世界后台生成、多个 ready 版本选择和共享分支任务归属，形成有实时提示的完整时间／世界闭环。

**Files**:
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `src/game/round.ts`
- Modify: `src/game/time.ts`
- Create: `src/game/automation.ts`
- Create: `src/game/world.ts`
- Modify: `src/ai/questions.ts`
- Modify: `src/ai/prompts.ts`
- Modify: `src/ai/llm.ts`
- Modify: `src/storage/saves.ts`
- Modify: `src/server/session.ts`
- Modify: `src/server/app.ts`
- Create: `src/server/sse.ts`
- Modify: `src/web/api.ts`
- Modify: `src/web/Life.tsx`
- Create: `src/web/World.tsx`
- Test: `tests/automation.test.ts`
- Test: `tests/world.test.ts`
- Test: `tests/world-session.test.ts`
- Test: `tests/commit-race.test.ts`
- Test: `tests/e2e/world.spec.ts`

**Requirements**:
- 自动模式复用手动轮次；停止或检测到页面断线后不再开始新轮次，当前轮完成或进入待重试状态后停住，不能因为重连或提交回调重新启用自动。
- 世界任务只基于已提交结果触发，生成完整文本；ready 通知不切换世界，下一轮在时间／状态语境下选择当前或 ready 世界，一轮最多进入一个，未采用版本不自动过期或合并。
- 页面断线与显式载入旧上下文取消区分：前者保留后台世界生成，后者取消本人离开的上下文任务，迟到回调不能应用；只读共享源不会取消其他玩家任务。
- 所有后台 ready 与轮次保存使用同一分支写入队列并读取最新文档，保持完整节点快照不被回写；分支之间独立，不复制未完成任务或 pendingRound。
- UI 用 SSE 呈现生成中／ready／实际进入及自动／错误状态，重连从当前服务端状态恢复，不依赖通知历史重放，不将断线重连解释为载入复制。

#### Checks

- [ ] C12 停止与断线只阻止下一轮
  - Verifies: `elements/project.root.md` / Requirement "时间尺度参与行动判断" / Scenario "停止自动推进完成当前轮" / Scenario "页面断开停止新轮次"
  - Test action: add
  - Command: `npm test -- --run tests/automation.test.ts`
  - Expect: 用可控时钟和未决模型结果分别触发停止与断线，当前轮成功提交一次或保留错误 pending，未启动下一轮；独立世界任务仍能 ready。提交和 SSE 重连不自动恢复已停止模式。

- [ ] C13 世界 ready 与当轮采用明确分开
  - Verifies: `elements/project.root.md` / Requirement "异步世界影响与主动等待" / Scenario "继续生活期间世界内容完成" / Scenario "玩家等待世界更新" / Scenario "新世界版本在进入当轮生效" / Scenario "多个准备版本保留未采用内容"
  - Test action: add
  - Command: `npm test -- --run tests/world.test.ts`
  - Expect: 生成期间旧世界继续使用；完成只变 ready，不改年龄或既有历史。下一轮按 B 处境选择一个版本，事件匹配和原意图 P 使用被选世界，未采用版本保留；本轮开始后新 ready 的版本留待后轮，不改已固定 P。主动等待不增加年龄、不跳过适用性判断。

- [ ] C14 载入取消不泄漏结果也不干扰其他玩家
  - Verifies: `elements/project.root.md` / Requirement "选择回顾与人生分支隔离" / Scenario "分叉后旧分支任务完成" / Scenario "恢复只继承当时的已提交内容" / Scenario "共享存档分别续写"
  - Test action: add
  - Command: `npm test -- --run tests/world-session.test.ts`
  - Expect: 同一会话载入离开旧上下文后任务取消，模拟不能实际 abort 的迟到响应也不能应用。另一会话仍拥有的源任务不会被共享读取取消。恢复只继承快照中 ready 数据，无 pendingRound、未来版本或新分支自动续跑任务。

- [ ] C15 同分支写入竞争不丢世界或重复轮次
  - Verifies: `elements/project.root.md` / Requirement "一轮推进的原子提交" / Scenario "并发请求和世界完成不破坏提交"
  - Test action: add
  - Command: `npm test -- --run tests/commit-race.test.ts`
  - Expect: 用屏障控制 pending 保存、世界 ready 和轮次提交的交错，最终 JSON 同时保留世界结果和单个完成节点；重复推进不启动第二轮，另一个分支可独立完成。测试验证最终数据，不断言锁类或私有实现名称。

- [ ] C16 浏览器看到三个世界阶段并从丢失通知中恢复
  - Verifies: `elements/project.root.md` / Requirement "世界生成与游玩进度呈现" / Scenario "世界版本三个阶段的提示" / Scenario "断线重连不重复推进"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/world.spec.ts`
  - Expect: 用户能区别生成中、ready 和实际进入；断线错过完成消息后，重连显示服务端保存状态，无第二次推进或载入分支。保留少量浏览器覆盖来证明 HTTP / SSE / UI 的跨边界行为，不重复所有低层规则案例。

### Task 4: 导出并载入事件而不搬运源人生

**Goal**: 在 Task 2 和 Task 3 GREEN 后接通浏览器事件交换，使衍生内容可以主动跨人生使用，但不会把源人物、历史、任务或密钥一起导入。

**Files**:
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `src/game/events.ts`
- Create: `src/storage/event-files.ts`
- Modify: `src/server/app.ts`
- Modify: `src/web/api.ts`
- Create: `src/web/Events.tsx`
- Modify: `src/web/Life.tsx`
- Test: `tests/event-files.test.ts`
- Test: `tests/e2e/events.spec.ts`

**Requirements**:
- 事件文件使用 JSON、格式版本和已有事件描述协议，导出仅含可复用事件字段，不新增通用模板加工模型或自动跨人生共享。
- 所有有效导入条目保留，不按随机数量截断；供应商候选限制由 Task 2 的适配器处理，不变成导入上限规则。
- 导入分配目标局事件标识，保留来源说明与条件，不顺带创建 NPC、关系、源世界或已发生结果；缺少前提时继续作为不适用候选。
- 使用已建立的会话写入凭据和分支提交队列，只改当前副本；外部 JSON 不含可执行操作，未知格式或字段非法明确报错。

#### Checks

- [ ] C17 事件往返保留内容但隔离另一段人生
  - Verifies: `elements/project.root.md` / Requirement "当前人生事件导出与载入" / Scenario "导入事件成为候选" / Scenario "导出再载入不搬运另一段人生"
  - Test action: add
  - Command: `npm test -- --run tests/event-files.test.ts`
  - Expect: 大于单个 Choice 容量的有效事件文件完整载入；NPC、关系、已发生历史、世界、pendingRound 和密钥不在导出负载中，也不会因导入被创建；当前不满足的前提不伪造。通过后续匹配证明候选可被使用，而不是只验证 JSON 字段存在。

- [ ] C18 浏览器跨人生载入事件后继续游玩
  - Verifies: `elements/project.root.md` / Requirement "当前人生事件导出与载入" / Scenario "导入事件成为候选"
  - Test action: add
  - Command: `npm run test:e2e -- tests/e2e/events.spec.ts`
  - Expect: 一个人生导出事件，另一个副本经界面载入；事件先显示为候选，推进后才可能成为经历，源存档不变；错误文件给出反馈而不污染完成节点。

### Task 5: 验收真实模型与本地可分享游戏

**Goal**: 在前四个功能闭环均 GREEN 后，以合成数据和主机明确配置的真实模型验证整段体验，交付运行说明和可追溯证据；不以 mock 通过冒充实际 AI 可玩。

**Files**:
- Modify: `package.json`
- Modify: `.env.example`
- Create: `scripts/verify-providers.ts`
- Create: `README.md`
- Modify: `src/ai/jev.ts`
- Modify: `src/ai/questions.ts`
- Modify: `src/ai/llm.ts`
- Modify: `src/ai/prompts.ts`
- Modify: `data/sample-rules.json`
- Modify: `data/sample-seed.json`
- Modify: `data/sample-events.json`

**Requirements**:
- 仅在主机配置好模型后运行小规模真实合成案例；密钥、未脱敏存档不进入报告，测试脚本不能创建真实用户人生或扫描其他目录。
- 核对批量问题、Noul 的 P、Score 贡献、候选树覆盖和实际模型格式，修正适配／提示词而不暗改已确认行为；若模型能力不支持要求则报告阻塞。
- 验证完整过程而不只展示模型输出：创建／Seed、两种推进、玩家限制、多人载入、失败重试、世界 ready／进入、事件交换与恢复。
- 运行说明包含 npm 命令、无秘密配置、默认本机监听、显式分享方式、公开读取和主机费用、断线与进程退出区别，以及 JSON 数据位置和备份；复制 remake 实质代码时保留逐项来源及 MIT 声明，不把未检查素材整体纳入。
- 所有本任务验收为 one-time；不新建依赖实时 API 的永久测试，修正代码后重跑已有权威 Vitest 与必要 Playwright 套件。

#### Checks

- [ ] C19 实际模型问题与生成结果符合游戏含义
  - Verifies: `elements/project.root.md` / Requirement "对原始意图进行综合裁定" / Scenario "没有匹配事件仍能评估原始意图" / Scenario "行动成功概率与能力贡献分别生效"
  - Verifies: `elements/project.root.md` / Requirement "即时事件补全与概率复用" / Scenario "新事件沿用原意图的概率"
  - Test action: one-time
  - Command: `npm run verify:providers`
  - Evidence: 保存去秘密的模型版本、问题类型、请求数、延迟、token 量与人工语义核对结论；用开工坊、不能借债、不同时间跨度、失败后相遇、多个候选世界作对照。
  - Expect: 能取得结构化判断和生成结果，P/R 不被后续叙事改写，能力贡献与 P 分开，失败产生后续而不改成成功。缺配置、协议不兼容或质量不满足时明确标为未通过，不能只凭类型安全宣称概率校准。

- [ ] C20 工程构建与完整浏览器回归通过
  - Verifies: `elements/project.root.md` / Requirement "本地浏览器游玩与共享读取" / Scenario "浏览器创建并载入人生" / Scenario "可读源存档不授予其他副本写权限"
  - Verifies: `elements/project.root.md` / Requirement "世界生成与游玩进度呈现" / Scenario "世界版本三个阶段的提示" / Scenario "断线重连不重复推进"
  - Test action: one-time
  - Command: `npm run typecheck && npm run build && npm test -- --run && npm run test:e2e`
  - Evidence: 在临时数据目录启动构建产物，通过两个浏览器会话检查真实本地流程；确认模型配置不进入浏览器构建或响应，分享只开放游戏接口，不开放任意文件读取。
  - Expect: 构建、类型和权威套件通过；两个玩家可看同一源而分别续写，页面断线按约定收尾。报告采用的示例参数和剩余质量风险，不把示例规则说成永久产品数值。
