import { expect, test, type Page } from '@playwright/test'

const CONTROL = 'http://127.0.0.1:4174/__control'

async function historyCount(page: Page): Promise<number> {
  return page.locator('.history-point').count()
}

async function advance(page: Page, timespanLabel: string): Promise<void> {
  const before = await page.locator('.history-point').count()
  await page.locator('.advance select').selectOption({ label: timespanLabel })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await expect(page.locator('.history-point')).toHaveCount(before + 1, { timeout: 30_000 })
}

test('出生开局经历观察期后介入并成功推进', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: '新建人生' }).click()
  await page.locator('.creation-page input').first().fill('小满')
  await page.getByRole('button', { name: '创建出生角色' }).click()
  await page.locator('.life-page').waitFor()
  await expect(page.locator('.protagonist')).toContainText('0 岁')
  await expect(page.locator('.history-point')).toHaveCount(1)

  await expect(page.locator('.advance textarea')).toBeDisabled()
  await expect(page.getByRole('button', { name: '介入这段时间' })).toBeDisabled()

  await advance(page, '5 年')
  await expect(page.locator('.protagonist')).toContainText('5 岁')
  await expect(page.locator('.advance textarea')).toBeDisabled()

  await advance(page, '5 年')
  await expect(page.locator('.protagonist')).toContainText('10 岁')
  await expect(page.locator('.advance textarea')).toBeEnabled()

  await page.locator('.advance textarea').fill('开一家自己的小店')
  await page.locator('.advance input').first().fill('不能借债')
  const before = await historyCount(page)
  await page.getByRole('button', { name: '介入这段时间' }).click()
  await expect(page.locator('.history-point')).toHaveCount(before + 1, { timeout: 30_000 })
  await expect(page.locator('.pending-hint')).toHaveCount(0)

  const branchId = (await page.locator('.branch-id').textContent())!.replace('副本 ', '').trim()
  const forged = await page.request.post(`/api/branches/${branchId}/advance`, {
    data: { timespanId: 'y1', dice: 0.99, success: true }
  })
  expect(forged.status()).toBe(400)

  await context.close()
})

test('生成失败后展示同一尝试的重试且骰值不变', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()

  await page.locator('.advance textarea').fill('出版第二本书')
  await fetch(CONTROL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ failNextNarration: true })
  })
  await page.getByRole('button', { name: '介入这段时间' }).click()
  await page.locator('.pending-hint').waitFor()
  await expect(page.getByRole('button', { name: '重试本轮' })).toBeVisible()
  const failedCount = await historyCount(page)
  const failedSummary = await page.locator('.history-point').last().textContent()

  await page.getByRole('button', { name: '重试本轮' }).click()
  await page.locator('.pending-hint').waitFor({ state: 'detached' })
  expect(await historyCount(page)).toBe(failedCount + 1)
  expect(await page.locator('.history-point').last().textContent()).not.toBe(failedSummary)

  await context.close()
})
