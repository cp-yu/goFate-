import { guardedJudge, createTypeSafeJudge } from '../foundation/judge.ts'
import { createLifeStore } from '../foundation/save.ts'
import { createChatWriter, guardedWriter } from '../foundation/writer.ts'
import { loadCatalog } from '../gameplay/catalog.ts'
import { LIFE_VERSION, type LifeRecord } from '../gameplay/model.ts'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'

const config = loadConfig()
const app = createApp({
  catalog: loadCatalog(config.dataPath),
  judge: guardedJudge(createTypeSafeJudge(config.judge)),
  writer: guardedWriter(createChatWriter(config.writer)),
  store: createLifeStore<LifeRecord>(config.saveDir, LIFE_VERSION),
  webDist: config.webDist
})

if (!config.judge.key) console.warn('提示：未配置 TYPE_SAFE_API_KEY，推进到需要 Jev 判断时会明确报错')
if (!config.writer.key) console.warn('提示：未配置 LLM_API_KEY，需要撰写文字时会明确报错')
app.listen(config.port, config.host, () => {
  console.log(`goFate! 已启动：http://${config.host}:${config.port}${config.host === '127.0.0.1' ? '（仅本机；局域网访问请设置 HOST=0.0.0.0）' : ''}`)
})
