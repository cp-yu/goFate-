import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createLifeStore } from '../../src/foundation/save.ts'
import { LIFE_VERSION, type LifeRecord } from '../../src/gameplay/model.ts'
import { createApp } from '../../src/server/app.ts'
import { fakeJudge, makeCatalog, noWriter, noul } from './helpers.ts'

const servers: { close(): void }[] = []
afterEach(() => servers.splice(0).forEach((server) => server.close()))

async function start() {
  const dir = await mkdtemp(join(tmpdir(), 'gofate-web-'))
  const webDist = join(dir, 'web')
  await mkdir(join(webDist, 'assets'), { recursive: true })
  await writeFile(join(webDist, 'index.html'), '<html>首页</html>')
  await writeFile(join(webDist, 'assets', 'a.js'), 'console.log(1)')
  await mkdir(join(dir, 'web2'))
  await writeFile(join(dir, 'web2', 'secret.txt'), '不该被读到')
  const judge = fakeJudge((_s, q) => Object.fromEntries(Object.keys(q).map((id) => [id, noul(0.9)])))
  const server = createApp({ catalog: makeCatalog([], []), judge, writer: noWriter, store: createLifeStore<LifeRecord>(join(dir, 'lives'), LIFE_VERSION), webDist })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

describe('网页文件服务', () => {
  it('静态文件正常返回，未知路径回到首页', async () => {
    const base = await start()
    expect(await (await fetch(base + '/assets/a.js')).text()).toBe('console.log(1)')
    expect(await (await fetch(base + '/life/abc')).text()).toContain('首页')
  })

  it('无法解码的路径不会让服务崩溃，之后请求照常响应', async () => {
    const base = await start()
    const bad = await fetch(base + '/%E0%A4%A')
    expect(await bad.text()).toContain('首页')
    expect((await fetch(base + '/')).status).toBe(200)
  })

  it('路径穿越到同名前缀的兄弟目录也读不到文件', async () => {
    const base = await start()
    // fetch 会先把 /../ 规整掉，这里用原始请求行
    const body = await new Promise<string>((resolve, reject) => {
      get(base + '/..%2fweb2/secret.txt', (res) => {
        let text = ''
        res.on('data', (d) => (text += d))
        res.on('end', () => resolve(text))
      }).on('error', reject)
    })
    expect(body).not.toContain('不该被读到')
  })
})
