---
operation: MODIFIED
entity: element-declaration
identity: fate.roll
kind: c4.component
parent: game.service
title: 原意图检定与投骰
definition: 原意图检定与投骰是把首轮确定的原意图成功概率转为不可被后续事件改变的本地结果的规则组件，保存 P、R 与结果关联；不选择事件、计算能力效果或执行重试调度。
---

## MODIFIED Sections

### Section: Business Logic

**原始成功目标的本地检定**

原意图检定与投骰 SHALL 对给定原目标及 P 在 [0,1] 内生成本地 R，按 R ≤ P 通过，否则失败；P、R、成功边界和结果必须绑定同一尝试。P 由首轮 Jev 在完整当前语境中独立给出，成功或失败侧是否存在匹配事件不得改变 P。模型 confidence、事件选择概率、画像距离和事件静态能力效果不得替代 P；不接受 LLM 文本宣布成败。

**已确定检定的确定性**

原意图检定与投骰 SHALL 复用同一尝试已有的 P/R 和结果；第二轮匹配、即时补全、叙事失败及恢复待提交轮次不得重掷、替换成功目标或重判 P。事件静态效果仅在采用侧事件最终确定后由状态组件应用。

**新分支与新尝试的界限**

显式载入产生的新分支的未来尝试是新的检定；阅读其复制历史不是重新检定，复制历史的骰值保持不变。

### Section: Key Acceptance Cases

本节验收案例 SHALL 以可观察结果固化本元素 Contract 的关键承诺：

#### Acceptance Case: 成功阈值含相等边界

- **WHEN** 输入合法 P 且注入的 R 等于 P 或大于 P
- **THEN** 相等时通过，大于时失败，结果带回原始目标和数值

#### Acceptance Case: 非法概率不能成为骰子依据

- **WHEN** 判断返回缺失、非有限或超出 [0,1] 的 P
- **THEN** 拒绝产生可用检定结果并报告错误，而非裁剪成成功或失败

#### Acceptance Case: 补全或重试仍是原检定

- **WHEN** 同一尝试已有失败结果，随后补全或重试叙事
- **THEN** 沿用原 P/R 和失败目标，不把后续机会算成已达成原意图

#### Acceptance Case: 新分支只为新尝试投骰

- **WHEN** 载入旧节点的副本后开始新的行动
- **THEN** 复制历史的骰值不变，未来新尝试调用新的随机抽样

#### Acceptance Case: 无匹配事件仍可检定
- **WHEN** 玩家输入的成功和失败侧第二轮均返回 `no_match`
- **THEN** 系统仍以首轮固定 P 生成一次 R，并只对骰中侧执行即时补全
