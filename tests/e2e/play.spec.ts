import { expect, test, type Page } from '@playwright/test'

const entries = (page: Page) => page.getByRole('list', { name: '人生经历' }).locator('.entry')

async function startLife(page: Page) {
  await page.goto('/')
  const talents = page.locator('button.talent')
  for (const index of [0, 1, 2]) await talents.nth(index).click()
  await page.getByRole('button', { name: '确定天赋' }).click()
  // 智力 8，其余属性点依次分完
  for (let i = 0; i < 8; i += 1) await page.getByRole('button', { name: '增加智力' }).click()
  for (const name of ['颜值', '体质', '家境', '智力']) {
    const up = page.getByRole('button', { name: `增加${name}` })
    while ((await page.getByTestId('points-left').innerText()) !== '0' && (await up.isEnabled())) await up.click()
  }
  expect(await page.getByTestId('points-left').innerText()).toBe('0')
  // 自律 +3，其余性格 -5，总和一定不超过上限
  for (const name of ['野心', '冒险', '情义', '叛逆']) for (let i = 0; i < 5; i += 1) await page.getByRole('button', { name: `减少${name}` }).click()
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: '增加自律' }).click()
  await page.getByRole('button', { name: '开始人生' }).click()
  await page.waitForURL(/\/life\/[a-f0-9]+$/)
}

test('一局人生：开局 → 自动播放 → 打字暂停并推一把（失败后重试）→ 总结（失败后重试）→ 刷新仍在', async ({ page }) => {
  await page.clock.install()
  await startLife(page)

  // 0～8 岁自动播放，每年约 7 秒；9 岁之前不能推一把
  await page.clock.runFor(1000)
  await expect(entries(page)).toHaveCount(1)
  await expect(page.getByLabel('推一把')).toBeDisabled()
  await expect(page.getByLabel('推一把')).toHaveAttribute('placeholder', '9 岁起可以推一把')
  for (let n = 2; n <= 9; n += 1) {
    await page.clock.runFor(7100)
    await expect(entries(page)).toHaveCount(n)
  }
  await expect(page.getByText('下一年：9 岁')).toBeVisible()

  // 点进输入框：自动播放暂停
  const input = page.getByLabel('推一把')
  await expect(input).toBeEnabled()
  await input.click()
  await expect(page.getByText('正在输入，已暂停')).toBeVisible()
  await page.clock.runFor(30_000)
  await expect(entries(page)).toHaveCount(9)

  // 第一次判断失败：显示原因和重试，输入保留
  await input.fill('去考清华')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toContainText('请求超时')
  await expect(input).toHaveValue('去考清华')
  await expect(entries(page)).toHaveCount(9)
  await page.getByRole('button', { name: '重试' }).click()
  await expect(entries(page)).toHaveCount(10)
  const pushed = entries(page).nth(9)
  await expect(pushed).toContainText('你推了一把：「去考清华」')
  await expect(pushed).toContainText('难度「很难」20%')
  await expect(pushed).toContainText('智力 8 → +12%')
  await expect(pushed).toContainText('自律 3（顺着正面）→ +6%')
  await expect(pushed).toContainText('= 38%')
  await expect(pushed).toContainText('他在考场上发挥失常。')
  await expect(page.getByText('命运方向：「去考清华」')).toBeVisible()

  // 提交后继续自动播放：10、11 岁，12 岁死亡 → 总结
  await page.clock.runFor(7100)
  await expect(entries(page)).toHaveCount(11)
  await page.clock.runFor(7100)
  await expect(entries(page)).toHaveCount(12)
  await page.clock.runFor(7100)
  await expect(entries(page).last()).toContainText('你死了。')
  await expect(page.getByTestId('score')).toBeVisible()
  await expect(page.getByTestId('grade')).toBeVisible()
  await expect(page.getByText(/9 岁 去考清华（38%）[✓✗]/)).toBeVisible()

  // 总结第一次生成失败：分数与记录照常显示，称号与总结可以重试
  await expect(page.getByRole('alert')).toContainText('LLM 超时')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByTestId('title')).toHaveText('屡败屡战的复读之王')

  // 刷新后回到同一局，直接显示已保存的总结
  await page.reload()
  await expect(page.getByTestId('title')).toHaveText('屡败屡战的复读之王')
  await expect(entries(page)).toHaveCount(13)
})

test('刷新页面后从最后保存的那一年继续', async ({ page }) => {
  await page.clock.install()
  await startLife(page)
  await page.clock.runFor(1000)
  await expect(entries(page)).toHaveCount(1)
  for (let n = 2; n <= 3; n += 1) {
    await page.clock.runFor(7100)
    await expect(entries(page)).toHaveCount(n)
  }
  const url = page.url()
  await page.reload()
  expect(page.url()).toBe(url)
  await expect(entries(page)).toHaveCount(3)
  await expect(page.getByText('下一年：3 岁')).toBeVisible()
  await page.clock.runFor(1000)
  await page.clock.runFor(7100)
  await expect(entries(page)).toHaveCount(4)
})

test('不存在的人生链接：提示并提供开新局入口', async ({ page }) => {
  await page.goto('/life/ffffffffffffffffffffffff')
  await expect(page.getByRole('alert')).toContainText('没有找到这局人生')
  await page.getByRole('button', { name: '开新局' }).click()
  await expect(page.getByRole('heading', { name: 'goFate!' })).toBeVisible()
})

test('播放速度：默认每年 7 秒，2× 为 3.5 秒；手动模式不自动推进，点“下一年”才过一年', async ({ page }) => {
  await page.clock.install()
  await startLife(page)
  await page.clock.runFor(1000)
  await expect(entries(page)).toHaveCount(1)

  await page.clock.runFor(6000)
  await expect(entries(page)).toHaveCount(1)
  await page.clock.runFor(1500)
  await expect(entries(page)).toHaveCount(2)

  await page.getByLabel('速度').selectOption('2')
  await page.clock.runFor(3000)
  await expect(entries(page)).toHaveCount(2)
  await page.clock.runFor(1000)
  await expect(entries(page)).toHaveCount(3)

  await page.getByRole('button', { name: '切换为手动' }).click()
  await page.clock.runFor(30_000)
  await expect(entries(page)).toHaveCount(3)
  await page.getByRole('button', { name: '下一年' }).click()
  await expect(entries(page)).toHaveCount(4)
})
