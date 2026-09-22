### Task 1: 完成核心玩法语义基线的一致性验收

**Goal**: 复核并在必要时修正本 Change 的玩法契约与编译制品，形成可供后续原型设计引用的语义基线；完成不表示游戏运行时已实现。

**Files**:
- Modify: `.xirang/changes/establish-core-gameplay/proposal.md`
- Modify: `.xirang/changes/establish-core-gameplay/elements/project.root.md`
- Modify: `.xirang/changes/establish-core-gameplay/design.md`
- Modify: `.xirang/changes/establish-core-gameplay/tasks.md`

**Requirements**:
- 仅处理本次已确认玩法的语义表达与一致性，不创建游戏代码、依赖、永久测试或未经确认的架构层级。
- 保留角色自主生活、玩家期待与限制共同驱动轨迹的设计，不引入强制的单次行动与长期任务分类或默认逐次确认。
- 保留原意图概率及其生成复用边界；区分 Jev 的类型化判断与 LLM 的内容创造，区分意图、实际行为和事实。
- 同时核对不可变经历、可变状态、世界内容适用性、时间尺度与选择分支，不能只检查其中一个局部。
- 所有检查均为非运行时 one-time 验证；不执行 `xirang sync`，不修改正式模型，不把制品校验结果当成实际 AI 表现证据。

#### Checks

- [ ] C1 核对角色自主性与玩家介入语义
  - Verifies: `elements/project.root.md` / Requirement "角色初始条件" / Scenario "带有性格与主角优势的开局"
  - Verifies: `elements/project.root.md` / Requirement "年龄阶段与介入边界" / Scenario "从观察期进入自由介入期"
  - Verifies: `elements/project.root.md` / Requirement "性格与经历驱动的连续演化" / Scenario "插手结束后继续生活"
  - Verifies: `elements/project.root.md` / Requirement "玩家声明与角色自主行动" / Scenario "在声明边界内自主选择做法"
  - Test action: one-time
  - Command: `cat .xirang/changes/establish-core-gameplay/elements/project.root.md .xirang/changes/establish-core-gameplay/design.md`
  - Evidence: 记录逐项审阅结论，说明性格已恢复、天赋未另设、年龄边界正确、无输入仍会演化、玩家限制有效且没有默认逐次确认；如有偏差，记录对应修正。
  - Expect: 相关契约与已确认玩法一致；固定人格分类、强制长期任务或每项事实需人工审批均未被引入。这是制品内容审阅，不是运行时行为通过声明。

- [ ] C2 核对检定对象及生成权限没有相互抵消
  - Verifies: `elements/project.root.md` / Requirement "对原始意图进行综合裁定" / Scenario "没有匹配事件仍能评估原始意图"
  - Verifies: `elements/project.root.md` / Requirement "即时事件补全与概率复用" / Scenario "新事件沿用原意图的概率" / Scenario "复用已有事件内容"
  - Verifies: `elements/project.root.md` / Requirement "随机检定决定不确定结果" / Scenario "骰值落在阈值边界" / Scenario "失败不会被叙事改成原目标成功"
  - Verifies: `elements/project.root.md` / Requirement "生成叙事与衍生事实" / Scenario "失败引出新的后续关系"
  - Test action: one-time
  - Command: `cat docs/jev.md .xirang/changes/establish-core-gameplay/elements/project.root.md .xirang/changes/establish-core-gameplay/design.md`
  - Evidence: 记录原意图到 P、已有或生成事件、骰值、结果与衍生事实的语义追踪；核对未加入默认二次概率裁定，未要求 Jev 生成任意文本，未把模型 confidence 视为已验证的游戏概率。
  - Expect: 生成路径与复用路径都保留原始意图的检定对象；LLM 可创造事实但不能以新机会抵消已掷出的失败；R 等于 P 时通过。不得声称已执行真实掷骰代码或模型实验。

- [ ] C3 核对跨时间与分支一致性并完成联合校验
  - Verifies: `elements/project.root.md` / Requirement "已有经历与当前状态的边界" / Scenario "关系改变但旧经历保留"
  - Verifies: `elements/project.root.md` / Requirement "异步世界影响与主动等待" / Scenario "继续生活期间世界内容完成" / Scenario "玩家等待世界更新"
  - Verifies: `elements/project.root.md` / Requirement "时间尺度参与行动判断" / Scenario "不同时间范围下的同一期待"
  - Verifies: `elements/project.root.md` / Requirement "选择回顾与人生分支隔离" / Scenario "分叉后旧分支任务完成"
  - Verifies: `elements/project.root.md` / Requirement "前置人生开局" / Scenario "从已有经历的成年角色开始"
  - Test action: one-time
  - Command: `cat .xirang/changes/establish-core-gameplay/proposal.md .xirang/changes/establish-core-gameplay/elements/project.root.md .xirang/changes/establish-core-gameplay/design.md .xirang/changes/establish-core-gameplay/tasks.md && xirang arch validate --change establish-core-gameplay --json && xirang validate --change establish-core-gameplay --json`
  - Evidence: 先记录跨制品语义复核结论，再保存命令的错误与警告摘要；特别检查世界更新未修改历史、等待未绕过适用性判断、旧分支后台结果未泄漏、Seed 未重新演算童年，以及所有未定方案仍留在讨论范围。
  - Expect: 预期模型与联合校验无错误；Architecture Source 与 Contract-only 增量一致；警告如有则保留说明。模型校验通过不代表数据隔离或后台调度已经在运行时代码中实现。
