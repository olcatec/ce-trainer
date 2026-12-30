import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { leaveRush, startTarget, seedDraw } from './fixtures.mjs'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await seedDraw(page, 2186)
  await page.addInitScript(() => {
    let now = 100
    performance.now = () => now
    window.tick = ms => {
      now += ms
    }
  })
  const el = id => page.getByTestId(id)
  const btn = name => page.getByRole('button', { name, exact: true })
  const home = el('cleaning-home')
  const dialog = page.getByRole('dialog', { name: 'ホームに戻りますか？' })
  const root = new URL('/', process.argv[2]).href
  const play = new URL('/cleaning/', root).href
  const ready = () => btn('全体に戻す').waitFor()
  const shot = async name => {
    if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/home-' + name + '.png' })
  }
  await page.goto(play)
  await page.getByRole('button', { name: '返却ラッシュ', exact: true }).click()
  await ready()
  const major = /^(生体情報モニタ|輸液ポンプ|自動血圧計|体温計（.+）)$/
  assert.match(await el('device').innerText(), major)
  const rect = await home.boundingBox()
  assert.ok(rect.x < 24 && rect.y < 24 && rect.width >= 44 && rect.height >= 44)
  await shot('first')
  await startTarget(page)
  await el('tip').waitFor()
  await home.tap()
  await dialog.waitFor()
  await shot('confirm')
  await page.evaluate(() => window.tick(1000))
  await page.getByRole('timer').getByText('59.0秒').waitFor()
  const coverage = await el('coverage').innerText()
  await btn('キャンセル').click()
  assert.equal(page.url(), play)
  assert.equal(await el('coverage').innerText(), coverage)
  await home.click()
  await page.evaluate(() => window.tick(59000))
  await el('result-hero').waitFor()
  assert.ok(!(await dialog.isVisible()))
  await btn('もう一度挑戦').click()
  await ready()
  const second = await el('device').innerText()
  assert.match(second, major)
  assert.notEqual(second, '生体情報モニタ')
  await shot('second')
  await page.reload()
  await page.getByRole('button', { name: '返却ラッシュ', exact: true }).click()
  await ready()
  const third = await el('device').innerText()
  assert.match(third, major)
  assert.notEqual(third, second)
  await leaveRush(page)
  assert.match(await el('device').innerText(), major)
  await startTarget(page)
  await el('tip').waitFor()
  const before = await el('coverage').innerText()
  await home.click()
  await page.keyboard.press('Escape')
  assert.equal(await el('coverage').innerText(), before)
  await page.setViewportSize({ width: 1280, height: 800 })
  await home.click()
  await dialog.waitFor()
  assert.equal(page.url(), play)
  await btn('OK').click()
  await page.waitForURL(root)
  assert.deepEqual(errors, [])
  console.log(
    '開始・再挑戦・再訪の定番機器、ホーム確認、キャンセル、Esc、時間切れ、OKでサイトホームへ移動 OK'
  )
} finally {
  await browser.close()
}
