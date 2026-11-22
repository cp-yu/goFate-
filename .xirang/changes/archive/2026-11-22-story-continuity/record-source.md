---
entity: confirmed-design-record
semanticModelFingerprint: 92587e5f29494f16ff3123a9b18722e6b653fcde2bf78910a6e65dc69d17b252
---
schemaVersion: 4
context: change
relatedIdentities:
  - life.advance
  - push.resolution
  - story.writing
  - event.catalog
  - life.summary
entries:
  - identity: problem-evidence
    nature: informative
    decision: accepted
    content: |
      证据局 9cff8a517fbe659656cb8a9b（女孩，智力10 家境10，野心5 自律5，31 岁死亡）。用户确认的问题：
      1. 剧情不合逻辑：LLM 写的经历与事件库后续事件对不上。例：17 岁 S 赛冠军、19 岁 2000 万年薪之后，20 岁起是“你经常用微博”“平平淡淡”，冠军身份消失；29 岁突然考公务员（Jev 判“十拿九稳”95%）。另例（用户补充）：9 岁推“准备电竞事业”、14 岁加入电竞俱乐部之后，15 岁事件库仍给出“你考到了一所重点高中”。
      2. 大量无事发生：21～28 岁 8 年中 6 年是“平平淡淡，没有什么特别的事”。
      3. 成功率偏高：最低也有 50% 左右。
      原因分析（代码证据）：
      - LLM 写的事件不进入事件库状态（state.events 只记录事件库事件），remake 的 EVT?[...] 前置条件链（升学、工作、结婚）接不上；按该局状态计算，22 岁候选只有 3 个且全是填充事件（平平淡淡 / 小事烦心 / 顺风顺水），20、25 岁候选是泛泛事件且多被 Jev 合理性判断筛掉。
      - 没推年份的 Jev 问题只问“是否合理”，不问“是否符合玩家已推动的人生走向”，所以“考到重点高中”这种与电竞方向冲突但并非不可能的事件能通过。
      - 推一把的难度问题要求 Jev“结合他的属性、性格、天赋和经历”判断难度，公式又再加属性修正 (属性-5)×4%（±20%）与性格修正 性格×2%（±10%），属性被算两次；该局每次推一把固定 +30%，“很难”=50%，“几乎不可能”=35%。
  - identity: fix-trigger-wording
    nature: normative
    decision: accepted
    content: |
      本次 Change 顺手修正措辞：life.advance 定义（“人生结束时触发总结”）、life.summary 业务逻辑（“人生结束时由人生推进触发”）、relationships/triggers.yaml（life.advance triggers life.summary）与实现不一致。实际是游玩界面在看到人生结束后请求生成总结，推进这一轮不生成总结。模型改为与实现一致。
  - identity: user-idea-llm-batch
    nature: normative
    decision: accepted
    content: |
      方向选定：每局剧情池（用户选择方案 A）。
      - 推一把需要 LLM 写事件时，分两次请求：第一次只写当年事件（流式显示，保持首字快）；第二次请求写这局剧情池的后续事件（接下来几年可能发生的一批事件，每个带适用年龄），后续几年都能用上。
      - 没推的年份里，剧情池事件与事件库候选一起交给 Jev 判断后加权抽取；判断标准从“是否合理”改为“合理并且符合目前的人生走向”。
      - 跨局持久库建立在剧情池之上（另见 user-idea-persist-library）。
      被否决的方案：B 把 LLM 事件映射回事件库状态（remake 多半没有对应的事件链，接上的常是另一条人生）；C 推过之后每年都由 LLM 写（每年等 2～3 秒，成本高）。
  - identity: user-idea-persist-library
    nature: normative
    decision: excluded
    content: |
      跨局持久库（LLM 事件入库）本次不做，后续再做（用户原话：“这个后面再做。现在看起来不是很必要。”）。
      已讨论但未定的推荐，供以后参考：只考虑真正发生过的 LLM 事件（被抽中的剧情池事件、没推年份 LLM 当场写的事件），推一把的行动 / 结果事件不入库；提交后后台判断“不依赖这个人的特殊经历、换一个同年龄的人也可能发生”≥ 0.8 入库（判断方 Jev 或 LLM 未定）；入库事件带适用年龄，作为事件库一侧候选，权重 1，仍需通过“合理并符合走向”判断，属性影响抽中时判断。
  - identity: push-percent-calibration
    nature: normative
    decision: accepted
    content: |
      推一把的成功率直接由 Jev 给出（用户原话：“jev本身就可以考虑属性。所以不需要再修正了。”“如果可以用jev的输出就好了，修正也不用考量。”；实验后用户选择 B7）。
      - 删除“难度基础值 + 属性修正 + 性格修正”公式，以及难度档位、相关属性、相关性格与方向的 Jev 问题。
      - 用一个 Jev Score 问题：“结合他的属性、性格、天赋和经历，他做成这件事的把握有多大？”（多年目标见分晓时还结合目标期间的进展）。7 个等级（情境描述）与代表值：
        1. 这件事完全超出他的条件，像他这样的人从来没有谁做到过 —— 1
        2. 这件事对他来说极难，像他这样的人里万里挑一才有人做到 —— 5
        3. 这件事对他来说很难，像他这样的人大多会失败，只有少数能做到 —— 20
        4. 成败难料，像他这样的人做这件事，成功和失败的都很常见 —— 50
        5. 这件事对他来说比较容易，像他这样的人多数能做到 —— 80
        6. 这件事对他来说很容易，像他这样的人几乎都能做到，只有意外才会失败 —— 95
        7. 这件事对他来说是顺理成章的事，没有失败的可能 —— 99
      - 成功率 P = Σ（各等级概率 × 代表值），限定 2%～98%；骰子 R < P 成功（R 恰好等于 P 算失败），骰子仍由“本局种子 + 年龄”决定。
      被否决：A Noul（上限约 0.86，“交朋友”类挤在 55% 左右）；C 百分比区间加权（整体偏保守）；C2 最高区间 + 微调（低端压扁、区间切换时跳动大）；保留公式并减半修正幅度。
  - identity: pool-generation-timing
    nature: normative
    decision: accepted
    content: |
      剧情池生成时机（用户选择方案 1）：
      - 这一年先提交：当年事件、属性变化、骰子结果都已保存，界面照常显示。
      - 服务端随即在后台生成剧情池；下一轮开始前等它完成（自动播放 7 秒停顿期间大多已完成；手动模式立即点“下一年”可能多等几秒）。
      - 剧情池重试后仍最终失败：不暂停游戏，下一年只用事件库候选，下次需要时再生成。
      - 后台生成期间服务重启导致剧情池丢失：按失败处理。
      理由：“失败即暂停不降级”针对决定结果的调用（Jev 判断、骰子、当年事件）；剧情池只为后续年份补充素材，缺失时退回现有效果而非出错。
      被否决：2 同一轮内串行（文字已显示却要等更久，剧情池失败会让已显示文字作废）；3 失败即暂停（为补充素材打断玩家不值得）。
  - identity: pool-refill-idle
    nature: normative
    decision: accepted
    content: |
      剧情池续写与没推年份的 LLM（用户选择方案 2，并补充同步写当年事件）：
      - 后台续写：每一轮提交后检查剧情池，适用于接下来几年的未用事件不够时，后台再写一批；方式同 pool-generation-timing（不阻塞、最终失败不暂停）。
      - 没推的年份也可以调用 LLM：Jev 判断今年没有任何合适的事件时，由 LLM 当场写当年事件（流式显示，这一年多等首字 2～3 秒），属性影响与是否死亡仍由 Jev 判定。这取代现有的“都不合理时取合理度最高的 3 个”兜底。
      - 由此修改既有规则“没推的年份不调用 LLM”：没推的年份只有在没有合适事件时才同步等待 LLM；剧情池续写在后台进行，不让玩家等待。
      被否决：1 不补写（剧情池用完后再次断线）；3 只在当年同步补写（每次都要等，且只救当年）。
  - identity: filler-events
    nature: normative
    decision: accepted
    content: |
      填充事件规则（用户确认，原话）：“填充事件可以出现，但上一年已经是填充事件时，今年一定不能是填充事件。同时如果是去年不是填充事件，今年只有填充事件，这里应该50%掷色子，程序判断是否直接LLM生成。”
      规则展开：
      - 上一年是填充事件：今年排除所有填充事件；没有其他合适事件时由 LLM 写当年事件。
      - 上一年不是填充事件，今年合适的只剩填充事件：程序掷一次骰子（由“本局种子 + 年龄”决定，可重放），50% 从填充事件中抽取，50% 由 LLM 写当年事件。
      被否决：1 填充事件照常算合适（仍会连续无事发生）；2 填充事件一律不算合适（当场等 LLM 的年份过多）。
  - identity: pool-start
    nature: normative
    decision: accepted
    content: |
      剧情池从第一次推一把之后开始维护；从没推过的人生不生成剧情池，完全走 remake 事件链。
      “没有合适事件就由 LLM 写当年事件”与填充事件规则对所有人生都生效（不论是否推过）。
  - identity: filler-list-and-mixing
    nature: normative
    decision: accepted
    content: |
      - 填充事件名单固定为 7 个：10069 平平淡淡，没有什么特别的事；10070 可能是运气不佳，这年里有好多小事让你烦心；10071 比较顺风顺水，快乐的一年；10273 普通的家庭生活；10274 你感觉生活越来越无趣，你很怀念小时候；10588、10589 无事发生（特定天赋）。“你的胃口越来越小，感觉时间过得越来越快”这类带年龄感的事件不算填充事件。
      - 上一年不是填充事件、今年还有非填充的合适事件时，填充事件照常按权重参与抽取。
  - identity: pool-shape
    nature: normative
    decision: accepted
    content: |
      剧情池的形态与生命周期（用户确认；数量与覆盖范围经两轮修订）：
      - 每批 6 个事件，正反生成：正面 3 个、负面 3 个；覆盖接下来 3 年（平均每年 2 个）；每个事件带最早、最晚适用年龄。
      - 抽中一次就移出剧情池；适用年龄过了还没用上就作废。
      - 推一把之后生成的新一批替换剩下的旧事件（方向变了）。
      - 适用于接下来 2 年的未用事件少于 2 个时，后台续写一批。
      用户原话：“6个事件太少了，应该10个，正反生成。”“推一把就替换可以的。”随后：“感觉不用这多了，生成两三年的就够了，不然往后一开始生成的事件可能不太合理了。”“数量少一些，生成也能快一点。”最终确认 6 个 / 3 年。
  - identity: long-push
    nature: normative
    decision: accepted
    content: |
      长期目标（用户提出）：“用户推的输入，可能是一个长时间的行为，不是一年可以完成的。”（例：证据局中 14～19 岁连续推电竞、青训、S 赛、高考，实为一个持续多年的目标。）
      裁定方式（用户原话）：“不需要一次掷筛，完全可以jev根据历史进程+当前掷筛判断结果。”
      - 推的当年由 Jev 判断这是“当年见分晓”还是“多年目标”。
      - 多年目标：推的当年不掷骰决定最终结果。
      - 见分晓的那一年（何时见分晓见 long-push-due-age），Jev 结合这期间的历史进程给出成功率（B7，见 push-percent-calibration），再当场掷骰决定结果。
      被否决：A 推的当年一次掷骰、到期揭晓；B 分阶段每年掷骰；C 一次掷骰当场公布。
      （本条经用户允许按后续确认改写：去掉了“到期那一年”“判断成功率的组成”的旧说法。）
  - identity: long-push-details
    nature: normative
    decision: accepted
    content: |
      多年目标细节（用户逐条确认）：
      1. 时长：最长 10 年；没有固定到期时间，见 long-push-due-age（用户原话：“到期时间有点问题，没那么死板。尤其是高考这种固定人生节点的。”）。
      2. 当年见分晓的推一把：当场由 Jev 给出成功率（B7）、掷骰，结果事件由 LLM 写。
      3. 多年目标的第一年也是有动作的（用户原话：“第一年也是有动作的，进行中这个可以呈现。”）：当年不掷骰，由 LLM 写这一年玩家推动的行动事件；界面呈现“进行中：<目标>”。
      4. 见分晓那一年：不走普通抽取；Jev 结合期间历史给出成功率（B7）→ 掷骰 → 结果事件由 LLM 写。
      5. 进行中再推：当年见分晓的推一把不影响进行中的目标；新的多年目标替换旧目标，旧目标作废、不出结果事件；同一时间最多一个多年目标。
      （本条经用户允许按后续确认改写：去掉了“N 岁见分晓”“公式”“事件库有合适的就用”的旧说法。）
  - identity: long-push-due-age
    nature: normative
    decision: accepted
    content: |
      多年目标没有固定到期时间（用户原话：“其实这里本质是实现目标，时间肯定是不固定的。”“进行中显示长期目标即可，不用什么到期时间，jev自己判断什么时候能实现，什么时候这个过期。”）
      - 界面只显示“进行中：<目标>”，不显示到期年龄。
      - 进行中不显示估算成功率。
      - 每年由 Jev 判断：这个目标今年是否到了见分晓的时候（实现与否的时刻）；是否已经过期（见 goal-judge-owner）。见分晓时按 long-push-details 第 4 条裁定（结合期间历史由 Jev 给出成功率 B7 → 掷骰 → 结果事件由 LLM 写）。
      - 目标最长 10 年（long-push-details 第 1 条）。
      （本条经用户允许按后续确认改写：去掉了“公式”的旧说法。）
  - identity: goal-judge-owner
    nature: normative
    decision: accepted
    content: |
      多年目标的每年判断由 Jev 负责，并放进当年同一次 Jev 请求（与候选事件判断等问题一起提问），不额外增加请求和等待（用户原话：“A可以，另外这完全可以放到同一个调用中。”）。
      - 两个问题：今年是否到了这个目标见分晓的时候；这个目标是否已经不可能或被放弃（过期）。
      - 阈值：见分晓 ≥ 0.7；过期 ≥ 0.8。
      - 过期时写一条事件交代（例：“你渐渐放下了电竞梦”），目标结束。
      - 第 10 年仍未见分晓：当年强制见分晓。用户原话：“最长10年，看起来ok，因为10年可以有结果了，即使是目标的一部分，然后这个时候用户完全可以自己输入新的目标，继续旧的目标。”——结果可以是目标的一部分（阶段性结果）；之后玩家可以推一个新的目标来延续旧目标。
      被否决：由 LLM 在写剧情池时规划见分晓时刻（剧情池在后台、可能失败、只覆盖 5 年）。
  - identity: push-always-llm
    nature: normative
    decision: accepted
    content: |
      推一把当年的事件一律由 LLM 写，不再判断事件库候选的契合度（删除现有“契合度 ≥ 0.75 采用事件库事件”的路径）。适用于当年见分晓的推一把、多年目标第一年的行动事件、以及目标见分晓时的结果事件。
      理由：玩家输入具体，事件库事件很少能准确表达（证据：9 岁推“准备电竞事业”采用了“信息课上，你和同学玩可以联机的游戏”）；推一把本来就会触发剧情池生成；连贯性由剧情池与“符合走向”的判断接管。
      代价：推一把那年总要等首字 2～3 秒。
      这一条修订了 long-push-details 第 4 条中“事件库有合适的就用”的说法：结果事件一律由 LLM 写。
  - identity: idle-draw-sources
    nature: normative
    decision: accepted
    content: |
      没推年份的抽取（用户确认）：
      1. “符合走向”：有进行中的目标时 = 该目标 + 最近经历；没有目标时 = 最近经历。每个候选只问 Jev 一个问题“这件事合理，并且符合他现在的人生走向吗”，≥ 0.7 为合格。
      2. 删除现有的命运方向机制（推一把后 5 年内相关事件权重 ×2），由多年目标与剧情池接管；当年见分晓的推一把不留 5 年方向，后续影响由推完后重新生成的剧情池体现。
      3. 两个来源都有合格事件时，先掷骰（本局种子 + 年龄决定）50% 决定今年用事件库还是剧情池，再在选中的一边按权重抽；只有一边有合格事件就用那一边。剧情池事件权重相同。
      目的：让事件库的世界事件（父母去世、社会新闻、结婚等）继续与个人剧情线交替出现。
      与填充事件规则的关系见 filler-events（填充事件只来自事件库）。
  - identity: pool-event-effects
    nature: normative
    decision: accepted
    content: |
      剧情池事件被抽中的那一年，再由 Jev 判断它的属性影响与是否死亡（与现有 LLM 事件相同的判断方式与阈值：死亡 ≥ 0.8）。代价：这一年多一次 Jev 请求，约几百毫秒。
      被否决：写剧情池时在后台预先判断属性影响（是否死亡与当时状态有关，提前判断不准）。
  - identity: jev-percent-experiment
    nature: informative
    decision: accepted
    content: |
      实验（jev-1.14.0，104 次请求，每个场景重复 3 次，文件在 /tmp/jev-percent-exp/）：比较 Jev 直接给出推一把成功率的几种方式。人物：证据局女孩（智力10、野心5、自律5、天赋 1039 与游戏相关）、普通人、弱人物等。
      - A Noul（“他会成功做到X”）：4～81%，上限约 0.86，容易的事只有 55～72%；“交到一个新朋友”三种人物都在 54～57%（挤在中间）。
      - B7 Score（7 个描述等级，代码按各等级概率 × 等级代表值 [1,5,20,50,80,95,99] 求期望）：2～93%，只有 2 对落在 40～60；区分度最好（交朋友 69/82/74）；重复波动大多 ±3 个百分点，最大 6。
      - C 百分比区间 Choice（7 个区间，概率加权求和）：2.5～88%，没有被拉向中间；整体偏保守（交朋友 49/60/55，期末及格普通人 61）。
      - C2（取置信度最高的区间再按其他区间微调）：低端挤在 2.5～4%（考清华四种人物 3.9/3.7/3.2/2.6），最高区间切换时跳动 ±7～13 个百分点；不如 C。
      - 每次请求约 240 ms。
      关键场景（B7 / C / A）：17 岁拿 S 赛冠军——女孩 30/30/33，普通人 4/3/5（现行公式女孩 50%）；12 岁考清华——女孩 27/18/24，普通人 13/6/12；29 岁考公务员——女孩 92/88/81，普通人 44/31/37。
      局限：没有“正确成功率”的标准答案；比较人物的经历是编造的；只测了一个 Jev 版本。
  - identity: push-display
    nature: normative
    decision: accepted
    content: |
      推一把成功率的展示（用户确认）：
      - 当年见分晓的推一把：“你推了一把：「去考清华」——很难：像她这样的人大多会失败（成功率 30%）✗”；等级取 Jev 判断最可能的那一级。
      - 多年目标进行中：只显示“进行中：<目标>”，不显示成功率。
      - 多年目标见分晓那年：同上格式，并标明是哪个目标的结果。
      - 总结页推一把记录保持“9 岁 去考清华（30%）✓”格式。
      - 不再显示基础值、属性、性格组成（如“智力 8 → +12%”）。
  - identity: old-saves
    nature: normative
    decision: accepted
    content: |
      旧存档不迁移（用户原话：“不迁移，反正就一把。删除了。”）。存档格式版本升一级；打开旧版本存档时提示“这局人生来自旧版本，无法继续”，并提供“开新局”入口。
  - identity: pool-wait-limit
    nature: normative
    decision: accepted
    content: |
      下一轮开始前等待后台剧情池生成最多 15 秒；超时则放弃这次生成，按剧情池失败处理（这一年只用事件库候选，下次需要时再生成）。最坏情况下推一把后约 20 秒内（7 秒自动播放停顿 + 等待）出现下一年。
  - identity: verification-plan
    nature: normative
    decision: accepted
    content: |
      验证方案（用户确认）：
      单元测试（Vitest，tests/unit，权威测试集）：
      - 删除被取代的测试：push.test 中公式 38%、修正上下限、属性无关、契合度 0.75 采用事件库；advance.test 中全低于 0.7 取前 3、命运方向 ×2 与 5 年有效期、推一把替换命运方向、推一把采用事件库事件。保留 R 等于 P 算失败、骰子由种子决定。
      - 新增（边界值）：B7 期望值计算与 2%/98% 上下限、推一把不问契合度一律交 LLM；符合走向 0.7 入选 / 0.69 不入选、有目标时走向含目标；填充事件——上一年填充则今年必不是、上一年非填充且只剩填充时 50% 骰子两种结果且可重放、没有合适事件时 LLM 当场写；两个来源都有时 50% 骰子、只有一边时用那一边；剧情池——没推过不生成、推一把后生成并替换、每批 6 个正反各 3、抽中移出、过期作废、接下来 2 年少于 2 个时续写、失败不暂停、最多等 15 秒（假时钟）、剧情池丢失按失败、抽中时 Jev 判断属性影响与死亡（0.8）；多年目标——当年不掷骰并显示进行中、见分晓 0.7 / 过期 0.8 与候选判断在同一次 Jev 请求（数请求次数）、见分晓用 B7 掷骰且结果由 LLM 写、过期写一条交代事件、第 10 年强制见分晓、当年见分晓的推一把不影响目标、新多年目标替换旧目标；旧版本存档有明确提示。
      浏览器测试（Playwright，tests/e2e）：修改成功率显示为“等级 + 成功率”；新增多年目标“进行中”显示与一次 LLM 当场写的没推年份。
      一次性验证：npm run verify:providers 用真实 Jev/LLM 跑约 60 年并推一个多年目标，记录剧情池生成耗时、没推年份 LLM 当场写的首字时间、填充事件连续次数（应不超过 1）、目标见分晓年份、B7 成功率是否合理；用户手动玩一局主观检查连贯性。
  - identity: risks
    nature: informative
    decision: accepted
    content: |
      风险：
      - LLM 成本与次数增加（剧情池后台续写、没推年份可能当场写），一局从“每次推一把 1 次”变为十几次。
      - 剧情池需从 LLM 文字中解析（6 个事件、年龄范围、正反），格式不对按失败处理，可能导致剧情池经常为空；实现时用 verify:providers 实测成功率。
      - 骰子仍由种子决定，但事件来源取决于 LLM 输出；“同一种子整局重放相同”只在 Jev/LLM 输出相同的前提下成立（测试用假 Jev/LLM 保证）。
      - 一次 Jev 请求的问题变多（候选最多 50 + 剧情池最多 6 + 目标 2 题），实验单次约 240 ms，需实测。
  - identity: model-impact
    nature: normative
    decision: accepted
    content: |
      语义模型改动（用户确认）：
      - 新增 story.pool（剧情池，capability，parent gameplay）：负责剧情池的整个生命周期（从第一次推一把后开始、每批 6 个正反各 3、覆盖 3 年、推一把后替换、抽中移出、过期作废、续写条件、后台生成、失败不暂停、最多等 15 秒、抽中时的属性影响与死亡判断）。理由：与“推进一年”“写一个事件”是不同职责，可单独调整；放进 life.advance 会过于臃肿；符合玩法层按职责划分。
      - 修改定义与契约：push.resolution（B7 成功率、删除公式、不再匹配事件库事件、多年目标）；life.advance（删除命运方向、“合理并符合走向”、填充事件规则、两个来源 50% 选择、同一次 Jev 请求判断目标、没有合适事件时 LLM 当场写、总结由界面请求）；story.writing（写推一把的行动与结果事件、没推年份当场写的事件、剧情池的一批事件，只写文字不定数值）；event.catalog（填充事件名单）；life.summary（措辞修正、推一把记录格式）；play.web（成功率显示、“进行中：目标”、旧存档提示）；gameplay（定义中的子元素列表加上剧情池）。
      - 关系：新增 life.advance uses story.pool、story.pool uses story.writing、story.pool uses judge.port、story.pool reads life.save、story.pool writes life.save；删除 life.advance triggers life.summary、push.resolution uses event.catalog；删除不再使用的关系类型 triggers。
      被否决：不新增元素，把剧情池拆进 story.writing 与 life.advance（规则散落两处）。
  - identity: goal-edge-cases
    nature: normative
    decision: accepted
    content: |
      多年目标的边界情况（用户确认）：
      1. 推的当年由 Jev 判断这是“当年见分晓”还是“多年目标”，与 B7 等问题放在同一次请求。
      2. 目标过期那一年：交代过期的事件就是这一年的事件（由 LLM 当场写），不再普通抽取。
      3. 同一年见分晓（≥ 0.7）与过期（≥ 0.8）同时成立：按见分晓处理。
      4. 推一把的那一年不做目标判断；见分晓与过期判断、第 10 年强制见分晓都顺延到下一个没推的年份。用户的理解（原话）：“就像是玩家发现目标还没做到，力挽狂澜”——目标进行中再推一把，相当于玩家出手挽救；这次推一把的事件进入经历，见分晓时 Jev 结合期间历史判断时会考虑到它。
      5. 总结页的目标记录：见分晓“12～18 岁 考清华（30%）✓”；过期“12～15 岁 考清华（放弃）”；死亡时仍在进行“12 岁起 考清华（未见分晓）”。
