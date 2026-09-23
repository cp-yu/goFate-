import { test } from '@playwright/test'

test('debug freeze', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '新建人生' }).click()
  await page.locator('.creation-page input').first().fill('小满')
  await page.getByRole('button', { name: '创建出生角色' }).click()
  await page.locator('.life-page').waitFor()
  await page.locator('.advance select.total-timespan').selectOption({ label: '5 年' })
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: '让生活自己流动' }).click()
  await page.waitForTimeout(6000)
  console.log('PROBE:', await page.evaluate(async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    try {
      const response = await fetch('/api/rules', { signal: controller.signal })
      clearTimeout(timer)
      return `rules ${response.status}`
    } catch {
      clearTimeout(timer)
      return 'rules FAILED'
    }
  }))
  const resources = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((entry) => entry.name.includes('/api/'))
      .map((entry) => `${entry.name.split('4173')[1].slice(0, 44)} dur=${Math.round(entry.duration)} size=${entry.transferSize}`)
  )
  console.log('RESOURCES:')
  for (const line of resources) console.log('  ', line)
  const probeOther = await page.context().request.get('http://127.0.0.1:4173/api/rules')
  console.log('CONTEXT REQUEST:', probeOther.status())
})
