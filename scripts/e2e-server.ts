// 浏览器测试用的服务：真实的 HTTP 接口与网页，Jev 和 LLM 换成确定的假实现，事件库换成一个很短的人生（12 岁时死亡）。
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CallFailedError } from '../src/foundation/failure.ts'
import type { Answer, JudgePort } from '../src/foundation/judge.ts'
import { createLifeStore } from '../src/foundation/save.ts'
import type { SafeWriter } from '../src/foundation/writer.ts'
import { changeProps, newState, type Catalog } from '../src/gameplay/catalog.ts'
import { loadCatalog } from '../src/server/catalog-file.ts'
import { LIFE_VERSION, type LifeRecord } from '../src/gameplay/model.ts'
import { createApp } from '../src/server/app.ts'

const real = loadCatalog('data/remake.json')
const catalog: Catalog = {
  events: new Map([
    [1, { text: '日子一天天过去。', grade: 0 }],
    [2, { text: '你在院子里发现了一只蚂蚁。', grade: 0 }],
    [3, { text: '你死了。', grade: 0, effect: { LIF: -1 } }],
    [4, { text: '一件不合理的事。', grade: 0 }]
  ]),
  // 去掉天赋的触发效果，让测试里的属性数值可预期
  talents: new Map([...real.talents].map(([id, talent]) => [id, { ...talent, effect: undefined, condition: undefined }])),
  // 4 岁这一年只有一件不合理的事：没有合适的事件，由 LLM 当场写
  ages: new Map([...Array.from({ length: 12 }, (_, age) => [age, age === 4 ? [[[4, 1]]] : [[[1, 1], [2, 1]]]] as [number, [number, number][][]]), [12, [[[3, 1]]]]])
}

const choice = (value: string): Answer => ({ type: 'choice', choice: value, probabilities: { [value]: 1 } })
const level = (index: number): Answer => ({ type: 'score', probabilities: { [String(index)]: 1 } })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 每次浏览器用例独立拥有存档、故障注入状态和监听端口。 */
export async function startE2EServer() {
  let judgeFailedOnce = false
  let summaryFailedOnce = false

  // 回答规则：推一把里带“考清华”的是多年目标；多年目标到 11 岁见分晓；写出来的“后续事件”和“不合理的事”一律不合格，剧情池的事件不会被抽到（抽取由单元测试覆盖）。
  const judge: JudgePort = {
    async ask(_state, questions) {
      if ('kind' in questions && questions.kind.instructions.includes('期末考第一') && !judgeFailedOnce) {
        judgeFailedOnce = true
        throw new CallFailedError('请求超时（5 秒）', 3)
      }
      const answers: Record<string, Answer> = {}
      for (const [id, question] of Object.entries(questions)) {
        if (id === 'score') answers[id] = level(2)
        else if (id === 'kind') answers[id] = choice(question.instructions.includes('考上清华') ? 'goal' : 'now')
        else if (id === 'dead') answers[id] = { type: 'noul', p: 0.1 }
        else if (id === 'due') answers[id] = { type: 'noul', p: question.instructions.includes('今年（11 岁）') ? 0.9 : 0 }
        else if (id === 'gone') answers[id] = { type: 'noul', p: 0 }
        else if (question.type === 'choice') answers[id] = choice('0')
        else answers[id] = { type: 'noul', p: question.instructions.includes('后续事件') || question.instructions.includes('不合理') ? 0.1 : 0.9 }
      }
      return answers
    }
  }

  const writer: SafeWriter = {
    async write(request, { onChunk }) {
      if (request.system.includes('编剧')) {
        const [, from, to] = /必须在 (\d+)～(\d+) 之间/.exec(request.system) ?? []
        return JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ text: `后续事件${i}`, positive: i < 3, from: Number(from), to: Number(to) })))
      }
      const summary = request.system.includes('结语')
      if (summary && request.user.includes('期末考第一') && !summaryFailedOnce) {
        summaryFailedOnce = true
        throw new CallFailedError('LLM 超时', 3)
      }
      const text = summary ? '屡败屡战的复读之王\n\n你的一生平淡而倔强。' : request.user.includes('长期目标') && !request.user.includes('已经确定的结果') ? '你开始每天刷题。' : request.user.includes('已经确定的结果') ? '你在考场上拼尽了全力。' : '你在院子里发呆。'
      for (const ch of text) {
        onChunk(ch)
        await sleep(20)
      }
      return text
    }
  }

  const dir = await mkdtemp(join(tmpdir(), 'gofate-e2e-'))
  const store = createLifeStore<LifeRecord>(dir, LIFE_VERSION)
  // 一个旧版本的存档，用来检查旧存档的提示
  await writeFile(join(dir, `${'b'.repeat(24)}.json`), JSON.stringify({ version: 1, id: 'b'.repeat(24), fate: null }))
  // 两个马上到 9 岁的人生，9 岁和 11 岁的 20% 骰分别落在成功和失败区间。
  for (const [id, seed, birth] of [
    ['c'.repeat(24), '0000000000000013', '你出生了，是个女孩。'],
    ['d'.repeat(24), '0000000000000000', '你出生了，是个男孩。']
  ]) {
    const allocation = { charm: 5, intelligence: 5, strength: 5, money: 5 }
    const traits = { ambition: 0, adventure: 0, loyalty: 0, discipline: 0, rebellion: 0 }
    const state = newState({ ...allocation, spirit: 5 }, [])
    changeProps(state, { age: 9 })
    await store.create({
      version: LIFE_VERSION, id, seed, createdAt: '2026-01-01T00:00:00.000Z',
      start: { picked: [], talents: [], allocation, traits, traitCap: 0 }, state,
      history: [{ age: 0, lines: [birth], source: 'catalog', talents: [] }],
      pushes: [], goal: null, pool: [], ended: false
    })
  }
  const server = createApp({ catalog, judge, writer, store, webDist: 'dist/web' })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
      await rm(dir, { recursive: true, force: true })
    }
  }
}
