// 浏览器测试用的服务：真实的 HTTP 接口与网页，Jev 和 LLM 换成确定的假实现，事件库换成一个很短的人生（12 岁时死亡）。
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CallFailedError } from '../src/foundation/failure.ts'
import type { Answer, JudgePort } from '../src/foundation/judge.ts'
import { createLifeStore } from '../src/foundation/save.ts'
import type { SafeWriter } from '../src/foundation/writer.ts'
import { type Catalog } from '../src/gameplay/catalog.ts'
import { loadCatalog } from '../src/server/catalog-file.ts'
import { LIFE_VERSION, type LifeRecord } from '../src/gameplay/model.ts'
import { createApp } from '../src/server/app.ts'

const real = loadCatalog('data/remake.json')
const catalog: Catalog = {
  events: new Map([
    [1, { text: '日子一天天过去。', grade: 0 }],
    [2, { text: '你在院子里发现了一只蚂蚁。', grade: 0 }],
    [3, { text: '你死了。', grade: 0, effect: { LIF: -1 } }]
  ]),
  // 去掉天赋的触发效果，让测试里的属性数值可预期
  talents: new Map([...real.talents].map(([id, talent]) => [id, { ...talent, effect: undefined, condition: undefined }])),
  ages: new Map([...Array.from({ length: 12 }, (_, age) => [age, [[[1, 1], [2, 1]]]] as [number, [number, number][][]]), [12, [[[3, 1]]]]])
}

const choice = (value: string): Answer => ({ type: 'choice', choice: value, probabilities: { [value]: 1 } })
let judgeFailedOnce = false
let summaryFailedOnce = false

const judge: JudgePort = {
  async ask(_state, questions) {
    if ('difficulty' in questions && !judgeFailedOnce) {
      judgeFailedOnce = true
      throw new CallFailedError('请求超时（5 秒）', 3)
    }
    const answers: Record<string, Answer> = {}
    for (const id of Object.keys(questions)) {
      if ('difficulty' in questions) {
        answers[id] = { difficulty: choice('hard'), attr: choice('intelligence'), trait: choice('discipline'), direction: choice('positive'), success_event: choice('c0'), fail_event: choice('c1') }[id] ?? { type: 'noul', p: 0.5 }
      } else if ('dead' in questions) {
        answers[id] = id === 'dead' ? { type: 'noul', p: 0.1 } : choice('0')
      } else {
        answers[id] = { type: 'noul', p: 0.9 }
      }
    }
    return answers
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const writer: SafeWriter = {
  async write(request, { onChunk }) {
    const summary = request.system.includes('结语')
    if (summary && !summaryFailedOnce) {
      summaryFailedOnce = true
      throw new CallFailedError('LLM 超时', 3)
    }
    const text = summary ? '屡败屡战的复读之王\n\n他的一生平淡而倔强。' : '他在考场上发挥失常。'
    for (const ch of text) {
      onChunk(ch)
      await sleep(20)
    }
    return text
  }
}

const store = createLifeStore<LifeRecord>(await mkdtemp(join(tmpdir(), 'gofate-e2e-')), LIFE_VERSION)
createApp({ catalog, judge, writer, store, webDist: 'dist/web' }).listen(4173, '127.0.0.1', () => console.log('e2e 服务已启动：http://127.0.0.1:4173'))
