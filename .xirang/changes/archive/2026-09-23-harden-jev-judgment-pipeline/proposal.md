# Proposal: harden-jev-judgment-pipeline

## Why

实机试玩暴露 Jev 判断链路三处健壮性缺陷：大量候选取整漂移被误判为概率不归一、生成路由在看不到候选的情况下凭创作偏置每轮触发 LLM 补全、供应商网络抖动一次即杀死整轮模拟。每次缺陷都直接中断玩家回合，必须修复后人工重试。

## What Changes

- Choice 概率归一校验引入取整漂移容差：容差内的取整总和不再误报「不归一」，整体失真分布仍明确报错。
- 生成路由问题携带候选证据（候选数量与原文样例）和保守默认边界，抑制无证据的创作偏置触发生成。
- 供应商瞬态传输失败（连接失败、429、5xx）自动退避重试；非瞬态 4xx 与答案校验失败仍立即报错。
- 事件前提判断合并为单次请求多问题（SystemOne 同上下文支持批量提问），移除分块与并发调度实现。

## Source Impact

### Behavior Source

- New Specs: None
- Modified Specs:
  - `jev.judgment`（答案校验增加取整漂移容差边界；新增瞬态传输失败自动重试与生成路由候选证据需求）

### Architecture Source

None

## Impact

- 代码：`src/ai/jev.ts`（校验容差、瞬态重试）、`src/ai/questions.ts`（路由证据、单请求前提判断）、`src/game/round.ts`（路由证据传递）
- 测试：`tests/jev.test.ts`、`tests/jev-events.test.ts`
- 行为：判断阶段每子步供应商请求数约从 7 降至 4；网络抖动不再直接产生失败轮次
