# Build 记录 — 更新 Element 表达(格式迁移)

## 授权范围

- 主任务:将 `.xirang/model/elements/*.md` 的元素 body 从旧表达(`## Requirements` / `### Requirement:` / `#### Scenario:`)迁移为当前 Xirang 规范的元素表达(`## Specification` / `### Section:` / `#### Acceptance Case:`)。
- 探索范围:当前 Xirang 模型(`.xirang/model/` 全部四个分区)为主;代码与测试仅在校语义含糊时作为证据参考,不作为权威。
- 子代理模型:当前会话模型(用户指定)。内容改写/迁移必须经子代理执行。

## 权威顺序

1. 用户当前要求(更新 element 表达;复用现有模型语义,不改语义实质)。
2. Xirang 语义模型规范(skills/xirang-build 语义 + `.xirang/references/xirang-business-specification-standard.md`、`xirang-definition-framing.md`)。
3. 现有模型内容(语义保持,表达更新;代码不得静默覆盖模型)。

## 当前要求

- 元素 Definition 保持概念身份与范围边界的表达,不因迁移改写语义。
- 元素 Contract(元素 unit body)迁移为 `## Specification` 结构;Section 边界按"可独立演化的规范承诺"重新划定,Scenario 按新规范归入 key-acceptance-cases Section 的 `#### Acceptance Case:`。
- 4+N 业务规范格式是否适用于本项目 Kind,见"已确认决策"。

## 显式排除

- 不改任何元素 identity、层级(parent)、Kind 归属。
- 不改 Relationships 与 Authored Views 的语义内容。
- 不以代码实现静默覆盖模型语义;不复活已退役行为。
- 不修改正式 `.xirang/model/`(promotion digest 确认前)。

## 已确认决策(例外溯源)

- **D1(用户裁决,2024 Build 决策门)**:元素 Contract 采用业务规范格式(4+N)。Metamodel 为 4 个 Kind(`project`、`c4.container`、`c4.component`、`c4.code`)声明 `contractFormat: business-specification`(本项目无混合 Kind 实例,适用性成立);23 个元素 Contract 全部迁移为 `Scope and Non-goals` / `Business Logic` / `Edge Cases and Exception Handling` / `Key Acceptance Cases` + 可选 +N。依据:模型内容均为游戏业务语义,标准适用;用户明确选择方案 A。
- **D2(信息性)**:`config.yaml` 的 `decomposition.method` 值含路径分隔符,`xirang config project --json` 判定无效且输出无该键。本次不改层级,不触发层级形成停止条件;遗留为配置缺陷,未修复。
- **D3(framing 记录决策,已变更)**:用户最初确认持久化记录(slug `element-expression-4n`),载荷逐字快照见下节。两次 `xirang framing create` 均被 CLI 阻塞:该命令校验的是**正式模型** `.xirang/model/`(初时误判为 Candidate,已更正),而正式模型仍为旧格式、仅 promotion 后替换,形成工具级死锁(创建记录需正式模型有效;正式模型有效需 promotion;promotion 按协议需先有记录)。
- **D4(用户裁决,记录确认时补充)**:迁移复用现有元素内容结构,逐元素重写;不重划承诺边界,原 Requirement 规范内容按主题组织进基础 Section,Scenario 一一对应 Acceptance Case。(溯源说明:该条在改写 D3 时一度被误删并以 D7 重复记录,已恢复为 D4 并删除重复的 D7。)
- **D5(用户裁决,豁免声明)**:用户批准**显式无记录豁免**:本 Build 在无 framing 记录下继续;原因即 D3 的工具级死锁;载荷快照逐字保留于本文件下节,作为创作基线与 coverage gate 依据;`framing consume` 相应跳过(无记录可消费);确定性校验、独立评审、digest 确认、promotion 全部照常执行。
- **D6(校验驱动的机械修复,非语义变更)**:(a) `metamodel/project.md` `contract: optional` → `required`:CLI 策略要求 business-specification Kind 必须 `contract: required`(D1 的强制推论;根元素本就带 Contract)。(b) 全部 23 个元素 Key Acceptance Cases 标题下补一行引导句「本节以下列验收案例固化本元素 Contract 的关键承诺：」:解析器仅将 Section 标题与首个 Acceptance Case 之间的文字计为 Section body,缺引导句会被判 EMPTY;且该诊断 message 不含 identity,23 条同文案被去重显示为 1 条。

## Framing 载荷快照(待持久化;schemaVersion 2;context: build;relatedIdentities: project/c4.container/c4.component/c4.code)

- contract-format-4n(normative): 4 个 Element Kind(project、c4.container、c4.component、c4.code)声明 contractFormat 为 business-specification;全部 23 个元素 Contract 采用 Scope and Non-goals / Business Logic / Edge Cases and Exception Handling / Key Acceptance Cases 四个基础 Section,+N 仅限可独立维护的承诺。
- structure-reuse-mapping(normative): 迁移复用现有元素内容结构,不重划承诺边界;原 Requirement 的规范内容按主题组织进 Business Logic(内部子标题无身份、非 delta 目标),Scenario 一一对应为 Acceptance Case;不新增 +N Section,除非存在可独立维护的承诺。
- section-boundary-rule(normative): 仅复述 Definition 的内容不形成 Section;Scope and Non-goals 表达责任边界与显式排除,不整体复制 Definition。
- acceptance-case-confinement(normative): 现有 Scenario 全部收敛到各元素 Key Acceptance Cases,使用 `#### Acceptance Case:` 结构;验收案例不得引入 Business Logic 之外的独立义务。
- edge-case-consolidation(normative): 散落在 Requirement 中的异常行为(非法输入、写入失败、损坏文件、瞬态失败等)集中到 Edge Cases and Exception Handling;无适用异常时简短说明,Section 仍保留。
- identity-invariants(normative): 不改任何元素 identity、parent 层级、Kind 归属;Relationships 与 Authored Views 语义不变;Definition 原文保留。
- migration-authority(normative): 现有模型语义为权威,迁移必须保语义完整(无静默丢弃,无法安置的承诺须上报);代码仅作交叉验证证据;不复活已退役行为。
