### Task 1: 自主事件单件化

**Goal**: 无输入轮在发生前提过滤后的合格候选中按事件 Choice 权重取最可能一件；玩家轮不再选取自主事件；删除事件数量分布、多件抽样与 count 字段、数据及校验。

**Files**:
- Modify: `src/ai/questions.ts`
- Modify: `src/game/events.ts`
- Modify: `src/game/round.ts`
- Modify: `src/game/state.ts`
- Modify: `src/shared/types.ts`
- Modify: `src/shared/schema.ts`
- Modify: `data/sample-rules.json`
- Test: `tests/selection.test.ts`
- Test: `tests/round.test.ts`
- Test: `tests/llm-routing.test.ts`
- Test: `tests/commit-race.test.ts`
- Test: `tests/world-session.test.ts`
- Test: `tests/state.test.ts`

**Requirements**:
- 无输入轮选取规则：前提过滤（`eventEligibilityThreshold`）后按 Choice 权重取最可能一件，权重并列按 `eventId` 稳定序；合格候选权重总和为零时对合格候选补问一次 Choice，仍为零则零事件
- 玩家介入轮跳过自主事件选取，删除数量分布问题（`countQuestion`）、数量抽样（`sampleCount`）与多件抽样（`sampleAutonomous`）及名额计算
- `RuleConfig.eventCountOptions`、`EventCountOption`、`RoundRecord.requestedEventCount/actualEventCount`、`PendingRound.countDistribution/requestedEventCount` 删除；`validateRuleConfig`/`validateNode` 同步删除对应校验；`recordTitle` 不再显示「N 件事」
- `data/sample-rules.json` 删除 `eventCountOptions`
- 保留：每候选独立前提过滤、生成路由必选事件、零事件平淡模板、冲突排除 helpers（`excludeConflictingWithKeys`/`resolveConflicts`）导出不删；其余因字段删除失败的既有测试随本任务修正

## Required Corrections

- [x] [code_fix] C13 检定记录 check 形状与全量回归 —— tests/world-session.test.ts:100-101 与 tests/commit-race.test.ts:49 的 fixture 残留已删除的 playerEvent/immediateEvent 字段且缺少新必填字段。下一步：更新两个 fixture 为新形状（PendingRound 补 check/matchSuccessEventId/matchFailureEventId/poolId/eventEligibility/eventWeights/needs*；RoundRecord 以 check:null 替换 playerEvent:null）后重跑 npm test。
- [x] [code_fix] Task 1 无输入轮选取规则 —— 一致性偏差：tasks/design 写明补问后「仍为零则零事件」，实现却会选出零权重候选。已修：runSelection 补问后仍全零时返回零事件（平淡模板），并新增回归测试（补问后仍全零 → 平淡模板、weights 恰好两次）。

#### Checks

- [x] C1 自主轮只取最可能一件
  - Verifies: `elements/event.catalog.md` / Requirement "本轮单件事件选择" / Scenario "自主轮取最可能一件"
  - Command: `npm test -- tests/selection.test.ts`
  - Expect: 多个合格候选时完成选取只含权重最高的一件，不出现数量分布或随机抽样
- [x] C2 并列权重稳定序与低前提排除
  - Verifies: `elements/event.catalog.candidate-selection.md` / Requirement "先过滤前提再取最可能项" / Scenario "不可能事件不能进入选取"
  - Command: `npm test -- tests/selection.test.ts`
  - Expect: 低于阈值的候选即使 Choice 权重最高也不被选取；并列权重按 eventId 稳定取一
- [x] C3 合格候选权重为零时补问一次
  - Verifies: `elements/event.catalog.candidate-selection.md` / Requirement "先过滤前提再取最可能项" / Scenario "合格候选补问"
  - Command: `npm test -- tests/selection.test.ts`
  - Expect: 仅对合格候选补问一次 Choice 并取补问分布的最可能项，不合格候选不回流
- [x] C4 玩家轮不含自主事件
  - Verifies: `elements/event.catalog.md` / Requirement "本轮单件事件选择" / Scenario "玩家轮不含自主事件"
  - Command: `npm test -- tests/round.test.ts`
  - Expect: 玩家输入轮的完成节点不含自主事件，事件仅为玩家尝试对应事件
- [x] C5 数量机制删除（契约 REMOVED）
  - Verifies: `elements/event.catalog.md` / REMOVED Requirement "本轮事件数量与冲突选择"
  - Command: `grep -rn "countQuestion\|sampleCount\|eventCountOptions\|EventCountOption\|requestedEventCount\|actualEventCount\|countDistribution" src/ data/`
  - Expect: 无匹配
