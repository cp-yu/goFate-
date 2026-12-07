import { describe, expect, it } from 'vitest'
import { loadConfig } from '../../src/server/config.ts'

describe('服务配置', () => {
  it('默认只监听本机；显式设置 HOST 才对局域网开放', () => {
    expect(loadConfig({}).host).toBe('127.0.0.1')
    expect(loadConfig({ HOST: '0.0.0.0' }).host).toBe('0.0.0.0')
  })

  it('密钥同时兼容大写与小写别名键，缺失时为空（调用时才明确报错）', () => {
    expect(loadConfig({ TYPE_SAFE_API_KEY: 'a', llm_api: 'b' })).toMatchObject({ judge: { key: 'a' }, writer: { key: 'b' } })
    expect(loadConfig({}).judge.key).toBeUndefined()
  })
})
