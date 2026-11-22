import { expect, test as base, type Page } from '@playwright/test'
import { startE2EServer } from '../../scripts/e2e-server.ts'

const test = base.extend({
  baseURL: async ({}, use) => {
    const server = await startE2EServer()
    try {
      await use(server.url)
    } finally {
      await server.close()
    }
  }
})

const entries = (page: Page) => page.getByRole('list', { name: '人生经历' }).locator('.entry')
/** 文字还在边生成边显示时（live），这一年的计时还没有开始 */
const settled = (page: Page) => expect(page.locator('.entry.live')).toHaveCount(0)

async function startLife(page: Page) {
  await page.goto('/')
  await expect(page.getByText(/体验你的一生，偶尔推一把/)).toBeVisible()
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
    await settled(page)
  }
  await expect(page.getByText('下一年：9 岁')).toBeVisible()
  // 4 岁这一年没有合适的事件，由 LLM 当场写
  await expect(entries(page).nth(4)).toHaveClass(/llm/)
  await expect(entries(page).nth(4)).toContainText('你在院子里发呆。')
  await expect(entries(page).nth(3)).toHaveClass(/catalog/)

  // 点进输入框：自动播放暂停
  const input = page.getByLabel('推一把')
  await expect(input).toBeEnabled()
  await expect(input).toHaveAttribute('placeholder', '写下你想做的事，例如：去考清华')
  await input.click()
  await expect(page.getByText('正在输入，已暂停')).toBeVisible()
  await page.clock.runFor(30_000)
  await expect(entries(page)).toHaveCount(9)

  // 第一次判断失败：显示原因和重试，输入保留
  await input.fill('期末考第一')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toContainText('请求超时')
  await expect(input).toHaveValue('期末考第一')
  await expect(entries(page)).toHaveCount(9)
  await page.getByRole('button', { name: '重试' }).click()
  await expect(entries(page)).toHaveCount(10)
  const pushed = entries(page).nth(9)
  await expect(pushed).toContainText('你推了一把：「期末考第一」')
  await expect(pushed).toContainText('很难：像你这样的人大多会失败，只有少数能做到（成功率 20%）')
  await expect(pushed.locator('.push')).toHaveText(/（成功率 20%） (成功|失败)$/)
  await expect(pushed).not.toContainText('基础')
  await expect(pushed).not.toContainText('修正')
  await expect(pushed).toContainText('你在考场上拼尽了全力。')
  await expect(page.getByText(/进行中：/)).toHaveCount(0)

  // 提交后继续自动播放：10、11 岁，12 岁死亡 → 总结
  await page.clock.runFor(7100)
  await expect(entries(page)).toHaveCount(11)
  await page.clock.runFor(7100)
  await expect(entries(page)).toHaveCount(12)
  await page.clock.runFor(7100)
  await expect(entries(page).last()).toContainText('你死了。')
  await expect(page.getByTestId('score')).toBeVisible()
  await expect(page.getByTestId('grade')).toBeVisible()
  const rollRecord = page.getByText(/9 岁 期末考第一（20%）[✓✗]/)
  await expect(rollRecord).toBeVisible()
  const resultWord = (await rollRecord.innerText()).endsWith('✓') ? '成功' : '失败'
  await expect(pushed.locator('.push')).toContainText(`（成功率 20%） ${resultWord}`)

  // 总结第一次生成失败：分数与记录照常显示，称号与总结可以重试
  await expect(page.getByRole('alert')).toContainText('LLM 超时')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByTestId('title')).toHaveText('屡败屡战的复读之王')

  // 刷新后回到同一局，直接显示已保存的总结
  await page.reload()
  await expect(page.getByTestId('title')).toHaveText('屡败屡战的复读之王')
  await expect(entries(page)).toHaveCount(13)
})

for (const { id, birth, now, goal, mark } of [
  { id: 'c'.repeat(24), birth: '女孩', now: '成功', goal: '做到了', mark: '✓' },
  { id: 'd'.repeat(24), birth: '男孩', now: '失败', goal: '没做到', mark: '✗' }
]) {
  test(`当年推一把：确定显示「${now}」，不建立多年目标`, async ({ page }) => {
    await page.clock.install()
    await page.goto(`/life/${id}`)
    await expect(entries(page).first()).toContainText(`你出生了，是个${birth}。`)
    await page.getByRole('button', { name: '切换为手动' }).click()
    const input = page.getByLabel('推一把')
    await input.fill('赢得校内短跑比赛')
    await input.press('Enter')
    await expect(entries(page).last().locator('.push')).toHaveText(`你推了一把：「赢得校内短跑比赛」——很难：像你这样的人大多会失败，只有少数能做到（成功率 20%） ${now}`)
    await expect(page.getByRole('complementary')).not.toContainText('进行中')
    await page.getByRole('button', { name: '下一年', exact: true }).click()
    await expect(entries(page).last().locator('.age')).toHaveText('10 岁')
  })

  test(`多年目标：进行中不显示把握和期限，见分晓时显示「${goal}」`, async ({ page }) => {
    await page.clock.install()
    await page.goto(`/life/${id}`)
    await expect(entries(page).first()).toContainText(`你出生了，是个${birth}。`)
    await page.getByRole('button', { name: '切换为手动' }).click()
    const input = page.getByLabel('推一把')
    await input.fill('考上清华')
    await input.press('Enter')
    const log = entries(page)
    const sidebar = page.getByRole('complementary')
    const ongoing = sidebar.getByText('进行中：考上清华', { exact: true })
    await expect(log).toHaveCount(2)
    await expect(log.last().locator('.push')).toHaveText('你定下长期目标「考上清华」')
    await expect(log.last()).toContainText('你开始每天刷题。')
    await expect(ongoing).toBeVisible()
    await expect(sidebar).not.toContainText(/成功率|把握|到期/)

    const next = page.getByRole('button', { name: '下一年', exact: true })
    await next.click()
    await expect(log).toHaveCount(3)
    await expect(ongoing).toBeVisible()
    await expect(sidebar).not.toContainText(/成功率|把握|到期/)
    await next.click()
    await expect(log).toHaveCount(4)
    await expect(log.last().locator('.push')).toHaveText(`长期目标「考上清华」见分晓——很难：像你这样的人大多会失败，只有少数能做到（成功率 20%） ${goal}`)
    await expect(log.last()).toContainText('你在考场上拼尽了全力。')
    await expect(ongoing).toHaveCount(0)

    await next.click()
    await expect(page.getByText(`9～11 岁 考上清华（20%）${mark}`, { exact: true })).toBeVisible()
    await expect(page.getByTestId('title')).toHaveText('屡败屡战的复读之王')
  })
}

test('刷新页面后从最后保存的那一年继续', async ({ page }) => {
  await page.clock.install()
  await startLife(page)
  await page.clock.runFor(1000)
  await expect(entries(page)).toHaveCount(1)
  for (let n = 2; n <= 3; n += 1) {
    await page.clock.runFor(7100)
    await expect(entries(page)).toHaveCount(n)
    await settled(page)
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

test('旧版本存档的链接：提示来自旧版本，并提供开新局入口', async ({ page }) => {
  await page.goto(`/life/${'b'.repeat(24)}`)
  await expect(page.getByRole('alert')).toContainText('这局人生来自旧版本，无法继续')
  await page.getByRole('button', { name: '开新局' }).click()
  await expect(page.getByRole('heading', { name: 'goFate!' })).toBeVisible()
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
