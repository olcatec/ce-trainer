// node tests/cleaning/rush.mjs http://localhost:9000/
import { seedDraw } from './fixtures.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce'
  })
  // 時間計測用に1台目だけモニタになる抽選値を使う。
  await seedDraw(page, 2186)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  // 描画フレームを止めず、作業時計に渡す時間だけを進める。
  await page.addInitScript(() => {
    let time = 1000
    performance.now = () => time
    window.advanceRush = ms => {
      time += ms
    }
  })
  const tick = ms =>
    page.evaluate(
      ms =>
        new Promise(resolve => {
          window.advanceRush(ms)
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        }),
      ms
    )
  const el = id => page.getByTestId(id)
  const btn = name => page.getByRole('button', { name, exact: true })
  const ready = () => btn('全体に戻す').waitFor()
  const shot = async name => {
    if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/v8-' + name + '.png' })
  }
  const time = async () => parseFloat(await el('rush-time').innerText())
  const book = () => page.evaluate(() => localStorage.getItem('cet:cleaning:guest:v1'))
  await page.goto(new URL('/cleaning/', process.argv[2]).href)
  await page.getByRole('button', { name: '返却ラッシュ', exact: true }).click()
  await ready()
  assert.equal(await book(), null)
  assert.equal(await page.getByText('60秒の返却ラッシュ', { exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: /30秒|60秒/ }).count(), 0)
  assert.equal(await el('gesture-hint').count(), 0)
  await tick(75000)
  assert.equal(await time(), 60)
  assert.equal(await el('rush-bar').getAttribute('width'), '100')
  assert.equal(await el('face-back').count(), 0)
  await page.touchscreen.tap(195, 422)
  await el('tip').waitFor()
  const tipBox = await el('tip').boundingBox()
  const timer = await page.getByRole('timer').boundingBox()
  const area = await el('cleaning-area').boundingBox()
  assert.ok(tipBox.y >= timer.y + timer.height && tipBox.y + tipBox.height <= area.y)
  assert.equal(await el('cleaning-play').getAttribute('data-sim-phase'), 'playing')
  await tick(2200)
  assert.equal(await time(), 57.8)
  await shot('rush')
  assert.equal(await el('events').count(), 0)
  assert.equal(await el('collection').count(), 0)
  assert.equal(await btn('終了').count(), 0)
  assert.equal(await page.getByText('60秒の返却ラッシュ', { exact: true }).count(), 0)
  const hidden = value =>
    page.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }, value)
  await hidden(true)
  await tick(1700)
  await hidden(false)
  await tick(0)
  assert.equal(await time(), 56.1)
  for (let i = 0; i < 18 && (await el('device').innerText()) === '生体情報モニタ'; i++) {
    await btn('拭き残しを拡大').click()
    await page.mouse.move(2, 422)
    await page.mouse.down()
    await page.mouse.move(388, 422)
    await page.mouse.up()
    await ready()
  }
  const second = await el('device').innerText()
  assert.notEqual(second, '生体情報モニタ')
  assert.match(await el('rush-previous').innerText(), /100%/)
  assert.equal(parseInt(await el('rush-score').innerText()), 100)
  await tick(26100)
  assert.equal(await time(), 30)
  assert.equal(await el('rush-bar').getAttribute('width'), '50')
  await tick(22200)
  assert.equal(await time(), 7.8)
  await btn('拭き残しを拡大').click()
  await page.touchscreen.tap(195, 422)
  const score = parseInt(await el('rush-score').innerText())
  assert.ok(await el('tip').getAttribute('data-tip'))
  const secondTip = await el('tip').innerText()
  assert.ok(score > 100 && score < 200, score)
  await shot('last')
  await tick(7799)
  assert.equal(await time(), 0.1)
  await tick(1)
  const hero = el('result-hero')
  await hero.waitFor()
  assert.equal(await el('cleaning-play').getAttribute('data-sim-phase'), 'result')
  assert.match(await hero.innerText(), new RegExp(score + '点'))
  assert.match(await hero.innerText(), /1台/)
  assert.match(await el('save-status').innerText(), /ログインすると/)
  assert.ok(
    await el('result-login').getByRole('button', { name: 'MANAMED ID でログイン' }).isVisible()
  )
  assert.match(await el('rush-collection').innerText(), /1機種を新規登録/)
  assert.match(await el('rush-collection').innerText(), /生体情報モニタ/)
  const registered = await book()
  assert.deepEqual(JSON.parse(registered), {
    finished: 0,
    longest: 0,
    'plays_patient-monitor': 1,
    'rate_patient-monitor': 1000
  })
  await shot('finish')
  const secondRow = page.getByRole('dialog').locator('details').filter({ hasText: second })
  await secondRow.locator('summary').click()
  assert.ok((await secondRow.innerText()).includes(secondTip))
  assert.match(await secondRow.getByTestId('tip-reference').innerText(), /「.+」/)
  const source = secondRow.getByRole('link', { name: '出典を見る' })
  assert.match(await source.getAttribute('href'), /^https:\/\//)
  await page.waitForFunction(
    link => {
      const rect = link.getBoundingClientRect()
      return link.contains(
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      )
    },
    await source.elementHandle()
  )
  await shot('second-tip')
  await el('rush-collection').click()
  await el('collection-model').and(page.locator('[data-state="ready"]')).waitFor()
  assert.equal(await el('best-rate').innerText(), '100.0%')
  await el('shelf-back').click()
  assert.equal(await btn('今回獲得').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('[data-testid^=card-]').count(), 1)
  await btn('結果に戻る').click()
  assert.match(await hero.innerText(), new RegExp(score + '点'))
  assert.equal(await book(), registered)
  await btn('もう一度挑戦').click()
  await ready()
  assert.equal(await time(), 60)
  assert.notEqual(await el('device').innerText(), '生体情報モニタ')
  assert.notEqual(await el('device').innerText(), second)
  await btn('拭き残しを拡大').click()
  await page.touchscreen.tap(195, 422)
  await hidden(true)
  await tick(61000)
  await hidden(false)
  await hero.waitFor()
  assert.equal(await el('cleaning-play').getAttribute('data-sim-phase'), 'result')
  assert.match(await hero.innerText(), new RegExp(score + '点'))
  assert.equal(await el('rush-collection').count(), 0)
  await btn('じっくりモードに戻る').click()
  await el('face-front').waitFor({ state: 'attached' })
  assert.equal(await el('face-back').count(), 0)
  await ready()
  assert.equal(await el('rush-time').count(), 0)
  assert.equal(await el('coverage').innerText(), '0.0%')
  assert.equal(await book(), registered)
  await el('collection').click()
  await page.getByRole('searchbox').fill('生体情報モニタ')
  assert.match(await el('card-patient-monitor').innerText(), /登録済み/)
  await el('card-patient-monitor').click()
  assert.equal(await el('best-time').innerText(), '—')
  await btn('清拭を続ける').click()
  await el('events').click()
  assert.match(await el('rush-report').innerText(), new RegExp('自己ベスト ' + score + '点'))
  assert.equal(await page.getByRole('dialog').getByText(/30秒/).count(), 0)
  await el('start-rush').click()
  await ready()
  assert.equal(await time(), 60)
  await btn('拭き残しを拡大').click()
  await page.touchscreen.tap(195, 422)
  await btn('リタイア').click()
  await tick(1200)
  assert.equal(await time(), 58.8)
  await btn('記録せず終了').click()
  await ready()
  assert.equal(await el('rush-time').count(), 0)
  assert.equal(await book(), registered)
  assert.deepEqual(errors, [])
  console.log(
    '60秒、非表示中も計時、連続清拭、時間切れ、部分点、再挑戦、中断、図鑑登録、通常記録の保護 OK',
    score
  )
} finally {
  await browser.close()
}
