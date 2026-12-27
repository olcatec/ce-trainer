import { enterNormal } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(12000)
  await page.clock.setFixedTime(new Date('2026-12-21T04:00:00Z'))
  await page.goto(new URL('/cleaning/', process.argv[2] ?? 'http://127.0.0.1:9033/').href)
  await enterNormal(page)
  const el = id => page.getByTestId(id)
  const button = name => page.getByRole('button', { name, exact: true })
  const ready = () => button('全体に戻す').waitFor()
  const dialog = page.getByRole('dialog')
  const book = () => page.evaluate(() => localStorage.getItem('cet:cleaning:guest:v1'))
  const rect = async () => {
    const r = await el('cleaning-canvas').boundingBox()
    assert.ok(r)
    return r
  }
  const wipe = async (y = 0) => {
    const r = await rect()
    await page.mouse.move(r.x + 5, r.y + r.height * (0.5 + y))
    await page.mouse.down()
    await page.mouse.move(r.x + r.width - 5, r.y + r.height * (0.5 + y))
    await page.mouse.up()
  }
  const eventLabel = async () => {
    if (await el('to-rush').count()) return 'イベント'
    if (await page.getByText('回して残り1か所を探そう', { exact: true }).count())
      return '見落とし探し'
    return (await page.getByText(/^(予約中|カート [123]\/3)$/).allInnerTexts())[0] ?? 'イベント'
  }
  await ready()
  await el('events').click()
  assert.ok(await el('print-1').isDisabled())
  assert.ok(await dialog.evaluate(d => d.scrollWidth === d.clientWidth))
  if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/events-mobile.png' })
  await el('start-hunt').click()
  await ready()
  assert.equal(await eventLabel(), '見落とし探し')
  assert.equal(await el('face-back').count(), 0)
  assert.equal(await el('tip').count(), 1)
  await button('拭き残しを拡大').click()
  if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/events-hunt.png' })
  for (let i = 0; i < 5 && (await eventLabel()) === '見落とし探し'; i++) {
    await wipe()
    if ((await eventLabel()) === '見落とし探し') await button('拭き残しを拡大').click()
  }
  await ready()
  assert.equal(await eventLabel(), 'イベント')
  assert.equal(await book(), null)
  assert.equal(await el('previous').count(), 0)
  await wipe()
  const rate = await el('coverage').innerText()
  await el('events').click()
  await el('start-cart').click()
  assert.equal(await eventLabel(), '予約中')
  assert.equal(await el('coverage').innerText(), rate)
  await el('events').click()
  await button('イベントの予約を取り消す').click()
  assert.equal(await el('coverage').innerText(), rate)
  await el('events').click()
  await el('start-cart').click()
  await button('スキップして次へ').click()
  await ready()
  const seen = []
  for (let i = 1; i <= 3; i++) {
    assert.equal(await eventLabel(), 'カート ' + i + '/3')
    const device = await el('device').innerText()
    seen.push(device)
    for (let j = 0; j < 140 && (await eventLabel()) === 'カート ' + i + '/3'; j++) {
      await button('拭き残しを拡大').click()
      await wipe()
    }
    await ready()
    console.log(i, device, await el('coverage').innerText(), await eventLabel())
    assert.match(await el('previous').innerText(), /100.0%/)
  }
  assert.equal(new Set(seen).size, 3)
  assert.equal(await eventLabel(), 'イベント')
  assert.equal(await el('device').innerText(), '輸液ポンプ')
  assert.match(await el('reward').innerText(), /カート達成/)
  const saved = JSON.parse(await book())
  assert.equal(saved.finished, 3)
  assert.ok(saved.prints)
  await page.reload()
  await enterNormal(page)
  await ready()
  await el('events').click()
  await dialog.getByText('達成済み').waitFor()
  const unlocked = el('print-' + Math.log2(saved.prints))
  assert.equal(await unlocked.getAttribute('aria-pressed'), 'true')
  await el('print-0').click()
  assert.equal(await unlocked.getAttribute('aria-pressed'), 'false')
  await unlocked.click()
  await button('清拭を続ける').click()
  await wipe()
  assert.deepEqual(errors, [])
  console.log('見落とし探し、記録の分離、予約・取消、カート3台、通常列への復帰、柄の獲得・復元 OK')
} finally {
  await browser.close()
}
