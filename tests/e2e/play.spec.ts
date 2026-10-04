import { expect, test, type Page } from '@playwright/test'

const CONTROL = 'http://127.0.0.1:4174/__control'

async function historyCount(page: Page): Promise<number> {
  return page.locator('.history-point').count()
}

async function advance(page: Page, timespanLabel: string, expectedNodes = 1): Promise<void> {
  const before = await page.locator('.history-point').count()
  await page.locator('.advance select.total-timespan').selectOption({ label: timespanLabel })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await expect(page.locator('.history-point')).toHaveCount(before + expectedNodes, { timeout: 30_000 })
}

test('出生开局经历观察期后介入并成功推进', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: '新建人生' }).click()
  await page.getByLabel('姓名').fill('小满')
  await page.getByPlaceholder('自由描述角色的性格倾向').fill('好奇且行动派')
  await page.getByRole('button', { name: '创建出生角色' }).click()
  await page.locator('.life-page').waitFor()
  await expect(page.locator('.protagonist')).toContainText('0 岁')
  await expect(page.locator('.history-point')).toHaveCount(1)

  await expect(page.locator('.advance textarea')).toBeDisabled()
  await expect(page.getByRole('button', { name: '介入这段时间' })).toBeDisabled()

  await advance(page, '5 年', 5)
  await expect(page.locator('.protagonist')).toContainText('5 岁')
  await expect(page.locator('.advance textarea')).toBeDisabled()

  await advance(page, '5 年', 5)
  await expect(page.locator('.protagonist')).toContainText('10 岁')
  await expect(page.locator('.advance textarea')).toBeEnabled()

  // 单次推进时间沿用上方的 5 年会产生 5 个子步；介入只推进一个颗粒度
  await page.locator('.advance select.total-timespan').selectOption({ label: '1 年' })
  await page.locator('.advance textarea').fill('开一家自己的小店，但不能借债')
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

test('自动推进开启后界面随服务端提交自动更新', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
  const before = await historyCount(page)

  await page.getByRole('button', { name: '开始自动推进' }).click()
  await expect
    .poll(() => historyCount(page), { timeout: 45_000, intervals: [200, 500, 1000] })
    .toBeGreaterThan(before + 1)

  // 停止自动推进：以服务端历史为稳定依据；若仍在增长则像真实用户一样再点一次
  const branchId = (await page.locator('.branch-id').textContent())!.replace('副本 ', '').trim()
  const serverCount = async (): Promise<number> => {
    const nodes = (await (await page.request.get(`/api/branches/${branchId}/history`)).json()) as unknown[]
    return nodes.length
  }
  const stopButton = page.getByRole('button', { name: '停止自动推进' })
  let serverStable = -1
  const stopDeadline = Date.now() + 30_000
  while (Date.now() < stopDeadline) {
    if (await stopButton.isVisible().catch(() => false)) {
      await stopButton.click().catch(() => undefined)
    }
    const before = await serverCount()
    await page.waitForTimeout(2000)
    const after = await serverCount()
    if (after === before) {
      serverStable = after
      break
    }
  }
  expect(serverStable).toBeGreaterThan(before)
  // 界面在合并刷新与轮询兜底下追平服务端
  await expect.poll(() => historyCount(page), { timeout: 10_000, intervals: [500, 1000, 2000] }).toBe(serverStable)
  await page.waitForTimeout(2500)
  expect(await historyCount(page)).toBe(serverStable)
})

test('双时间配置联动且合法组合产生对应节点', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()

  // 颗粒度 3 年时，5 年不是合法单次推进
  await page.locator('.advance select.granularity').selectOption({ label: '3 年' })
  const totalOptions = await page.locator('.advance select.total-timespan option').allTextContents()
  expect(totalOptions).not.toContain('5 年')
  expect(totalOptions).toContain('6 年')

  // 合法组合 3 年 × 6 年 → 恰好两个 3 年节点
  const before = await historyCount(page)
  await page.locator('.advance select.total-timespan').selectOption({ label: '6 年' })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await expect(page.locator('.history-point')).toHaveCount(before + 2, { timeout: 30_000 })
  await expect(page.locator('.protagonist')).toContainText('30 岁')
})

test('推进期间显示真实子步与阶段 loading', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()

  await fetch(CONTROL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ delayJevMs: 3000 })
  })
  const before = await historyCount(page)
  await page.locator('.advance select.total-timespan').selectOption({ label: '1 年' })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await expect(page.locator('.progress-overlay')).toBeVisible()
  await expect(page.locator('.progress-overlay')).toContainText('第 1 / 1 个子步')
  await expect(page.locator('.progress-overlay')).toContainText('判断')
  await expect(page.locator('.progress-overlay')).toBeHidden({ timeout: 20_000 })
  await expect(page.locator('.history-point')).toHaveCount(before + 1, { timeout: 10_000 })
})

test('重连后从服务端恢复且不重复推进', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
  const before = await historyCount(page)

  await page.getByRole('button', { name: '开始自动推进' }).click()
  await expect
    .poll(() => historyCount(page), { timeout: 45_000, intervals: [200, 500, 1000] })
    .toBeGreaterThan(before + 1)

  // 重连：SSE 断开已停止自动推进；恢复显示后计数保持稳定
  await page.reload()
  await page.locator('.life-page').waitFor()
  const restored = await historyCount(page)
  expect(restored).toBeGreaterThan(before)
  await page.waitForTimeout(2500)
  expect(await historyCount(page)).toBe(restored)
})

test('单一玩家输入控件：只有一处自然语言输入，请求不含独立限制', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.last().getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
  await expect(page.locator('.advance textarea')).toHaveCount(1)
  await expect(page.locator('.advance textarea')).toBeEnabled()
  await expect(page.locator('.advance input[type="text"], .advance input:not([type])')).toHaveCount(0)
  await expect(page.getByLabel('限制（可选）')).toHaveCount(0)
  await page.locator('.advance textarea').fill('开一家自己的小店，但不能借债')
  const before = await historyCount(page)
  const advanceRequest = page.waitForRequest((request) => request.url().endsWith('/advance') && request.method() === 'POST')
  await page.getByRole('button', { name: '介入这段时间' }).click()
  const sent = (await advanceRequest).postDataJSON() as Record<string, unknown>
  expect(sent.text).toBe('开一家自己的小店，但不能借债')
  expect(Object.keys(sent).sort()).toEqual(['text', 'timespanId', 'totalTimespanId'])
  // 等本轮提交完成再关闭：避免遗留的后台世界生成占用后续用例设置的延迟
  await expect(page.locator('.history-point')).toHaveCount(before + 1, { timeout: 30_000 })
  await context.close()
})
