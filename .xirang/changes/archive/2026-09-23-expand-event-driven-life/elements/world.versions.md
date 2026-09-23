---
entity: element-declaration
identity: world.versions
kind: c4.component
parent: game.service
title: 世界版本与异步变化
definition: 世界版本与异步变化是外部社会环境的版本和待兑现变化组件，独立表达世界内容准备与人生实际进入该世界的区别。包含完整世界文本、来源、准备任务、ready 候选和采用判断；不包含人物当前资产与关系、整轮游戏时间控制或存档文件事务。它区别于 LLM 生成的是版本生命周期和因果归属，而不是文本创作。
---

## MODIFIED Requirements

### Requirement: 完整世界准备与推进时采用

世界版本与异步变化 SHALL 仅在 Jev 判断当前子步需要新世界内容且该子步已成功提交后，基于所属分支与来源节点启动后台完整世界文本准备；不因每次普通提交而无条件启动世界生成。生成期间本分支可以继续推进并仍使用原世界；完成仅保存 ready，后续子步以当时处境在当前版本及已冻结的 ready 版本中判断，一子步最多进入一个。未采用版本保留，不合并或自动过期；不回写历史或用个人小额变化代替外部世界。

#### Scenario: 普通提交不必生成世界

- **WHEN** Jev 判断 `needsWorldGeneration` 为假且本子步成功提交
- **THEN** 不启动后台世界任务，当前世界维持不变；后续仍可继续人生

#### Scenario: Jev 要求世界生成但完成不等于进入

- **WHEN** Jev 判断需新世界、本子步提交后后台内容已准备完成
- **THEN** 世界版本处于 ready；后续子步经 Jev 判断后才可进入，准备完成本身不改变当前世界
