import { expect, test, type Page } from '@playwright/test'

interface SaveSummary {
  saveId: string
  title: string
  updatedAt: string
  nodeCount: number
}

async function saves(): Promise<SaveSummary[]> {
  const response = await fetch('http://127.0.0.1:4173/api/saves')
  return (await response.json()) as SaveSummary[]
}

async function openLoadEntry(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: '载入人生' }).click()
}

async function loadSource(page: Page, pick: 'latest' | 'historical'): Promise<string> {
  await openLoadEntry(page)
  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.first().waitFor()
  const count = await points.count()
  expect(count).toBeGreaterThanOrEqual(2)
  if (pick === 'historical') {
    await points.nth(0).getByRole('radio').check()
  } else {
    await points.nth(count - 1).getByRole('radio').check()
  }
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()
  return await branchIdFromPage(page)
}

async function branchIdFromPage(page: Page): Promise<string> {
  const text = await page.locator('.branch-id').textContent()
  expect(text).toBeTruthy()
  return text!.replace('副本 ', '').trim()
}

test('两个浏览器上下文从同一共享源载入各自副本', async ({ browser }) => {
  const before = await saves()
  const source = before.find((entry) => !entry.title.includes('新分支'))
  expect(source).toBeTruthy()

  const contextA = await browser.newContext()
  const contextB = await browser.newContext()
  const pageA = await contextA.newPage()
  const pageB = await contextB.newPage()

  const branchA = await loadSource(pageA, 'latest')
  const branchB = await loadSource(pageB, 'historical')
  expect(branchA).not.toBe(branchB)
  expect(branchA).not.toBe(source!.saveId)
  expect(branchB).not.toBe(source!.saveId)

  await expect(pageA.locator('.protagonist')).toContainText('林晚')
  await expect(pageA.locator('.protagonist')).toContainText('26 岁')
  await expect(pageB.locator('.protagonist')).toContainText('林晚')
  await expect(pageB.locator('.protagonist')).toContainText('24 岁')
  for (const page of [pageA, pageB]) {
    await expect(page.locator('.current-world')).toContainText('小城')
  }

  const after = await saves()
  expect(after).toHaveLength(before.length + 2)
  expect(after.find((entry) => entry.saveId === source!.saveId)).toEqual(source)

  await contextA.close()
  await contextB.close()
})

test('进行中页面可以阅读历史但不能原地跳回', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await loadSource(page, 'latest')

  const currentMarker = page.locator('.restore-point-current')
  await expect(currentMarker).toHaveText('当前')

  const historyPoints = page.locator('.history-point')
  const historyCount = await historyPoints.count()
  expect(historyCount).toBeGreaterThanOrEqual(2)

  const savesBeforeLoadAction = await saves()
  await historyPoints.first().getByRole('button', { name: '查看' }).click()
  await expect(page.locator('.history-detail')).toBeVisible()
  await expect(currentMarker).toHaveText('当前')
  expect(await saves()).toEqual(savesBeforeLoadAction)

  await page.getByRole('button', { name: '回到载入入口' }).click()
  await page.locator('.load-page').waitFor()

  const sourceCard = page.locator('.save-card', { hasText: '林晚' }).filter({ hasNotText: '新分支' })
  await sourceCard.getByRole('button', { name: '查看恢复点' }).click()
  const points = page.locator('.restore-point')
  await points.nth(0).getByRole('radio').check()
  await page.getByRole('button', { name: '载入此恢复点' }).click()
  await page.locator('.life-page').waitFor()

  const after = await saves()
  expect(after).toHaveLength(savesBeforeLoadAction.length + 1)

  await context.close()
})

test('历史兼容而输入收敛：旧约束文字仍可显示，新一轮只能提交单一文本', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await loadSource(page, 'latest')
  await expect(page.locator('.declaration')).toContainText('把第一本书写完')
  await expect(page.locator('.legacy-limits')).toContainText('不接商业稿')
  await expect(page.locator('.advance textarea')).toHaveCount(1)
  await expect(page.getByLabel('限制（可选）')).toHaveCount(0)
  await context.close()
})
