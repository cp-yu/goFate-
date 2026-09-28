## Context

评审以 `docs/设计.md` 为基线比对语义模型与实现，得出 26 条偏离，用户已逐项裁决处理方向。当前实现中：世界生成底稿取 `nodes[0]`（`app.ts:477`）、Jev 世界文本截断 120 字（`questions.ts:131`）、自动推进写死 `timespans[0]`（`app.ts:385`）；每子步最多 3 次 Jev 请求（前提批、判断批、贡献批）；Seed 开局面分布在 `app.ts`/`main.ts`/`types.ts`/`schema.ts`/`creation.ts`/`state.ts`/`web/api.ts` 与 `data/sample-seed.json`；存档与人物类型无 `gender`，Npc 仅 name+age；衍生事件仅存 text+conflictKeys；世界文本无导入入口。语义模型已通过本变更的 Delta 修订到目标状态（6 个 Element Contract，1 处 Definition 枚举修订）。

## Goals / Non-Goals

**Goals:**

- 修复评审确认的 6 项真缺陷（A1、A2、A10、A11、A12、C1）与 1 项文案（C2a）。
- 下线 Seed 开局与切片导入（A7 裁决：第一版仅从 0 创建）。
- 补齐 A3（性别与 NPC 资料）、A4（P 依据）、A5（Buff 10 选 3）、A6（世界文本导入）、A8（衍生事件字段）。
- 将 B 类追认结果回写 `docs/设计.md`，消除文档漂移。

**Non-Goals:**

- 不做前置人生切片导入功能（延后）。
- 不改已归档 change 的 tasks.md 档案（C2b 仅留档）。
- 不引入事实语义审核、不改随机源、不新增 Element 或层级。

## Decisions

- **单批 Jev 合并（A10）**：前提 Noul、Choice、匹配×2、原意图 P、逐候选×逐维度贡献、LLM 路由全部随一次 `jev.ask` 下发，程序先按 Noul 过滤再消费 Choice，按被采用事件取用贡献答案。理由：模型 `jev.judgment`「类型化答案」本就把贡献列为主批输出，全部问题共享同一已知上下文，无真实数据依赖；备选的「判断批/选择批」双批仅作容量应急，不是默认形态。生成事件不问贡献，沿用生成返回的 `llmEffects`（`story.generation` 已约定）。阶段机随之简化：贡献失败归初始判断失败（不产骰），`选择` 阶段并入判断批消费。
- **Seed 开局直接移除而非仅下线入口**：保留代码会留下模型之外的第二条开局路径，与「第一版仅从 0 创建」的裁决冲突；`creation.ts`/`state.ts` 的 seed 延续分支、`SeedConfig` 类型与 schema、`GET /api/seeds`、`mode: 'seed'`、`sample-seed.json`、Web 选择页一并删除，相关测试改造。
- **世界文本导入挂在创建时（A6）**：按设计 §3.1「开局前导入」，创建请求接受可选世界文本，成为本局第一个生效版本（`world.versions` 新 Requirement）；不提供运行中导入，避免版本语义扩散。
- **Buff 候选清单占位扩到 10（A5）**：规范承诺是「10 候选、至多 3」，候选内容是遗留未定项；先以占位清单扩到 10 个（数值可调），用户后续提供正式清单时可独立小改。schema 与创建校验先行固化 ≤3 边界。
- **文档回写口径（B 类）**：`docs/设计.md` 按已裁决内容逐节落定——颗粒度×整数倍多子步、`needsWorldGeneration` 路由触发、世界状态仅持久化 `ready`（`active` 隐含于节点、`generating` 纯内存、无 history、重启不复活任务）、OpenAI 兼容 Chat Completions、心想事成度 0–100、玩家文本仅约束请求第一个子步且候选池按请求起始年龄锁定（8→9 边界用单子步请求）、§6.2 重写为单批贡献合成、旧存档 BREAKING 不迁移、§3.1 收窄为仅出生开局。
- **文档与代码同变更落地**：文档单独修改会再次漂移；本变更内 tasks 固定文档回写与代码实现同一交付循环。

## Risks / Trade-offs

- [单批问题数 = 候选 N×(维度 M+2)+常量，请求体显著变大] → 沿用模型容量规则（不静默丢候选、超限明确失败）；保留双批退化路径作为容量应急，仅在实测撑不住时启用。
- [A10 动阶段机，回归面最大] → `round.test.ts`、`retry.test.ts`、`substeps.test.ts`、`selection.test.ts` 先行改造锁定新阶段序列，再动实现（TDD 闭环）。
- [存档结构 BREAKING（gender、NPC 资料、衍生事件字段、Seed 移除）] → 已裁决容忍不迁移；`formatVersion` 保持显式，读取端按「拒绝未知格式」口径处理旧档缺失字段。
- [Buff 占位清单是临时态] → 边界（10/3）已由 schema 固化，清单内容可独立替换，不阻塞本变更。
- [世界文本过长进入 Jev 上下文] → 按 `jev.judgment` 容量语义完整传递，不截断；超限明确报错而非静默丢弃。

## Migration Plan

无迁移：旧存档 BREAKING 不迁移（已裁决）。回滚策略为整变更回退（git no-ff 合并，单分支回退即可）；Seed 数据文件删除随变更回滚自然恢复。

## Open Questions

- Buff 正式候选清单内容（占位默认已定，正式清单待用户提供，不阻塞 apply）。
