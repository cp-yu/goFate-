import { expect, test, type Page } from '@playwright/test'

const CONTROL = 'http://127.0.0.1:4174/__control'

async function historyCount(page: Page): Promise<number> {
  return page.locator('.history-point').count()
}

async function loadSeedLife(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
}

test('世界三个阶段可区分且生成完成不自动进入', async ({ page }) => {
  await fetch(CONTROL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ delayWorldMs: 2000, adoptWorldNext: false })
  })
  await loadSeedLife(page)

  await page.locator('.advance select.granularity').selectOption({ label: '1 年' })
  await page.getByRole('button', { name: '让生活自己流动' }).click()

  const banner = page.locator('.world-banner')
  await expect(banner).toHaveText('上帝创建新的世界版本中', { timeout: 30_000 })
  await expect(banner).toHaveText('有了一个新的世界版本，快去探索吧', { timeout: 30_000 })

  // 重连（重新载入页面）读取服务端状态：恢复游玩页不重复推进；随后经载入入口复制副本
  const countBefore = await historyCount(page)
  await page.reload()
  await page.locator('.life-page').waitFor()
  expect(await historyCount(page)).toBe(countBefore)
  await page.getByRole('button', { name: '回到载入入口' }).click()
  await page.locator('.load-page').waitFor()
  await page.getByRole('button', { name: '载入人生' }).click()
  const copyCard = page.locator('.save-card', { hasText: '新分支' }).first()
  await copyCard.getByRole('button', { name: '查看恢复点' }).click()
  await page.locator('.restore-point').first().waitFor()
  await page.locator('.restore-point').last().getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
  expect(await historyCount(page)).toBe(countBefore)
  await expect(page.locator('.world-banner')).toHaveCount(0)
})

test('推进采用新世界时呈现进入提示', async ({ page }) => {
  await fetch(CONTROL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ delayWorldMs: 0, adoptWorldNext: false })
  })
  await loadSeedLife(page)
  await page.locator('.advance select.granularity').selectOption({ label: '1 年' })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await expect(page.locator('.world-banner')).toHaveText('有了一个新的世界版本，快去探索吧', { timeout: 30_000 })
  await expect(page.locator('.current-world')).toContainText('南方小城')

  await fetch(CONTROL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ adoptWorldNext: true })
  })
  await page.locator('.advance select.granularity').selectOption({ label: '1 年' })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await expect(page.locator('.world-banner')).toHaveText('wow，你进入了一个新的版本诶', { timeout: 30_000 })
  await expect(page.locator('.current-world')).toContainText('浮空群岛', { timeout: 30_000 })
})
