---
entity: confirmed-design-record
semanticModelFingerprint: 5ae2cff729c8292312f5fcb98c36b5d8c8acdbb5db6751339d5a49b761e60774
---
schemaVersion: 4
context: change
relatedIdentities: []
entries:
  - identity: positioning
    nature: normative
    decision: accepted
    content: |
      goFate! 定位为“人生模拟器”的进阶版：快节奏、一局约 10 分钟、乐呵一下的休闲游戏。
      玩家大部分时间在看，偶尔推一把，像“命运”本身。
      与酒馆（SillyTavern）的区别：一局是一个人的一生，有结局；规则/概率裁定结果、可能失败，AI 负责叙事；节奏快。
  - identity: player-push-input
    nature: normative
    decision: accepted
    content: |
      每一轮都向玩家提供“推一把”的输入；是否推、何时推完全由玩家自己决定。
      用户原话：“都不推进实际上就是 人生模拟器，都推进那就是 酒馆夏为替代。”
      即：一次都不推 ≈ 人生模拟器体验；每轮都推 ≈ 类酒馆体验；两者之间由玩家自由选择。
  - identity: time-granularity
    nature: normative
    decision: accepted
    content: |
      时间粒度（每步推进多久）只预留接口，本次不实现可配置粒度。
      理由（用户）：之前一次性想做太多导致难产，这次要分清主次。
  - identity: world-generation
    nature: normative
    decision: accepted
    content: |
      动态生成或更新世界放到后面做（TODO）。Demo 只支持一局一个世界，局内不动态变化。
  - identity: save-branching
    nature: normative
    decision: accepted
    content: |
      存档分支属于增强功能，本次只预留接口，不实现。
  - identity: web-lan
    nature: normative
    decision: accepted
    content: |
      采用网页交互；支持通过局域网访问服务来游玩。多人玩法放到后面。
  - identity: step-latency
    nature: normative
    decision: accepted
    content: |
      每一步的等待目标是 2～3 秒以内；用 Jev 这类快速决策模型来支撑判断。
  - identity: life-summary
    nature: normative
    decision: accepted
    content: |
      一局结束（死亡或到达年龄上限）时给出人生总结，采用方案 B：
      - 打分：照 remake 的方式，由代码按最终属性和寿命计算总分并给出评级；
      - LLM 撰写：一个人生称号（例如“屡败屡战的复读之王”），以及 100～200 字的人生总结，重点提到玩家推过的几次及其结果；
      - 列出每次推一把的记录，格式如“18 岁 去考清华（38%）✗”；
      - LLM 文字边生成边显示。
      TODO（demo 不做）：生成可分享的图片。
  - identity: legacy-reference
    nature: informative
    decision: accepted
    content: |
      旧实现已原样保留在 git worktree ../goFate-legacy（分支 legacy，基于 efe48c8），只作参考；旧代码不再作为重构依据。
      master 用于存放重构后的版本，按 master-reset 清理。
      旧设计中的观察期与 Buff 已重新确认：0～8 岁只能观察、9 岁起可推一把（push-start-age）；Buff 由天赋 10 选 3 替代（talent-count）；心想事成度不做（wish-fulfillment-stat）。
  - identity: push-input-form
    nature: normative
    decision: accepted
    content: |
      “推一把”用文本输入框：玩家自己写文字，不提供预设的情境选项。
      由决策模型（Jev）判断哪个选项/事件最符合玩家的输入及其结果。
      用户原话：“用户输入框输入文字，决策模型判断哪个选项适合用户的输入之后的结果。”
  - identity: narration-source
    nature: normative
    decision: accepted
    content: |
      叙事来源采用混合方案（B）方向：
      - 不推的轮次：demo 只从预制事件库由 Jev 选择事件，不调用 LLM。
      - 推一把的轮次：按 push-round-flow（走法 2）执行；概率加骰子裁定成败，Jev 从事件库挑匹配事件，“都不合适”时 LLM 按已定结果写新事件。LLM 只负责写，不能改写结果。
      - 结局总结由 LLM 写。
      TODO（demo 不做）：不推的轮次也由 Jev 实时判断事件库是否够用、是否需要 LLM 撰写新事件。
  - identity: llm-event-supplement
    nature: normative
    decision: accepted
    content: |
      事件库里的选项不足以支撑当前情境时，需要 LLM 在游戏中提供新的事件/选项。
      这不属于“动态生成世界”（世界生成仍是 TODO），而是游戏内的 LLM 参与。
  - identity: jev-candidate-scale
    nature: normative
    decision: accepted
    content: |
      demo 采用方案 A：先用代码粗筛，再请求一次 Jev。
      - 事件带年龄段（年龄事件池）和前置条件（include/exclude）；代码按当前年龄和人生状态形成候选集，数量规则见 candidate-cap（最多 50 条）。事件标签以后再加，demo 不设。
      - 推一把的轮次，在同一次 Jev 请求里并行问：难度、相关属性、相关性格及方向（代码据此算出 P）、成功侧最匹配事件（Choice）、失败侧最匹配事件（Choice）、是否有合适事件（伴随 Noul）。
      - 代码按 P 掷骰子，取对应一侧的事件；伴随 Noul 低于门槛（noul-thresholds）时，交给 LLM 按已定结果写新事件。
      TODO（很大的课题，demo 不做）：候选召回和筛选的优化，例如多轮漏斗（每个候选一个 Noul，再对前 20 个做 Choice），用于事件库变大或 LLM 新增事件累积之后。
  - identity: push-round-flow
    nature: normative
    decision: accepted
    content: |
      用户选择走法 2。demo 中推一把那一轮的流程：
      1. 玩家在输入框写文字；
      2. Jev 判断难度、相关属性、相关性格及方向，代码按 push-probability-formula 算出成功率 P；
      3. 按 P 掷骰子决定成败；
      4. Jev 从事件库候选中挑出最符合“玩家输入 + 成败结果”的事件；
      5. 伴随 Noul 判断为“没有合适事件”时，由 LLM 按已定的成败结果写一个新事件，属性影响按 llm-event-effects 处理。
      第 2 步和第 4 步的判断放在同一次 Jev 请求里。LLM 不能改写骰子结果。
  - identity: jev-limits-evidence
    nature: informative
    decision: accepted
    content: |
      TypeSafe 文档（2026-11 查阅）：
      - Jev 1.14 的上下文为每请求 64k、每问题 32k；
      - 一个 Choice 最多 255 个选项，选项为长文本时约 40 个；
      - 同一请求内的多个问题并行作答，单次几十到几百毫秒；
      - Choice 总会选出一个选项，官方建议配一个“是否有任一选项合适”的伴随 Noul 来识别“都不合适”；
      - infinite-cardinality cookbook 在 5000 部影片中用三轮漏斗得到 78% 首位命中，用 embedding 做短名单只有 33%。
      旧 remake 事件库约 1720 条，平均每条约 16 个字，带 include/exclude 前置条件。
  - identity: advance-mode
    nature: normative
    decision: accepted
    content: |
      用户选择 C：默认自动播放，也可切换为手动逐年推进。
      - 自动播放：每隔几秒自动推进一轮；玩家点进输入框打字时自动暂停，提交后继续；可以暂停，也可以调速。
      - 手动：输入框常驻；写了字再点“下一年”就算推一把，直接点就是正常过一年。
      - 两种模式共用同一套单轮推进逻辑，自动播放只是定时触发它。
  - identity: round-length
    nature: normative
    decision: accepted
    content: |
      一轮等于一年（时间粒度只留接口，固定为一年）。一生约 80 年，自动播放时每年约 7 秒，一局约 10 分钟。
  - identity: character-state
    nature: normative
    decision: accepted
    content: |
      用户选择 C：用数值属性加性格倾向来描述人物（后经用户同意，把性格从一句话描述改为点数分配）。
      - 数值属性沿用 remake 的几项（颜值、智力、体质、家境、快乐）及天赋，用于代码筛选事件、记录事件对属性的影响、结局打分。
      - 性格：若干项带点数的性格倾向（例如“冒险 8 / 稳健 2”），不用一句话描述。交给 Jev 时附上每项的含义，例如“冒险倾向：8/10，越高越愿意冒风险”。性格点数也可参与代码筛选或概率计算。
      - 经历：demo 把这个人的全部经历（每年的事件原文）与性格倾向一起交给 Jev，用于判断这个人会不会这么做、成功概率多大。经历标签体系以后再加（用户在 Propose 阶段确认：“后面再加”），demo 不设标签。
      - demo 复用 remake 事件库（MIT 许可）及其前置条件；旧库共 1720 条，其中 454 条的条件依赖属性或天赋。
      - 玩家推一把是否改变性格点数，以后再定；demo 先不改。
  - identity: start-setup
    nature: normative
    decision: accepted
    content: |
      开局设定（用户原话：“开局roll出来一些天赋用户自己选择。性格使用和属性点一样的点数分配，表示倾向性。”）：
      - 天赋：开局随机 roll 出一批天赋，由玩家自己挑选。roll 出几个、能选几个尚未确定。
      - 性格：和属性点一样，用点数分配，表示人物的倾向性。
  - identity: personality-details
    nature: normative
    decision: accepted
    content: |
      性格细则（用户已确认）：
      - 负值一端的含义：野心负=颓废、安于现状；冒险负=胆小怕事；情义负=冷漠自私；自律负=放纵；叛逆负=顺从、随大流。
        正值一端：野心=追求成功和地位；冒险=敢冒风险、爱尝鲜；情义=重感情；自律=能坚持、有计划；叛逆=挑战规则。
      - 性格值和 X 都只取整数；X 在 -3～8 内均匀随机取整数。
      - 性格点与属性点各自独立：性格受总和 ≤ X 约束，属性点按 remake 方式单独分配。
      - 示例（X=2）：野心3、冒险2、情义-2、自律1、叛逆-2，合计 2，合法；野心5、冒险3、其余 0，合计 8，不合法；全部 -5，合计 -25，合法。
  - identity: personality-dimensions
    nature: normative
    decision: accepted
    content: |
      性格采用游戏化的 5 项：野心、冒险、情义、自律、叛逆。
      用户原话：“感觉都是积极的，阴暗的没有感觉不太行，或者这样，-5~5的分配而不是0~10，要求性格值总和小于等于x，x为开局随机值（-3~8）。”
      规则：
      - 每项取值范围 -5～5，负值表示该项的阴暗面或反面倾向；
      - 5 项性格值之和必须 ≤ X；
      - X 在开局时随机生成，范围 -3～8。
  - identity: talent-count
    nature: normative
    decision: accepted
    content: |
      天赋沿用 remake：开局随机给出 10 个天赋，玩家选 3 个。
  - identity: idle-round-selection
    nature: normative
    decision: accepted
    content: |
      没推的轮次也由 Jev 参与推进。用户原话：“jev 取出来一些符合逻辑的，然后程序 roll 一个。”
      即：Jev 从代码粗筛出的候选里判断哪些此时发生合乎逻辑，再由程序从这些事件里随机抽一个。
  - identity: idle-round-details
    nature: normative
    decision: accepted
    content: |
      没推轮次细则（用户已确认；门槛按 noul-thresholds 的原则从 0.5 改为 0.7）：
      - 判断方式：同一次 Jev 请求里，对每个候选问一个 Noul“此时发生是否合乎逻辑”，并行作答；
      - 入选门槛：概率 ≥ 0.7 的事件进入抽取池（初始值，后续靠实际游玩调整）；
      - 兜底：没有候选达到门槛时，取概率最高的 3 个，再按权重抽取，不调用 LLM。
  - identity: remake-upstream-evidence
    nature: informative
    decision: accepted
    content: |
      2026-11 核实 VickScarlet/remake（main 分支）：
      - 权重：packages/data/utils/age.csv 中每个年龄的事件池写成 “事件id*权重”，例如 10069*0.03、10498*2，未写时权重为 1；权重是按年龄给的，不是全局统一值。
      - 属性影响：事件数据有 effect 字段（CHR/INT/STR/MNY/SPR/LIF/AGE），见 packages/core/src/event.ts；源数据在 packages/data/src/event.xlsx。
      - 旧项目本地 data/remake-source 是删减版，丢了权重和 effect，demo 需要重新从上游导入。
  - identity: idle-round-weighting
    nature: normative
    decision: accepted
    content: |
      没推的轮次，程序从入选事件里按权重加权抽一件，保留稀有事件的稀有度（用户：“按权重抽取可以的”）。
      权重按年龄区分：同一事件在不同年龄可以有不同权重，取 remake 上游 age 表里的值，未标注的记为 1。
  - identity: life-ending
    nature: normative
    decision: accepted
    content: |
      用户选择 C：按 remake 的规则，人物可能随时死亡（死亡事件、体质归零等）；另设年龄上限，到上限时仍活着就用“寿终正寝”的事件收尾。
      玩家推一把也可能导致死亡（例如冒险失败），这种死亡算数。
      死亡或到达上限后，进入人生总结。
  - identity: age-cap-value
    nature: normative
    decision: accepted
    content: |
      年龄上限为 100 岁；到 100 岁仍活着，就用“寿终正寝”的事件收尾。一局最多约 100 轮，大约 12～13 分钟。
  - identity: llm-event-effects
    nature: normative
    decision: accepted
    content: |
      用户选择 B：LLM 只写事件文字，不定数值。
      写完后再发一次 Jev 请求，并行问 6 题：
      - 颜值、智力、体质、家境、快乐各一个 Choice，档位固定为 -2/-1/0/+1/+2；
      - 一个 Noul：“这件事是否导致死亡”。
      数值由固定档位约束，不允许 LLM 直接给出属性数字。这次请求发生在玩家阅读文字期间，不计入首字等待。
  - identity: push-success-probability
    nature: normative
    decision: accepted
    content: |
      用户选择 B：Jev 判断难度，代码按属性修正。
      - Jev 只判断这件事本身有多难，以及主要靠哪项属性（例如考清华主要靠智力）。
      - 代码用“基础难度 + 对应属性修正 + 性格修正”算出 P。行为和性格相反时降低成功率，例如“冷漠自私”的人去“舍己救人”。
      - 界面显示 P 及其组成，例如“成功率 35%（智力 +10%）”，呈现跑团检定的感觉。
  - identity: wish-fulfillment-stat
    nature: normative
    decision: excluded
    content: |
      旧设计中的“心想事成度”（开局随机、整体调高或调低成功率）demo 不做。用户选择 B 而非 C。
      理由：天赋和性格总和上限 X 已经各有随机，再加一层显得多余；以后要加也很容易。
  - identity: push-probability-formula
    nature: normative
    decision: accepted
    content: |
      推一把成功率 P 的公式（用户已确认）：
      - 基础成功率：Jev 从 5 档难度中选一档：几乎不可能 5%、很难 20%、一半一半 50%、较易 75%、几乎必成 95%；
      - 属性修正：Jev 在 5 项属性和“无关”中选一项；修正 = (该属性值 - 5) × 4%，上下限 ±20%；选“无关”时修正为 0；
      - 性格修正：Jev 选出最相关的一项性格，并判断这件事顺着该性格的正面还是负面一端；修正 = 性格值 × 方向（正面 +1，负面 -1）× 2%，上下限 ±10%；
      - 各项为百分点直接相加，最终 P 限定在 2%～98%，永远不会必成或必败；
      - 以上判断，与成功侧和失败侧事件的选择、伴随 Noul（是否有合适事件），放在同一次 Jev 请求里。
      示例：玩家写“去考清华”，Jev 判断为“很难”（20%），相关属性为智力 8（+12%），相关性格为自律、方向为正面、值 3（+6%），P = 38%。
  - identity: push-input-meaning
    nature: normative
    decision: accepted
    content: |
      用户选择 A：玩家输入的内容按“角色自己的打算”来理解和计算，沿用 push-probability-formula，属性和性格都参与修正；不设“命运安排”的分支。
      用户原话：“A，只不过用户输入的内容，因为游戏会倾向往输入相关发展，所以是命运的。”
      即：玩家扮演的“命运”体现在，游戏会朝玩家输入的方向发展；计算上仍把它当作角色的行动。
  - identity: push-lingering-influence
    nature: normative
    decision: accepted
    content: |
      用户选择 B：推一把的输入成为“当前命运方向”，持续若干年后消失；下一次推一把会替换它。
      在没推的年份里，同一次 Jev 请求里对每个候选多问一个 Noul：“是否与当前命运方向相关”；相关的事件在加权抽取时提高权重。
      示例：18 岁写“去考清华”，掷骰子失败；接下来几年没推时，复读、再考、学术相关的事件更容易出现。
  - identity: push-lingering-params
    nature: normative
    decision: accepted
    content: |
      命运方向参数（用户已确认；相关门槛按 noul-thresholds 的原则从 0.5 改为 0.7）：持续 5 年；Jev 的 Noul“是否与当前命运方向相关” ≥ 0.7 时判为相关；相关事件的权重 ×2。
  - identity: push-start-age
    nature: normative
    decision: accepted
    content: |
      用户选择 B：沿用旧设计，0～8 岁只能观察，不能推一把；9 岁起开放推一把的输入。
      0～8 岁大约 1 分钟，用于认识这个人；remake 事件库本身也按 0～8 岁和 9 岁以上分池。
  - identity: failure-handling
    nature: normative
    decision: accepted
    content: |
      用户选择 C，理由（用户原话）：“jev 是推进核心”。
      Jev 或 LLM 请求出错、超时时，先自动重试 1～2 次；仍失败就直接报错并暂停：这一年不推进，显示错误原因，由玩家点“重试”。
      不降级为 remake 原规则抽事件，不悄悄改变游戏结果。
  - identity: failure-details
    nature: normative
    decision: accepted
    content: |
      失败处理细则（用户已确认）：
      - 自动重试 2 次；超时：Jev 每次请求 5 秒，LLM 首字 10 秒；
      - 推一把失败暂停后，玩家写的内容保留在输入框中；
      - 每一轮推进是原子事件（用户原话：“推进应该当做原子事件”）：一轮中任一步失败，整轮都不生效，不留下部分结果；
      - 人生总结允许重试：分数和推一把的记录照常显示，称号和总结可以重试。
  - identity: atomic-retry-dice
    nature: normative
    decision: accepted
    content: |
      用户选择 B：开局生成本局种子；每一轮的随机数（推一把的骰子、没推轮次的加权抽取）都由“本局种子 + 年龄”决定。
      整轮原子回滚后重试，骰子和抽取结果保持不变，防止靠失败重试刷结果；Jev 重新判断带来的 P 小幅变化可以接受。
      同一种子可复现，为将来的存档分支和回放预留基础。
  - identity: tech-stack
    nature: normative
    decision: accepted
    content: |
      用户选择 A：沿用旧项目技术栈，代码从零重写。
      - 服务端：Node 22 + TypeScript，负责游戏逻辑、调用 Jev（官方 JS SDK @typesafe-ai/sdk）、调用 LLM（OpenAI Chat Completions 兼容接口），通过 SSE 把文字边生成边推送；
      - 网页：React + Vite，只负责显示和操作；
      - 存储：每局人生一个 JSON 文件，存档分支只预留接口；
      - 测试：Vitest 测规则，Playwright 测浏览器流程；
      - Jev 与 LLM 的密钥只放在服务端。
  - identity: testing-strategy
    nature: normative
    decision: accepted
    content: |
      测试策略（用户已确认）。旧项目测试全部不沿用，保留在 legacy 分支。
      1. 规则测试（Vitest，长期保留，主力）：在边界处用假的 Jev/LLM 实现，结果稳定、跑得快。覆盖：
         - 性格范围和总和约束（X=2 的三个例子）；天赋 10 选 3；
         - 成功率公式（“考清华”得 38%）；属性修正 ±20%、性格修正 ±10% 的上下限；P 限定在 2%～98%；
         - 种子：同一种子、同一年龄得到相同的骰子和抽取结果；重试后结果不变；
         - 一轮原子性：任一步失败不留改动；自动重试 2 次后暂停；玩家输入保留；
         - 没推的年份：低于门槛的事件不入选；全部低于门槛时走兜底；按权重抽取；命运方向相关事件权重 ×2，持续期满后失效；
         - 推一把：没有合适事件时转 LLM；LLM 事件的属性变化只取 -2～+2 档；推一把导致的死亡算数；
         - 死亡或到达年龄上限时结束；0～8 岁不能推一把；进入总结。
      2. 浏览器测试（Playwright，1～2 条，使用假 Jev/LLM）：开局 → 自动播放 → 点进输入框暂停并推一把 → 看到成功率组成 → 到达人生总结 → 总结失败后可以重试。
      3. 一次性验证（不留测试代码）：用真实 Jev/LLM 跑几局有代表性的人生，测量延迟（没推的年份 Jev 几百毫秒；推一把时 LLM 在 2～3 秒内出首字）并抽查判断是否合理；检查 remake 数据导入后权重和属性影响齐全；类型检查和构建通过。
  - identity: model-baseline
    nature: normative
    decision: accepted
    content: |
      重构从空的 Semantic Model 开始，通过一个 Change 建立（用户原话：“从空的semantic model创建，所以是change”），不走 Build。
      旧的正式模型（.xirang/model 下的 23 个 Element 及其 metamodel、relationships）随旧代码一起只保留在 legacy 分支中作参考。
  - identity: master-reset
    nature: normative
    decision: accepted
    content: |
      master 清理方式（用户原话：“xirang 中的内容也不保留，直接移除，然后 xirang setup 即可。remake 的版权声明保留，.pi 的内容也可以移除。”）：
      - 在 Design Summary 被接受后、Propose 之前，单独做一次清理提交，需用户明确授权后执行；
      - 移除：旧代码、旧测试、旧脚本、旧文档、整个 .xirang（含正式模型和 references）、整个 .pi；
      - 保留：remake 的版权声明（data/THIRD_PARTY_NOTICES.md）；
      - 之后运行 xirang setup 重新初始化。
  - identity: model-hierarchy
    nature: normative
    decision: accepted
    content: |
      新模型按玩法职责组织，不沿用 C4 技术分层。按用户要求“做好分层”，用户确认第一层按“层”这一维度划分（修订了先前确认的单层平铺方案）：
      project.root（根，标题 goFate!）
      ├─ play.web：界面层（单一元素）——网页、局域网访问、流式显示、错误暂停与重试按钮
      ├─ gameplay：玩法层（分组）
      │   ├─ character.creation 角色开局：天赋 10 选 3、属性分配、性格 -5～5 且总和 ≤ X
      │   ├─ life.advance 人生推进：一轮一年、自动/手动、没推轮次的选择、命运方向、种子、一轮原子性与回滚重放、死亡与 100 岁上限
      │   ├─ push.resolution 推一把裁定：9 岁起、成功率公式、骰子、成功/失败事件匹配
      │   ├─ event.catalog 事件库：remake 数据、前置条件、按年龄的权重、属性影响、代码粗筛候选
      │   ├─ story.writing 叙事撰写：轮内 LLM 新事件，由 Jev 判定属性档位与是否死亡
      │   └─ life.summary 人生总结：打分评级、称号与总结、推一把记录、总结重试
      └─ foundation：基础层（分组）
          ├─ judge.port 判断接口：玩法层提问（Choice/Noul/Score）的抽象接口，当前由 Jev 实现
          ├─ writer.port 撰写接口：流式写文字的抽象接口，当前由 OpenAI 兼容 LLM 实现
          ├─ call.failure 调用失败处理：重试 2 次、超时（Jev 5 秒、LLM 首字 10 秒）、最终失败不降级、向上报告“需玩家重试”
          └─ life.save 人生存档：一局完整记录的保存与读取，预留分支接口
      依赖方向只能从上层到下层，或在同一层内部。更换模型或供应商只改 port；测试的假 Jev/LLM 接在 port 上。
      失败后的响应由使用方负责：回滚与重放归 life.advance，暂停与重试按钮归 play.web，总结重试归 life.summary。
      Element Kind：project（根）、layer（分组，只写层边界与依赖规则）、capability（具体职责元素）。
      demo 阶段 capability 不再往下拆。
      根元素 identity 使用 xirang setup 生成的 project.root（用户确认，替换先前记录的 gofate）。setup 生成的 element、perspective 两种 Element Kind 保留（用户确认）。
  - identity: hierarchy-storage-gap
    nature: normative
    decision: accepted
    content: |
      用户选择 A：新增第 8 个同级元素“人生存档”，负责保存与读取一局人生的完整记录（本局种子、属性、性格、每年事件、推一把记录），并为存档分支预留接口。
      存档不并入“人生推进”：推进规则与存储格式可以各自独立演进。
      边界说明：叙事撰写只负责轮内 LLM 新事件；人生总结自己负责称号与总结文字，以及它们的失败重试。
  - identity: layering-request
    nature: normative
    decision: accepted
    content: |
      用户要求（原话）：“外部服务完全可以抽象一个接口，方便调用，也方便后续的修改。做好分层。失败的处理感觉也值得一个失败处理 element。”
      - Jev、LLM 等外部服务抽象为接口元素，玩法元素通过接口调用，不直接依赖具体供应商；
      - 模型要做好分层；
      - 失败处理单独成为一个元素。
  - identity: relationship-kinds
    nature: normative
    decision: accepted
    content: |
      用户选择 B：5 种关系类型。
      - uses：source 调用 target 提供的操作、判断或规则（例如推一把裁定调用判断接口）；
      - reads：source 读取 target 中的持久数据；
      - writes：source 向 target 写入持久数据；一轮推进作为一个整体提交；
      - triggers：满足条件时 source 启动 target（例如人生结束时，人生推进启动人生总结）；
      - governed-by：source 必须遵守 target 定义的策略（例如判断接口遵守失败处理）。
      依赖方向只能从上层到下层，或在同一层内部。
  - identity: autoplay-speed
    nature: normative
    decision: accepted
    content: |
      自动播放默认每年停留 7 秒，可调为 0.5×、1×、2× 三档速度。推一把那一年，等文字全部显示完后才开始计时。
  - identity: lan-visitors
    nature: normative
    decision: accepted
    content: |
      局域网中多人同时访问时，每个访问者各玩各的人生，互不影响；多人对战、互相观看等属于“多人玩法”，以后再做。
      服务默认只允许本机访问；要在局域网开放，需主机显式设置监听地址（例如 HOST=0.0.0.0）。
  - identity: reset-side-effects
    nature: normative
    decision: accepted
    content: |
      清理 .xirang 和 .pi 的连带影响，按以下方式处理（用户已确认）：
      1. 本设计记录位于 .xirang 内，会被一并删除。清理前把记录导出到临时文件，setup 之后用 xirang record create --from 原样重建，供 Propose 使用。
      2. setup 后重新设置 .xirang/config.yaml：proseLanguage: 中文，decomposition: xirang-semantic-refinement。
      3. setup 后从 TypeSafe 官方地址重新安装 .pi/skills/jev skill。
      4. .env（密钥，不在版本控制中）保留；node_modules 和旧的 data/*.json 删除（之后从 remake 上游重新导入）。
  - identity: noul-thresholds
    nature: normative
    decision: accepted
    content: |
      用户指出：Jev 的 Noul 概率为 0.5 表示模糊（是与否可能性相当），不能当作“是”的门槛。确认的门槛：
      - 推一把轮次的伴随 Noul“是否有合适事件” ≥ 0.75 时，采用 Choice 选出的事件；< 0.75 时交给 LLM 写新事件；
      - LLM 新事件的 Noul“是否导致死亡” ≥ 0.8 时，判定死亡。
      成功侧和失败侧的事件均取对应 Choice 中概率最高的选项。
  - identity: candidate-cap
    nature: normative
    decision: accepted
    content: |
      用户选择 A（Propose 阶段确认）：候选集如何形成。
      - 沿用 remake 的分层规则：每个年龄的事件池按优先级分层，先取“有符合前置条件事件”的最高一层（必然事件靠此保证）；
      - 该层符合条件的事件超过 50 条时，用本局种子等概率随机抽 50 条作为候选；不超过 50 条时全部作为候选；
      - 进入候选后，再按权重抽取（idle-round-weighting），稀有度比例不变。
      背景：remake 上游每个年龄的事件池有 100～300 条（例如 9 岁 203 条、30 岁 298 条），原先“约 30～50 条”的前提不成立。
      未选方案：按权重抽 50 条（权重会被计算两次，稀有事件更难出现）；不设上限（推一把的 Choice 最多 255 个选项，且准确度和延迟变差）。
  - identity: remake-rules-evidence
    nature: informative
    decision: accepted
    content: |
      2026-11 查阅 VickScarlet/remake 上游源码，“按 remake 规则”的具体含义：
      - 属性：颜值、智力、体质、家境共 20 点，每项最多 10；快乐初始为 5；天赋随机抽 10 个（按稀有度 0/1/2/3 的基础权重 889/100/10/1），选 3 个；
      - 死亡：事件 effect 中的 LIF 改变生命值，生命值 < 1 时人生结束；
      - 打分：summary = floor((颜值、智力、体质、家境、快乐五项一生最高值之和) × 2 + 最高年龄 / 2)；评级线为 0/41/50/60/80/100/110/120；
      - 事件分层：每个年龄的事件池按优先级分层，选“有符合条件事件”的最高一层，层内按权重抽。
      来源：packages/core/src/game.ts、state.ts、apps/web/src/config.ts、packages/data/utils/age.convert.ts。
  - identity: life-resume
    nature: normative
    decision: accepted
    content: |
      用户选择 A（Propose 阶段确认）：可以接着玩，每局人生有自己的链接。
      - 开局生成人生 ID，网页地址为 /life/<id>；浏览器记住“当前这局”；刷新或重新打开该链接，从最后保存的一年继续；
      - 不需要账号系统；知道链接的人都能打开这局并继续推进（局域网 demo 可接受）；
      - 自动播放中关闭页面：服务端完成正在进行的这一轮并保存，然后停止，不自行继续推进。
      未选方案：不能接着玩（误刷新会丢掉整局）；“我的人生”列表（涉及身份，与存档分支一起以后再做）。
  - identity: summary-persistence
    nature: normative
    decision: accepted
    content: |
      人生总结（称号与总结文字）生成完成后写入人生存档；再次打开已结束的人生时显示已保存的内容，不重新调用 LLM（用户在 Propose 阶段确认）。
      结构上新增关系 life.summary writes life.save。
structure:
  elements:
    - identity: play.web
      kind: capability
      parent: project.root
      title: 游玩界面
      definition: 游玩界面是玩家与游戏交互的唯一入口：在浏览器中呈现开局页、游玩页（自动/手动推进、推一把输入框、成功率组成、流式显示事件文字）和总结页，并在调用失败时暂停、展示错误与重试入口；支持局域网内访问。它单独成为界面层，因为呈现与操作可以独立于游戏规则演进。它不计算任何游戏规则，规则结果全部来自玩法层。
    - identity: gameplay
      kind: layer
      parent: project.root
      title: 玩法层
      definition: 玩法层是游戏规则本身的集合，按玩法职责划分为角色开局、人生推进、推一把裁定、事件库、叙事撰写和人生总结。它把“游戏怎么玩”与“怎么显示”“用哪个外部服务、怎么存”隔开，只依赖基础层，不依赖界面层。它不包含页面呈现、外部服务供应商细节或存储格式。
    - identity: foundation
      kind: layer
      parent: project.root
      title: 基础层
      definition: 基础层为玩法层提供与供应商和存储方式无关的能力：判断接口、撰写接口、调用失败处理和人生存档。它的存在让更换 AI 模型、供应商或存储方式时玩法层无需改动，测试也可以在此接入假实现。它不依赖玩法层或界面层，也不包含任何游戏规则。
    - identity: character.creation
      kind: capability
      parent: gameplay
      title: 角色开局
      definition: 角色开局负责生成一局新人生的初始状态：本局种子、从随机给出的 10 个天赋中选 3 个、按 remake 方式分配属性点、5 项性格的点数分配及其开局随机上限 X。它独立成元素，因为开局规则只在人生开始前生效，与逐年推进无关。它不包含出生之后的任何推进。
    - identity: life.advance
      kind: capability
      parent: gameplay
      title: 人生推进
      definition: 人生推进负责把一局人生向前推进一年的完整流程：一年一轮、自动播放与手动推进、没推轮次的候选判断与加权抽取、命运方向的持续与权重影响、以种子决定随机结果、一轮作为原子整体生效（失败时回滚并按种子重放）、死亡与 100 岁上限，以及人生结束时触发总结。它是玩法层的主循环，把其他玩法元素串起来。它不包含推一把的成败裁定细则和事件文字的撰写。
    - identity: push.resolution
      kind: capability
      parent: gameplay
      title: 推一把裁定
      definition: 推一把裁定负责玩家推一把那一轮的裁定：9 岁起才允许推一把；根据 Jev 判断的难度、相关属性和相关性格按公式算出成功率 P；用本轮骰子决定成败；为成功和失败各匹配一个事件；没有合适事件时交给叙事撰写。它独立成元素，因为它是玩家意志与概率碰撞的核心规则，可以单独调整。它不撰写文字，也不处理没推的轮次。
    - identity: event.catalog
      kind: capability
      parent: gameplay
      title: 事件库
      definition: 事件库是预先准备的事件与天赋数据，以及用代码按条件筛选候选的规则：remake 的事件与天赋、前置条件（include/exclude）、按年龄区分的权重、事件对属性的影响，并按当前年龄、已发生事件、属性和天赋筛出约 30～50 个候选。它独立成元素，因为内容数据与筛选规则可以单独更新。它不包含 Jev 的判断，也不保存 LLM 现写的事件。
    - identity: story.writing
      kind: capability
      parent: gameplay
      title: 叙事撰写
      definition: 叙事撰写负责在某一轮中由 LLM 现写一个新事件：按已经确定的成败结果写文字，并让 Jev 从 -2/-1/0/+1/+2 中判定五项属性的变化档位、判断是否导致死亡。它独立成元素，因为 LLM 只负责写、不定数值的约束需要集中保证。它不决定成败，也不撰写人生总结。
    - identity: life.summary
      kind: capability
      parent: gameplay
      title: 人生总结
      definition: 人生总结负责一局结束后的总结：按 remake 方式由代码计算总分和评级，由 LLM 撰写人生称号与 100～200 字总结，列出每次推一把的记录，并允许在称号或总结生成失败时重试。它独立成元素，因为结局呈现与逐年推进的规则和失败处理都不同。它不参与人生过程中的推进。
    - identity: judge.port
      kind: capability
      parent: foundation
      title: 判断接口
      definition: 判断接口是玩法层提出类型化判断问题的抽象接口：支持选择题（Choice）、是非题（Noul）、打分题（Score），返回带概率的答案；同一次请求中的多个问题并行作答。当前由 Jev 实现，更换实现不影响玩法层。它不决定问什么问题，问题内容由使用方负责。
    - identity: writer.port
      kind: capability
      parent: foundation
      title: 撰写接口
      definition: 撰写接口是玩法层请求生成文字的抽象接口：给定事实与写作要求，以流式方式逐段返回文字。当前由 OpenAI Chat Completions 兼容的 LLM 实现，更换实现不影响玩法层。它不决定写什么内容，也不给出任何数值。
    - identity: call.failure
      kind: capability
      parent: foundation
      title: 调用失败处理
      definition: 调用失败处理是所有外部服务调用共用的失败规则：自动重试 2 次；Jev 请求超时 5 秒、LLM 首字超时 10 秒；最终失败时不降级为其他规则，向使用方报告“需玩家重试”。它独立成元素，因为“怎样算失败、重试几次”是全局统一策略。失败之后游戏怎么回应（整轮回滚、暂停、总结重试）由各使用方负责，不属于本元素。
    - identity: life.save
      kind: capability
      parent: foundation
      title: 人生存档
      definition: 人生存档负责一局人生完整记录的持久保存与读取：每局一个 JSON 文件，包含本局种子、初始状态、每年的事件和推一把记录；以整轮为单位原子提交；为将来的存档分支预留接口。它独立成元素，因为存储方式与推进规则可以各自演进。它不包含分支功能本身，本次只预留接口。
    - identity: project.root
      kind: project
      parent: null
      title: goFate!
      definition: goFate! 是一款快节奏的人生模拟网页游戏：一局约 10 分钟，玩家观看一个人从出生到死亡（或 100 岁）的一生，并可在任一年用文字“推一把”，游戏随之朝该方向发展。它是 Semantic Model 唯一的根，承载整体定位与全局承诺（每步等待 2～3 秒以内、AI 密钥只在服务端、可通过局域网游玩）。具体玩法规则、界面与基础能力由其下的界面层元素、玩法层与基础层精化，根不重复这些细节。
  relationships:
    - source: play.web
      kind: uses
      target: character.creation
    - source: play.web
      kind: uses
      target: life.advance
    - source: play.web
      kind: uses
      target: life.summary
    - source: character.creation
      kind: writes
      target: life.save
    - source: life.advance
      kind: uses
      target: event.catalog
    - source: life.advance
      kind: uses
      target: push.resolution
    - source: life.advance
      kind: uses
      target: judge.port
    - source: life.advance
      kind: writes
      target: life.save
    - source: life.advance
      kind: reads
      target: life.save
    - source: life.advance
      kind: triggers
      target: life.summary
    - source: push.resolution
      kind: uses
      target: event.catalog
    - source: push.resolution
      kind: uses
      target: story.writing
    - source: push.resolution
      kind: uses
      target: judge.port
    - source: story.writing
      kind: uses
      target: writer.port
    - source: story.writing
      kind: uses
      target: judge.port
    - source: life.summary
      kind: reads
      target: life.save
    - source: life.summary
      kind: uses
      target: writer.port
    - source: judge.port
      kind: governed-by
      target: call.failure
    - source: writer.port
      kind: governed-by
      target: call.failure
    - source: life.summary
      kind: writes
      target: life.save
  elementKinds:
    - identity: project
      contract: required
      contractFormat: business-specification
      root: true
      parents: []
      children:
        - layer
        - capability
    - identity: layer
      contract: required
      contractFormat: business-specification
      parents:
        - project
      children:
        - capability
    - identity: capability
      contract: required
      contractFormat: business-specification
      parents:
        - project
        - layer
      children: []
  relationshipKinds:
    - identity: uses
      sourceKinds:
        - capability
      targetKinds:
        - capability
    - identity: reads
      sourceKinds:
        - capability
      targetKinds:
        - capability
    - identity: writes
      sourceKinds:
        - capability
      targetKinds:
        - capability
    - identity: triggers
      sourceKinds:
        - capability
      targetKinds:
        - capability
    - identity: governed-by
      sourceKinds:
        - capability
      targetKinds:
        - capability
<!-- XIRANG:SEMANTIC_MODEL_BASELINE
modelState: present
objects:
  element-kind:project:
    identity: project
    contract: optional
    root: true
    body: The single Project Root of the Semantic Model.
  element:project.root:
    declaration:
      identity: project.root
      kind: project
      parent: null
      title: goFate!
      definition: goFate! 是一款快节奏的人生模拟网页游戏：一局约 10 分钟，玩家观看一个人从出生到死亡（或 100 岁）的一生，并可在任一年用文字“推一把”，游戏随之朝该方向发展。它是 Semantic Model 唯一的根，承载整体定位与全局承诺（每步等待 2～3 秒以内、AI 密钥只在服务端、可通过局域网游玩）。具体玩法规则、界面与基础能力由其下的界面层元素、玩法层与基础层精化，根不重复这些细节。
    sections: []
  identity:call.failure: null
  identity:capability: null
  identity:character.creation: null
  identity:event.catalog: null
  identity:foundation: null
  identity:gameplay: null
  identity:governed-by: null
  identity:judge.port: null
  identity:layer: null
  identity:life.advance: null
  identity:life.save: null
  identity:life.summary: null
  identity:play.web: null
  identity:push.resolution: null
  identity:reads: null
  identity:story.writing: null
  identity:triggers: null
  identity:uses: null
  identity:writer.port: null
  identity:writes: null
-->
