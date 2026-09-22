import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const CONTROL = 'http://127.0.0.1:4174/__control'

async function loadCopyFromSource(page: import('@playwright/test').Page): Promise<string> {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
  return (await page.locator('.branch-id').textContent())!.replace('副本 ', '').trim()
}

test('跨人生导出导入事件：候选进入而不搬运人生', async ({ browser }) => {
  const contextA = await browser.newContext()
  const pageA = await contextA.newPage()
  const branchA = await loadCopyFromSource(pageA)
  const savesBefore = await (await fetch('http://127.0.0.1:4173/api/saves')).json()

  const exportPromise = pageA.waitForEvent('download')
  await pageA.getByRole('button', { name: '导出本人生事件' }).click()
  const download = await exportPromise
  const exportPath = await download.path()
  const exported = JSON.parse(await readFile(exportPath!, 'utf8'))
  expect(exported.formatVersion).toBe(1)
  expect(Array.isArray(exported.events)).toBe(true)
  const raw = JSON.stringify(exported)
  for (const forbidden of ['protagonist', 'pendingRound', 'snapshot', 'worldVersions', 'relationships']) {
    expect(raw).not.toContain(`"${forbidden}"`)
  }

  const contextB = await browser.newContext()
  const pageB = await contextB.newPage()
  const branchB = await loadCopyFromSource(pageB)
  expect(branchB).not.toBe(branchA)

  await pageB.locator('.events input[type="file"]').setInputFiles({
    name: 'events.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exported))
  })
  await expect(pageB.locator('.events [role="status"]')).toContainText('已导入')

  const savesAfter = await (await fetch('http://127.0.0.1:4173/api/saves')).json()
  const sourceBefore = savesBefore.find((entry: { title: string }) => !entry.title.includes('新分支'))
  const sourceAfter = savesAfter.find((entry: { title: string }) => !entry.title.includes('新分支'))
  expect(sourceAfter).toEqual(sourceBefore)

  await contextA.close()
  await contextB.close()
})

test('无效事件文件给出反馈而不污染人生', async ({ browser }) => {
  await fetch(CONTROL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ delayWorldMs: 0 })
  })
  const context = await browser.newContext()
  const page = await context.newPage()
  const branchId = await loadCopyFromSource(page)
  const stateBefore = await (await fetch(`http://127.0.0.1:4173/api/branches/${branchId}/state`)).json()

  await page.locator('.events input[type="file"]').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ formatVersion: 99, events: [] }))
  })
  await expect(page.locator('.events .error')).toContainText(/格式版本|导入失败/)
  const stateAfter = await (await fetch(`http://127.0.0.1:4173/api/branches/${branchId}/state`)).json()
  expect(stateAfter.snapshot).toEqual(stateBefore.snapshot)

  await context.close()
})