- [x] C6 抽样机制删除（契约 REMOVED）
  - Verifies: `elements/event.catalog.candidate-selection.md` / REMOVED Requirement "先过滤前提再按权重抽样"
  - Command: `grep -rn "sampleAutonomous\|无放回" src/`
  - Expect: 无匹配
- [x] C7 平淡模板与无路由原文记录保持
  - Preserves: `.xirang/model/elements/life.state.md` / Requirement "意图与事实连续且不改写历史" / Scenario "无事件的平淡子步"
  - Command: `npm run typecheck && npm test -- tests/round.test.ts tests/llm-routing.test.ts`
  - Expect: 类型检查通过；零事件自主轮仍记录平淡模板，无生成路由时使用事件原文且不调用 LLM

### Task 2: 玩家成败对应事件与固定句式

**Goal**: Jev 为原始意图分别选出成功/失败对应事件各一（两个独立 choice 问题），程序按 P 投骰采用对应侧，缺侧由 LLM 补全沿用原 P/R；叙事改为程序拼接固定句式；检定记录改为设计 §13.2 的 check 形状；LLM 生成结构删除 narrative。

**Files**:
- Modify: `src/ai/questions.ts`
- Modify: `src/ai/prompts.ts`
- Modify: `src/game/round.ts`
- Modify: `src/shared/types.ts`
- Test: `tests/round.test.ts`
- Test: `tests/prompts.test.ts`
- Test: `tests/llm-routing.test.ts`

**Requirements**:
- `matchQuestion` 拆为 `match.success` 与 `match.failure` 两个独立 choice 问题，criteria 均含全部候选与 `no_match`，同批发送、答案独立消费
- 程序按 P 投骰（R≤P 成功，等边界含）后只采用对应侧事件；被采用侧 `no_match` 时 LLM 生成该侧即时事件，prompt 标注侧别并沿用固定 P/R；未被采用侧仅记录匹配结果（`source: 'none'` 表示无匹配）
- 叙事由程序拼接：成功「{主角名}尝试了{用户描述}，成功了。{成功事件}」、失败「{主角名}尝试了{用户描述}，但是失败了。{失败事件}」、失败且无失败事件时省略事件句；自主轮保持事件原文或平淡模板
- `GenerationDraft`/`generationPrompt`/`GENERATION_SYSTEM` 删除 narrative 字段，`parseGenerationResult` 不再要求叙事且容忍残留字段
- `PlayerEventRecord` 改为 check 形状（intent、successEvent/failureEvent 的 source 与文本、p、r、result）；其余因形状变化失败的既有测试随本任务修正

#### Checks

- [x] C8 两侧匹配是独立问题
  - Verifies: `elements/jev.judgment.md` / Requirement "类型化答案与各类概率分离" / Scenario "成功与失败对应事件是独立问题"
  - Command: `npm test -- tests/round.test.ts`
  - Expect: 同批请求携带 `match.success` 与 `match.failure` 两个问题，任一侧 `no_match` 不影响另一侧消费
- [x] C9 按骰子结果采用对应侧
  - Verifies: `elements/project.root.md` / Requirement "即时事件补全与概率复用" / Scenario "按骰子结果采用对应侧事件"
  - Command: `npm test -- tests/round.test.ts`
  - Expect: 骰子失败时完成节点事件为失败对应事件，成功对应事件不执行
- [x] C10 缺侧补全沿用原 P/R
  - Verifies: `elements/project.root.md` / Requirement "即时事件补全与概率复用" / Scenario "新事件沿用原意图的概率"
  - Command: `npm test -- tests/llm-routing.test.ts`
  - Expect: 被采用侧无匹配时生成即时事件，提交的 p/r 与判断阶段一致，无二次裁定
- [x] C11 固定句式叙事
  - Verifies: `elements/project.root.md` / Requirement "生成叙事与衍生事实" / Scenario "玩家轮固定句式叙事"
  - Command: `npm test -- tests/round.test.ts`
  - Expect: 成功与失败轮叙事逐字匹配固定句式；失败且无失败事件时省略事件句
- [x] C12 生成结构删除叙事字段
  - Verifies: `elements/story.generation.router.md` / Requirement "单次结构化生成携带完整语境" / Scenario "当前事件生成必选且衍生事件留后续"
  - Command: `npm test -- tests/prompts.test.ts`
  - Expect: 生成 JSON 契约只含 currentEvent/effects/derivedEvents/newNpcs，解析不要求 narrative 且容忍残留字段
- [x] C13 检定记录 check 形状与全量回归
  - Verifies: `elements/event.catalog.md` / Requirement "候选选择与即时补全边界" / Scenario "无生成路由时直接记录事件"
  - Command: `npm run typecheck && npm test`
  - Expect: 类型检查通过、全部测试绿；完成节点 check 含 intent/两侧 source 与文本/p/r/result，无生成路由轮次不调用 LLM