structure:
  elements:
    - identity: story.pool
      kind: capability
      parent: gameplay
      title: 剧情池
  relationships:
    - source: life.advance
      kind: uses
      target: story.pool
    - source: story.pool
      kind: uses
      target: story.writing
    - source: story.pool
      kind: uses
      target: judge.port
    - source: story.pool
      kind: reads
      target: life.save
    - source: story.pool
      kind: writes
      target: life.save
    - source: life.advance
      kind: triggers
      target: life.summary
      removed: true
    - source: push.resolution
      kind: uses
      target: event.catalog
      removed: true
  elementKinds: []
  relationshipKinds:
    - identity: triggers
      removed: true
<!-- XIRANG:SEMANTIC_MODEL_BASELINE
modelState: present
objects:
  element-kind:capability:
    identity: capability
    contract: required
    contractFormat: business-specification
    parents:
      - layer
      - project
    children: []
    body: 一项可独立解释和验证的具体职责，由稳定的输入、输出、规则和不变量构成。它不是代码文件、单个函数或外部供应商；demo 阶段不再向下精化。
  element-kind:layer:
    identity: layer
    contract: required
    contractFormat: business-specification
    parents:
      - project
    children:
      - capability
    body: 按架构层组织一组职责元素的分组。Layer 的 Contract 只表达这一层的边界、对其他层的依赖方向和层内共同约束，不重复子级职责元素的规则细节。
  element-kind:project:
    identity: project
    contract: required
    contractFormat: business-specification
    root: true
    parents: []
    children:
      - capability
      - layer
    body: Semantic Model 中唯一的 Project Root，表达游戏整体定位与全局承诺；其下一层按“层”划分为界面层元素、玩法层与基础层，不重复子级规则细节。
  element:call.failure:
    declaration:
      identity: call.failure
      kind: capability
      parent: foundation
      title: 调用失败处理
      definition: 调用失败处理是所有外部服务调用共用的失败规则：自动重试 2 次；Jev 请求超时 5 秒、LLM 首字超时 10 秒；最终失败时不降级为其他规则，向使用方报告“需玩家重试”。它独立成元素，因为“怎样算失败、重试几次”是全局统一策略。失败之后游戏怎么回应（整轮回滚、暂停、总结重试）由各使用方负责，不属于本元素。
    sections:
      - name: Scope and Non-goals
        body: 调用失败处理 SHALL 规定所有外部调用共用的失败规则：怎样算失败、重试几次、最终失败时报告什么。失败之后游戏怎么回应，由各使用方负责。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 每次外部调用最多自动重试 2 次，共 3 次尝试。
          - 判断接口每次尝试的超时为 5 秒；撰写接口每次尝试 SHALL 在 10 秒内收到第一段文字，否则视为超时。
          - 超时、网络错误、限流或服务过载、服务端错误可以重试；密钥或配置错误、请求格式错误不重试，直接最终失败。
          - 最终失败时，SHALL 向使用方报告“需玩家重试”及原因，MUST NOT 返回降级或伪造的结果。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 密钥缺失或无效时，SHALL 在第一次尝试后就最终失败，原因中指出配置问题。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证重试次数和不重试的情形。
        acceptanceCases:
          - name: 第 3 次尝试成功
            body: |-
              - **WHEN** 一次判断调用前两次超时，第三次成功
              - **THEN** 使用方得到第三次的回答，不感知到失败
          - name: 3 次都失败
            body: |-
              - **WHEN** 一次判断调用 3 次尝试都超时
              - **THEN** 使用方收到“需玩家重试”，没有任何回答
          - name: 密钥错误不重试
            body: |-
              - **WHEN** 撰写调用返回密钥无效
              - **THEN** 只尝试 1 次，立即报告最终失败，原因指出密钥配置有误
  element:character.creation:
    declaration:
      identity: character.creation
      kind: capability
      parent: gameplay
      title: 角色开局
      definition: 角色开局负责生成一局新人生的初始状态：本局种子、从随机给出的 10 个天赋中选 3 个、按 remake 方式分配属性点、5 项性格的点数分配及其开局随机上限 X。它独立成元素，因为开局规则只在人生开始前生效，与逐年推进无关。它不包含出生之后的任何推进。
    sections:
      - name: Scope and Non-goals
        body: 角色开局 SHALL 生成一局新人生的初始状态，并创建这局人生的记录。出生之后的推进不属于开局。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          **两步开局**

          1. 开局时生成本局种子，并由种子决定：随机给出的 10 个天赋、性格上限 X。这些内容展示给玩家。
          2. 玩家提交天赋选择、属性分配和性格分配；全部校验通过后，创建人生记录（人生 ID、种子、初始状态）并写入人生存档，返回人生 ID。人生从 0 岁那一轮开始推进。

          **天赋**

          从 remake 的非独占天赋中，按稀有度 0/1/2/3 的权重 889/100/10/1 不重复抽取 10 个。玩家 SHALL 恰好选择 3 个；天赋之间的互斥、替换和额外属性点按 remake 天赋规则处理。

          **属性**

          颜值、智力、体质、家境四项共分配 20 点，加上所选天赋带来的额外点数；每项为 0～10 的整数，可用点数 MUST 全部分配完。快乐初始为 5。

          **性格**

          5 项性格各取 -5～5 的整数，5 项之和 MUST ≤ X。X 由种子在 -3～8 的整数中等概率取一个。

          | 性格 | 正值一端 | 负值一端 |
          |---|---|---|
          | 野心 | 追求成功和地位 | 颓废、安于现状 |
          | 冒险 | 敢冒风险、爱尝鲜 | 胆小怕事 |
          | 情义 | 重感情 | 冷漠自私 |
          | 自律 | 能坚持、有计划 | 放纵 |
          | 叛逆 | 挑战规则 | 顺从、随大流 |
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 以下任一情况 SHALL 拒绝提交并说明原因，不创建人生：天赋不是恰好 3 个，或选了不在这 10 个之内的天赋；属性有一项超出 0～10，或点数没有分配完、分配超出；性格有一项超出 -5～5 或不是整数；性格之和大于 X。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证性格上限、天赋数量和属性分配。
        acceptanceCases:
          - name: X=2 时的合法分配
            body: |-
              - **WHEN** X=2，玩家分配野心 3、冒险 2、情义 -2、自律 1、叛逆 -2
              - **THEN** 总和为 2，开局成功
          - name: X=2 时超出上限
            body: |-
              - **WHEN** X=2，玩家分配野心 5、冒险 3，其余为 0
              - **THEN** 总和为 8，大于 X，开局被拒绝
          - name: 全部为 -5
            body: |-
              - **WHEN** X=2，玩家把 5 项性格都设为 -5
              - **THEN** 总和为 -25，不超过 X，开局成功
          - name: 天赋必须选 3 个
            body: |-
              - **WHEN** 玩家从 10 个天赋中只选了 2 个
              - **THEN** 开局被拒绝，提示需要选择 3 个
          - name: 属性点必须分完
            body: |-
              - **WHEN** 没有天赋额外点数，玩家只分配了 18 点
              - **THEN** 开局被拒绝，提示还有 2 点未分配
  element:event.catalog:
    declaration:
      identity: event.catalog
      kind: capability
      parent: gameplay
      title: 事件库
      definition: 事件库是预先准备的事件与天赋数据，以及用代码按条件筛选候选的规则：remake 的事件与天赋、前置条件（include/exclude）、按年龄区分的权重、事件对属性的影响，并按当前年龄、已发生事件、属性和天赋筛出约 30～50 个候选。它独立成元素，因为内容数据与筛选规则可以单独更新。它不包含 Jev 的判断，也不保存 LLM 现写的事件。
    sections:
      - name: Scope and Non-goals
        body: 事件库 SHALL 提供 remake 的事件与天赋数据，并按规则形成每一年的候选事件。Jev 的判断不属于事件库；LLM 现写的事件只记入当局人生，MUST NOT 加入事件库。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          **数据**

          数据来自 remake 上游（MIT 许可，保留版权声明）：事件文本、前置条件、对属性和生命值的影响（颜值、智力、体质、家境、快乐、生命）、后续分支；天赋；每个年龄的事件池，其中每条事件带有该年龄的权重（未标注时为 1）和优先级分层。

          **候选集**

          给定年龄和当前人生状态，SHALL 按以下步骤形成候选集：

          1. 用前置条件过滤该年龄的事件池。
          2. 选出“有符合条件事件”的最高优先级层。
          3. 这一层符合条件的事件超过 50 条时，用本局种子从中等概率抽取 50 条；不超过 50 条时全部入选。
          4. 每条候选带上它在该年龄的权重。

          **结算**

          事件对属性、生命值的影响以及后续分支，SHALL 按 remake 规则结算。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 没有任何符合条件的事件时，SHALL 返回空候选集，由使用方处理。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证分层、上限和可重放。
        acceptanceCases:
          - name: 超过 50 条时随机抽 50 条
            body: |-
              - **WHEN** 某年龄最高可用层有 120 条符合条件的事件
              - **THEN** 候选集恰好 50 条；同一种子、同一年龄重放，得到同样的 50 条
          - name: 必然事件层优先
            body: |-
              - **WHEN** 某年龄有一层优先级更高的必然事件符合条件
              - **THEN** 候选集只来自这一层，低优先级层的事件不进入候选
  element:foundation:
    declaration:
      identity: foundation
      kind: layer
      parent: project.root
      title: 基础层
      definition: 基础层为玩法层提供与供应商和存储方式无关的能力：判断接口、撰写接口、调用失败处理和人生存档。它的存在让更换 AI 模型、供应商或存储方式时玩法层无需改动，测试也可以在此接入假实现。它不依赖玩法层或界面层，也不包含任何游戏规则。
    sections:
      - name: Scope and Non-goals
        body: 基础层 SHALL 为玩法层提供与供应商和存储方式无关的能力：判断接口、撰写接口、调用失败处理和人生存档。基础层不包含任何游戏规则。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 基础层 MUST NOT 依赖玩法层或界面层。
          - 更换判断或撰写的供应商、模型或存储实现时，SHALL 只改动基础层，玩法层不需要改动。
          - 判断接口和撰写接口的每一次外部调用 SHALL 受调用失败处理统一约束。
          - 外部服务的地址、模型和密钥 SHALL 通过服务端配置提供。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 所需配置缺失时，相关接口的调用 SHALL 明确报错并指出缺少哪一项，不返回伪造的结果。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证接口可以替换。
        acceptanceCases:
          - name: 接入假实现
            body: |-
              - **WHEN** 测试在判断接口和撰写接口上接入假实现
              - **THEN** 玩法层不经修改即可运行一整局，不发出任何真实的外部网络请求
  element:gameplay:
    declaration:
      identity: gameplay
      kind: layer
      parent: project.root
      title: 玩法层
      definition: 玩法层是游戏规则本身的集合，按玩法职责划分为角色开局、人生推进、推一把裁定、事件库、叙事撰写和人生总结。它把“游戏怎么玩”与“怎么显示”“用哪个外部服务、怎么存”隔开，只依赖基础层，不依赖界面层。它不包含页面呈现、外部服务供应商细节或存储格式。
    sections:
      - name: Scope and Non-goals
        body: 玩法层 SHALL 承载全部游戏规则：开局、逐年推进、推一把裁定、事件库、叙事撰写和人生总结。页面呈现、外部服务供应商的细节和存储格式不属于玩法层。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 玩法层 SHALL 只通过基础层的接口使用外部判断、文字撰写和存储，MUST NOT 直接调用 Jev、LLM 供应商或文件系统。
          - 一局内所有随机结果 SHALL 由本局种子、年龄和用途共同决定：输入相同，重放结果也相同。
          - 使用判断接口的是非题（Noul）概率时，0.5 表示“是”与“否”可能性相当，MUST NOT 当作“是”的门槛；具体门槛由各玩法元素规定。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 判断接口或撰写接口报告“需玩家重试”时，玩法层 MUST NOT 用其他规则代替这次判断或撰写；本轮不生效，由推进与界面负责暂停和重试。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证玩法层只依赖接口、随机结果可重放。
        acceptanceCases:
          - name: 同一种子重放结果相同
            body: |-
              - **WHEN** 在判断接口和撰写接口上接入回答固定的假实现，用同一种子、同样的开局选择和同样的推一把输入各玩一局
              - **THEN** 两局的逐年事件、骰子结果、属性变化和结局完全相同
  element:judge.port:
    declaration:
      identity: judge.port
      kind: capability
      parent: foundation
      title: 判断接口
      definition: 判断接口是玩法层提出类型化判断问题的抽象接口：支持选择题（Choice）、是非题（Noul）、打分题（Score），返回带概率的答案；同一次请求中的多个问题并行作答。当前由 Jev 实现，更换实现不影响玩法层。它不决定问什么问题，问题内容由使用方负责。
    sections:
      - name: Scope and Non-goals
        body: 判断接口 SHALL 让玩法层提出类型化的判断问题并得到带概率的回答。问什么问题由使用方决定。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 一次请求包含一份状态和若干命名问题。问题类型有：选择题（返回每个选项的概率和选中项）、是非题（返回“是”的概率）、打分题（返回各有序档位的概率）。
          - 同一次请求里的问题并行作答，彼此看不到对方的回答。
          - 当前实现为 Jev，模型和密钥通过服务端配置提供；每次调用 SHALL 遵守调用失败处理的规则。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 请求超出模型上下文长度时，作为不可重试的失败报告，MUST NOT 静默截断状态。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证一次请求返回全部回答。
        acceptanceCases:
          - name: 一次请求多道题
            body: |-
              - **WHEN** 推一把裁定在一次请求中提出 8 道题
              - **THEN** 接口一次返回全部 8 个带概率的回答，只发出一次外部请求
  element:life.advance:
    declaration:
      identity: life.advance
      kind: capability
      parent: gameplay
      title: 人生推进
      definition: 人生推进负责把一局人生向前推进一年的完整流程：一年一轮、自动播放与手动推进、没推轮次的候选判断与加权抽取、命运方向的持续与权重影响、以种子决定随机结果、一轮作为原子整体生效（失败时回滚并按种子重放）、死亡与 100 岁上限，以及人生结束时触发总结。它是玩法层的主循环，把其他玩法元素串起来。它不包含推一把的成败裁定细则和事件文字的撰写。
    sections:
      - name: Scope and Non-goals
        body: 人生推进 SHALL 负责把一局人生向前推进一年的完整流程，以及人生何时结束。推一把的成败裁定和新事件文字的撰写，分别由推一把裁定和叙事撰写负责。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          **一轮的流程**

          一轮等于一年，人生从 0 岁那一轮开始。每一轮：

          1. 按 remake 规则结算天赋触发。
          2. 本轮有推一把的文字，就交给推一把裁定；否则按“没推的年份”选一件事。
          3. 结算事件影响，记录这一年。
          4. 判断是否结束：生命值小于 1 即死亡；100 岁这一轮结算后仍然活着，就追加“寿终正寝”收尾。结束后进入人生总结：总结由游玩界面在看到人生结束后请求生成，不在推进这一轮里生成。

          **没推的年份**

          1. 从事件库取得候选集。
          2. 发一次判断请求，以角色属性、性格及每项含义、天赋、全部经历和当前年龄为状态，对每条候选问是非题“此时发生是否合乎逻辑”；命运方向有效时，在同一次请求里再对每条候选问“是否与当前命运方向相关”。
          3. “合乎逻辑”概率 ≥ 0.7 的候选进入抽取池；其中“相关”概率 ≥ 0.7 的，权重 ×2。
          4. 用本局种子按权重抽取一件。
          5. 没有候选达到 0.7 时，取“合乎逻辑”概率最高的 3 条，按权重抽取一件。
          6. 这些年份 MUST NOT 调用 LLM。

          **命运方向**

          在年龄 A 推一把（无论成败），玩家写的原文就成为命运方向，在 A+1 到 A+5 这 5 年内有效。下一次推一把会用新方向替换旧方向。命运方向只影响没推年份的抽取权重。

          **随机与原子提交**

          - 一轮内所有随机结果（候选抽样、骰子、加权抽取）SHALL 由本局种子和年龄决定。
          - 一轮 SHALL 在所有判断、撰写和结算都完成后，一次性写入人生存档。任何一步最终失败，本轮都不生效，人生状态不变，并向界面报告“需玩家重试”。
          - 重试同一年时，随机结果与失败前相同；判断接口重新判断，可能让成功率略有变化。

          **并发与结束后**

          同一局同一时间只处理一轮，进行中收到的推进请求 SHALL 被拒绝。人生结束后，推进请求 SHALL 被拒绝。已经开始的一轮不会因页面关闭而中止，完成后照常保存。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: |-
          以下情形 SHALL 按表中方式处理：

          | 情形 | 处理 |
          |---|---|
          | 没推的年份候选集为空 | 记为“平淡的一年”，不发生事件，也不调用判断接口 |
          | 9 岁以前收到推一把文字 | 拒绝这次推进并说明原因，人生状态不变 |
          | 推一把文字为空或只有空白 | 按没推处理 |
          | 判断或撰写最终失败 | 本轮不写入存档，状态保持不变，报告“需玩家重试” |
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证门槛、兜底、命运方向、重放和结局。
        acceptanceCases:
          - name: 0.7 门槛
            body: |-
              - **WHEN** 没推的一年，候选甲“合乎逻辑”为 0.72，候选乙为 0.69
              - **THEN** 甲进入抽取池，乙不会被抽到
          - name: 全部低于门槛时兜底
            body: |-
              - **WHEN** 所有候选的“合乎逻辑”概率都低于 0.7，最高的三条为 0.6、0.55、0.5
              - **THEN** 只从这三条中按权重抽取一件，不调用 LLM
          - name: 命运方向持续 5 年
            body: |-
              - **WHEN** 18 岁推一把“去考清华”后，19～23 岁都没推，某个“复读”事件的“相关”概率为 0.8
              - **THEN** 19～23 岁时它的权重 ×2；到 24 岁不再加权
          - name: 失败后重试结果不变
            body: |-
              - **WHEN** 某一年在撰写阶段最终失败，玩家点“重试”
              - **THEN** 这一年的骰子结果和抽到的候选与失败前相同；失败那次没有留下任何记录
          - name: 活到 100 岁
            body: |-
              - **WHEN** 100 岁这一轮结算后生命值仍然不小于 1
              - **THEN** 追加“寿终正寝”作为最后一条经历，人生结束并进入总结
          - name: 结束后不能再推进
            body: |-
              - **WHEN** 人生已经结束，再收到推进请求
              - **THEN** 请求被拒绝，人生记录不变
  element:life.save:
    declaration:
      identity: life.save
      kind: capability
      parent: foundation
      title: 人生存档
      definition: 人生存档负责一局人生完整记录的持久保存与读取：每局一个 JSON 文件，包含本局种子、初始状态、每年的事件和推一把记录；以整轮为单位原子提交；为将来的存档分支预留接口。它独立成元素，因为存储方式与推进规则可以各自演进。它不包含分支功能本身，本次只预留接口。
    sections:
      - name: Scope and Non-goals
        body: 人生存档 SHALL 持久保存和读取一局人生的完整记录。存档分支只预留接口，本次不提供分支操作。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 每局人生在存档目录下保存为一个 JSON 文件，按人生 ID 读取。
          - 记录包含：格式版本、人生 ID、本局种子、初始状态（天赋、属性、性格、X）、当前状态、逐年经历（年龄、事件文字、来源、属性变化）、推一把记录、命运方向、是否结束，以及人生总结。
          - 写入以整轮为单位原子进行：写入成功前，旧的完整记录 SHALL 始终可以读取，读者不会看到半份记录。
          - 记录保存了种子和完整历史，足以复现任意已提交的年份，作为以后存档分支的基础。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: |-
          以下情形 SHALL 按表中方式处理：

          | 情形 | 处理 |
          |---|---|
          | 人生 ID 不存在 | 报告未找到 |
          | 文件损坏或格式版本未知 | 明确报错，不修复、不覆盖原文件 |
          | 写入失败 | 不报告成功，旧记录保持完整可读 |
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证原子写入和读取。
        acceptanceCases:
          - name: 写入中途失败
            body: |-
              - **WHEN** 提交 36 岁这一轮时，写入在替换文件前失败
              - **THEN** 读取这局人生仍得到完整的 35 岁记录，写入方收到失败
          - name: 重新读取
            body: |-
              - **WHEN** 服务重启后按人生 ID 读取
              - **THEN** 得到与重启前一致的种子、经历、推一把记录和总结
  element:life.summary:
    declaration:
      identity: life.summary
      kind: capability
      parent: gameplay
      title: 人生总结
      definition: 人生总结负责一局结束后的总结：按 remake 方式由代码计算总分和评级，由 LLM 撰写人生称号与 100～200 字总结，列出每次推一把的记录，并允许在称号或总结生成失败时重试。它独立成元素，因为结局呈现与逐年推进的规则和失败处理都不同。它不参与人生过程中的推进。
    sections:
      - name: Scope and Non-goals
        body: 人生总结 SHALL 在一局结束后给出分数、评级、推一把记录，以及 LLM 写的称号和总结。人生过程中的推进不属于总结。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 人生结束时由人生推进触发。
          - 分数 = ⌊(颜值、智力、体质、家境、快乐五项在一生中的最高值之和) × 2 + 最高年龄 ÷ 2⌋。
          - 评级按分数线 0 / 41 / 50 / 60 / 80 / 100 / 110 / 120 分为 0～7 级，取分数达到的最高一级。
          - 按年龄顺序列出每次推一把，格式为“年龄 岁 原文（P）✓/✗”，例如“18 岁 去考清华（38%）✗”。
          - 通过撰写接口边生成边显示：一个人生称号，加上 100～200 字的总结，重点提到玩家推过的几次及其结果；一次都没推过时，概括这一生。
          - 称号和总结生成完成后，SHALL 写入人生存档；再次打开这局时显示已保存的内容，不重新生成。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 称号或总结生成最终失败时，分数、评级和推一把记录 SHALL 照常显示，称号和总结提供重试；重试成功前不写入存档。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证打分、记录格式和失败重试。
        acceptanceCases:
          - name: 分数与评级
            body: |-
              - **WHEN** 五项一生最高值为颜值 8、智力 9、体质 7、家境 6、快乐 10，最高年龄 81
              - **THEN** 分数为 ⌊40 × 2 + 40.5⌋ = 120，评级为 7 级
          - name: 推一把记录
            body: |-
              - **WHEN** 玩家在 18 岁推一把“去考清华”，成功率 38%，结果失败
              - **THEN** 总结中列出“18 岁 去考清华（38%）✗”
          - name: 总结失败后重试
            body: |-
              - **WHEN** 生成称号和总结时最终失败
              - **THEN** 页面仍显示分数、评级和推一把记录，并提供重试；重试成功后显示称号和总结，再次打开时不重新生成
  element:play.web:
    declaration:
      identity: play.web
      kind: capability
      parent: project.root
      title: 游玩界面
      definition: 游玩界面是玩家与游戏交互的唯一入口：在浏览器中呈现开局页、游玩页（自动/手动推进、推一把输入框、成功率组成、流式显示事件文字）和总结页，并在调用失败时暂停、展示错误与重试入口；支持局域网内访问。它单独成为界面层，因为呈现与操作可以独立于游戏规则演进。它不计算任何游戏规则，规则结果全部来自玩法层。
    sections:
      - name: Scope and Non-goals
        body: 游玩界面 SHALL 提供开局页、游玩页和总结页，负责显示和操作。它不计算任何游戏规则，所有结果来自玩法层。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          **开局页**

          显示本局随机给出的 10 个天赋和性格上限 X。玩家选择 3 个天赋，分配属性点和性格点；页面实时显示剩余属性点和性格总和是否超过 X。提交后进入这局人生的链接 `/life/<id>`。

          **游玩页**

          - 显示年龄、属性、性格、天赋和逐年经历。推一把的输入框常驻页面。
          - 默认自动播放：每年停留 7 秒；速度可选 0.5×、1×、2×，分别停留 14 秒、7 秒、3.5 秒。推一把的那一年，等文字全部显示完后才开始计时。可以随时暂停和继续。
          - 输入框获得焦点时，自动播放 SHALL 暂停；提交后继续播放。
          - 可以切换为手动模式：点“下一年”时，输入框有文字就推一把，没有文字就正常过一年。
          - 0～8 岁时输入框不能提交，并提示“9 岁起可以推一把”。
          - 推一把的结果 SHALL 显示成功率的组成：难度对应的基础成功率、属性修正、性格修正、最终成功率，以及成败。
          - LLM 撰写的文字 SHALL 边生成边显示。
          - 同一局同一时间只发起一轮推进；上一轮完成前不发起下一轮。

          **错误与重试**

          推进失败时，SHALL 停止自动播放，显示失败原因和“重试”按钮；推一把写的文字保留在输入框中。点“重试”会重新请求同一年。

          **人生链接与续玩**

          浏览器记住“当前这局”的链接。刷新页面或重新打开 `/life/<id>`，SHALL 从最后保存的那一年继续显示；人生已结束时直接显示总结页。

          **总结页**

          显示分数、评级、推一把记录；称号和总结边生成边显示，生成失败时提供“重试”按钮。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: |-
          以下情形 SHALL 按表中方式处理：

          | 情形 | 处理 |
          |---|---|
          | 打开不存在的人生链接 | 提示这局人生不存在，并提供开新局的入口 |
          | 推进进行中关闭页面 | 不再发起新的一轮；服务端完成并保存进行中的这一轮 |
          | 开局提交被拒绝 | 显示拒绝原因，保留玩家已填写的选择 |
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证推进节奏、推一把展示、错误重试和续玩。
        acceptanceCases:
          - name: 打字时暂停
            body: |-
              - **WHEN** 自动播放中，玩家点进输入框
              - **THEN** 自动播放暂停；玩家写下“去考清华”并提交后，这一年按推一把处理，之后继续自动播放
          - name: 2 倍速
            body: |-
              - **WHEN** 玩家把速度调到 2×
              - **THEN** 没推的年份每年停留 3.5 秒
          - name: 9 岁之前不能推
            body: |-
              - **WHEN** 人生处于 8 岁
              - **THEN** 输入框不能提交，并提示“9 岁起可以推一把”；到 9 岁后可以提交
          - name: 显示成功率组成
            body: |-
              - **WHEN** 18 岁推一把“去考清华”，裁定结果为难度“很难”、智力 8、自律 3 且方向为正面
              - **THEN** 页面显示基础 20%、智力 +12%、自律 +6%、最终成功率 38%，以及这次是成功还是失败
          - name: 失败后重试
            body: |-
              - **WHEN** 推一把那一年的请求最终失败
              - **THEN** 自动播放停止，页面显示原因和“重试”按钮，输入框中仍是玩家写的文字；点“重试”后重新推进同一年
          - name: 刷新后续玩
            body: |-
              - **WHEN** 人生推进到 35 岁时玩家刷新页面
              - **THEN** 页面回到同一个 `/life/<id>`，显示到 35 岁为止的经历，并可以从 36 岁继续推进
  element:project.root:
    declaration:
      identity: project.root
      kind: project
      parent: null
      title: goFate!
      definition: goFate! 是一款快节奏的人生模拟网页游戏：一局约 10 分钟，玩家观看一个人从出生到死亡（或 100 岁）的一生，并可在任一年用文字“推一把”，游戏随之朝该方向发展。它是 Semantic Model 唯一的根，承载整体定位与全局承诺（每步等待 2～3 秒以内、AI 密钥只在服务端、可通过局域网游玩）。具体玩法规则、界面与基础能力由其下的界面层元素、玩法层与基础层精化，根不重复这些细节。
    sections:
      - name: Scope and Non-goals
        body: goFate! SHALL 提供一局完整人生的网页游玩：开局 → 逐年推进（玩家每年可以选择推一把）→ 死亡或到达 100 岁时结束 → 人生总结。一局只使用一个固定世界，局内不变化；一轮固定为一年。存档分支只预留接口，本次不提供分支操作。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          **一局流程**

          1. 玩家开局，得到一局新人生及其独立链接。
          2. 人生从 0 岁起逐年推进。玩家在每一年都可以“推一把”（9 岁起开放），推不推由玩家决定：一次都不推，体验与人生模拟器相同；每年都推，就接近自由对话式的游玩。
          3. 人生在死亡或到达 100 岁时结束，随后给出人生总结。

          **结果由规则裁定**

          每一年的事件、推一把的成败、属性变化和死亡，SHALL 由规则、判断接口给出的概率和本局种子决定的随机数共同裁定。LLM 只负责撰写文字，MUST NOT 改变成败、属性数值或死亡判定。

          **等待目标**

          没推的年份 SHALL 只需要一次判断请求（目标为百毫秒级），不调用 LLM。推一把那一年，若需要 LLM 写文字，SHALL 以 2～3 秒内开始显示文字为目标。

          **分层依赖**

          界面层（`play.web`）只使用玩法层；玩法层（`gameplay`）只使用基础层；基础层（`foundation`）不依赖上层。

          **访问与安全**

          - Jev 与 LLM 的密钥 SHALL 只在服务端配置，任何发给浏览器的响应 MUST NOT 包含密钥。
          - 服务默认只允许本机访问；主机显式设置监听地址（例如 `HOST=0.0.0.0`）后，局域网内的设备可以访问。
          - 每个访问者各玩各的人生，互不影响。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: |-
          以下情形 SHALL 按表中方式处理：

          | 情形 | 处理 |
          |---|---|
          | Jev 或 LLM 调用在自动重试后仍失败 | 暂停并提示玩家重试；不降级为其他规则，不改变任何已裁定的结果 |
          | 缺少 Jev 或 LLM 配置 | 相关调用明确报错并指出缺少的配置项；不以其他规则代替 |
          | 推进进行中关闭页面 | 正在进行的这一轮完成并保存，之后不再自动推进 |
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证一局流程、结果裁定和访问边界。
        acceptanceCases:
          - name: 一次都不推的一局
            body: |-
              - **WHEN** 玩家开局后一次都不推一把，让人生自动播放
              - **THEN** 人生逐年推进直到死亡或 100 岁，然后显示人生总结；在总结之前的所有年份都不调用 LLM
          - name: 密钥不外泄
            body: |-
              - **WHEN** 浏览器完成开局、推进、推一把和总结的全部请求
              - **THEN** 收到的任何响应都不包含 Jev 或 LLM 的密钥
          - name: 局域网访问需要显式开放
            body: |-
              - **WHEN** 服务未设置 `HOST` 启动，另一台局域网设备访问服务地址
              - **THEN** 无法访问；设置 `HOST=0.0.0.0` 重启后，两台设备都能打开并各自开局，彼此的人生互不影响
  element:push.resolution:
    declaration:
      identity: push.resolution
      kind: capability
      parent: gameplay
      title: 推一把裁定
      definition: 推一把裁定负责玩家推一把那一轮的裁定：9 岁起才允许推一把；根据 Jev 判断的难度、相关属性和相关性格按公式算出成功率 P；用本轮骰子决定成败；为成功和失败各匹配一个事件；没有合适事件时交给叙事撰写。它独立成元素，因为它是玩家意志与概率碰撞的核心规则，可以单独调整。它不撰写文字，也不处理没推的轮次。
    sections:
      - name: Scope and Non-goals
        body: 推一把裁定 SHALL 负责玩家推一把那一年的裁定：算出成功率、掷骰子、确定这一年发生的事件。它不撰写文字，也不处理没推的年份。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          **适用年龄**

          推一把 SHALL 只在 9 岁及以上可用。玩家写的话按“角色自己的打算”理解。

          **一次判断请求**

          把角色属性、性格及每项含义、天赋、全部经历和玩家原文作为状态，在同一次请求里同时问：

          | 问题 | 类型 | 选项 |
          |---|---|---|
          | 这件事有多难 | 选择题 | 几乎不可能 / 很难 / 一半一半 / 较易 / 几乎必成 |
          | 主要靠哪项属性 | 选择题 | 颜值 / 智力 / 体质 / 家境 / 快乐 / 无关 |
          | 最相关的性格 | 选择题 | 野心 / 冒险 / 情义 / 自律 / 叛逆 |
          | 这件事顺着该性格的哪一端 | 选择题 | 正面 / 负面 |
          | 成功时最匹配的事件 | 选择题 | 候选事件 |
          | 失败时最匹配的事件 | 选择题 | 候选事件 |
          | 成功一侧是否有合适的事件 | 是非题 | — |
          | 失败一侧是否有合适的事件 | 是非题 | — |

          选择题取概率最高的选项。

          **成功率 P**

          | 组成部分 | 规则 |
          |---|---|
          | 基础成功率 | 几乎不可能 5%、很难 20%、一半一半 50%、较易 75%、几乎必成 95% |
          | 属性修正 | (该属性值 − 5) × 4%，限定在 ±20%；“无关”为 0 |
          | 性格修正 | 该性格值 × 方向（正面 +1，负面 −1）× 2%，限定在 ±10% |
          | 最终 P | 三项百分点相加，限定在 2%～98% |

          **掷骰子与采用事件**

          1. 骰子 R 是由本局种子和年龄决定的 [0, 1) 均匀随机数；R < P 为成功，否则为失败。
          2. 对应一侧“是否有合适的事件”概率 ≥ 0.75 时，采用该侧选出的事件，并按 remake 规则结算其影响。
          3. 否则交给叙事撰写，按已定的成败写一个新事件。

          **记录**

          记录这次推一把：年龄、玩家原文、P 的组成、成败、采用的事件及其来源（事件库或 LLM）。玩家原文成为新的命运方向。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: |-
          以下情形 SHALL 按表中方式处理：

          | 情形 | 处理 |
          |---|---|
          | 候选集为空 | 两侧都视为没有合适的事件，交给叙事撰写 |
          | 采用的事件让生命值小于 1 | 角色死亡，这次死亡算数 |
          | 判断请求最终失败 | 不掷骰子，本轮不生效，报告“需玩家重试” |
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证成功率公式、上下限、骰子边界和事件采用门槛。
        acceptanceCases:
          - name: 考清华得 38%
            body: |-
              - **WHEN** 玩家写“去考清华”，判断为“很难”，相关属性为智力且智力 8，相关性格为自律、方向正面且自律 3
              - **THEN** P = 20% + 12% + 6% = 38%
          - name: 上限 98%
            body: |-
              - **WHEN** 判断为“几乎必成”，相关属性值 10，相关性格值 5 且方向正面
              - **THEN** 95% + 20% + 10% = 125%，最终 P 为 98%
          - name: 下限 2%
            body: |-
              - **WHEN** 判断为“几乎不可能”，相关属性值 0，相关性格值 5 且方向负面
              - **THEN** 5% − 20% − 10% = −25%，最终 P 为 2%
          - name: 骰子等于 P 时失败
            body: |-
              - **WHEN** P 为 38%，R 恰好为 0.38
              - **THEN** 判定失败
          - name: 合适事件门槛 0.75
            body: |-
              - **WHEN** 掷出失败，失败一侧“是否有合适的事件”为 0.74
              - **THEN** 不采用事件库的事件，交给叙事撰写写一个失败的新事件；该概率为 0.75 时，则采用事件库选出的事件
  element:story.writing:
    declaration:
      identity: story.writing
      kind: capability
      parent: gameplay
      title: 叙事撰写
      definition: 叙事撰写负责在某一轮中由 LLM 现写一个新事件：按已经确定的成败结果写文字，并让 Jev 从 -2/-1/0/+1/+2 中判定五项属性的变化档位、判断是否导致死亡。它独立成元素，因为 LLM 只负责写、不定数值的约束需要集中保证。它不决定成败，也不撰写人生总结。
    sections:
      - name: Scope and Non-goals
        body: 叙事撰写 SHALL 在推一把那一年没有合适事件时，由 LLM 按已定的成败写一个新事件，并判定它带来的属性变化和是否致死。它不决定成败，也不撰写人生总结。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          1. 以角色状态、经历、玩家原文和已定的成败为输入，通过撰写接口边生成边返回一段事件文字。文字 SHALL 体现已定的成败，MUST NOT 改变它。
          2. 文字完成后，发一次判断请求：颜值、智力、体质、家境、快乐各问一道选择题，选项为 -2 / -1 / 0 / +1 / +2，取概率最高的一档作为变化值；再问是非题“这件事是否导致死亡”，概率 ≥ 0.8 时判定死亡。
          3. 这个新事件只记入当局人生，不加入事件库。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 撰写或判断最终失败时，SHALL 报告“需玩家重试”；本轮不生效，已生成的部分文字作废。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证属性档位和死亡门槛。
        acceptanceCases:
          - name: 属性只在固定档位内变化
            body: |-
              - **WHEN** LLM 写完一段“考试失败、大病一场”的事件
              - **THEN** 五项属性的变化都在 -2～+2 之内，取各题概率最高的一档
          - name: 死亡门槛 0.8
            body: |-
              - **WHEN** “是否导致死亡”的概率为 0.79
              - **THEN** 角色没有死亡；概率为 0.8 时，角色死亡，人生结束
  element:writer.port:
    declaration:
      identity: writer.port
      kind: capability
      parent: foundation
      title: 撰写接口
      definition: 撰写接口是玩法层请求生成文字的抽象接口：给定事实与写作要求，以流式方式逐段返回文字。当前由 OpenAI Chat Completions 兼容的 LLM 实现，更换实现不影响玩法层。它不决定写什么内容，也不给出任何数值。
    sections:
      - name: Scope and Non-goals
        body: 撰写接口 SHALL 让玩法层按给定事实和要求得到边生成边返回的文字。写什么由使用方决定；撰写接口不给出任何数值判定。
        acceptanceCases: []
      - name: Business Logic
        body: |-
          - 输入为写作要求和事实，输出为逐段到达的文字流，结束时给出完成标志。
          - 当前实现为 OpenAI Chat Completions 兼容接口，地址、模型和密钥通过服务端配置提供；每次调用 SHALL 遵守调用失败处理的规则。
        acceptanceCases: []
      - name: Edge Cases and Exception Handling
        body: 文字流中途断开时，SHALL 视为这次尝试失败，已收到的部分作废，按调用失败处理的规则重试或最终失败。
        acceptanceCases: []
      - name: Key Acceptance Cases
        body: 以下案例 SHALL 验证流式返回。
        acceptanceCases:
          - name: 边生成边返回
            body: |-
              - **WHEN** 叙事撰写请求写一段事件
              - **THEN** 第一段文字到达后立即交给使用方，不等整段写完
  identity:story.pool: null
  relationship-kind:governed-by:
    identity: governed-by
    sourceKinds:
      - capability
    targetKinds:
      - capability
    body: source 的行为必须遵守 target 定义的策略。target 规定统一规则，source 不得另行放宽或绕过；使用方对策略结果的响应仍由使用方自己负责。
  relationship-kind:reads:
    identity: reads
    sourceKinds:
      - capability
    targetKinds:
      - capability
    body: source 从 target 读取持久数据以完成自身职责。读取不授予写入或修改历史的权限。
  relationship-kind:triggers:
    identity: triggers
    sourceKinds:
      - capability
    targetKinds:
      - capability
    body: source 在满足其 Contract 声明的条件时启动 target 的处理。该关系表达时机与先后，不表示 source 拥有 target 的结果。
  relationship-kind:uses:
    identity: uses
    sourceKinds:
      - capability
    targetKinds:
      - capability
    body: source 为履行自身 Contract，调用 target 提供的操作、判断或规则。方向从使用方指向提供方；返回数据沿调用返回，不反向建立依赖。持久数据的读写使用 reads/writes。
  relationship-kind:writes:
    identity: writes
    sourceKinds:
      - capability
    targetKinds:
      - capability
    body: source 向 target 提交持久数据变更。提交必须遵守 target 声明的原子性与格式规则，不能写入半份结果。
  "relationship:character.creation\0uses\0event.catalog":
    source: character.creation
    kind: uses
    target: event.catalog
  "relationship:character.creation\0writes\0life.save":
    source: character.creation
    kind: writes
    target: life.save
  "relationship:judge.port\0governed-by\0call.failure":
    source: judge.port
    kind: governed-by
    target: call.failure
  "relationship:life.advance\0reads\0life.save":
    source: life.advance
    kind: reads
    target: life.save
  "relationship:life.advance\0triggers\0life.summary":
    source: life.advance
    kind: triggers
    target: life.summary
  "relationship:life.advance\0uses\0event.catalog":
    source: life.advance
    kind: uses
    target: event.catalog
  "relationship:life.advance\0uses\0judge.port":
    source: life.advance
    kind: uses
    target: judge.port
  "relationship:life.advance\0uses\0push.resolution":
    source: life.advance
    kind: uses
    target: push.resolution
  "relationship:life.advance\0uses\0story.writing":
    source: life.advance
    kind: uses
    target: story.writing
  "relationship:life.advance\0writes\0life.save":
    source: life.advance
    kind: writes
    target: life.save
  "relationship:life.summary\0reads\0life.save":
    source: life.summary
    kind: reads
    target: life.save
  "relationship:life.summary\0uses\0event.catalog":
    source: life.summary
    kind: uses
    target: event.catalog
  "relationship:life.summary\0uses\0writer.port":
    source: life.summary
    kind: uses
    target: writer.port
  "relationship:life.summary\0writes\0life.save":
    source: life.summary
    kind: writes
    target: life.save
  "relationship:play.web\0uses\0character.creation":
    source: play.web
    kind: uses
    target: character.creation
  "relationship:play.web\0uses\0life.advance":
    source: play.web
    kind: uses
    target: life.advance
  "relationship:play.web\0uses\0life.summary":
    source: play.web
    kind: uses
    target: life.summary
  "relationship:push.resolution\0uses\0event.catalog":
    source: push.resolution
    kind: uses
    target: event.catalog
  "relationship:push.resolution\0uses\0judge.port":
    source: push.resolution
    kind: uses
    target: judge.port
  "relationship:story.writing\0uses\0judge.port":
    source: story.writing
    kind: uses
    target: judge.port
  "relationship:story.writing\0uses\0writer.port":
    source: story.writing
    kind: uses
    target: writer.port
  "relationship:writer.port\0governed-by\0call.failure":
    source: writer.port
    kind: governed-by
    target: call.failure
-->
