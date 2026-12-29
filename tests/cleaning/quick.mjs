// node tests/cleaning/quick.mjs http://127.0.0.1:9078/
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    let now = 1000
    performance.now = () => now
    window.addTime = ms => {
      now += ms
    }
    const key = 'cet:cleaning:guest:v1'
    const book = { finished: 4 }
    for (const id of ['infusion-pump', 'enteral-feeding-pump', 'insulin-pump', 'rapid-infuser']) {
      book['plays_' + id] = 1
      book['rate_' + id] = 1000
    }
    localStorage.setItem(key, JSON.stringify(book))
  })
  const el = id => page.getByTestId(id)
  const btn = name => page.getByRole('button', { name, exact: true })
  const ready = () => btn('全体に戻す').waitFor()
  const shot = async name => {
    if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/cc-' + name + '.png' })
  }
  const time = async ms => page.evaluate(ms => window.addTime(ms), ms)
  await page.goto(new URL('cleaning/', process.argv[2]).href)
  await page.getByRole('button', { name: '返却ラッシュ', exact: true }).click()
  await ready()
  assert.equal(await page.getByText('60秒の返却ラッシュ', { exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: /30秒|60秒/ }).count(), 0)
  assert.equal(await el('gesture-hint').count(), 0)
  await page.getByText('1本指でなぞって開始').waitFor()
  await shot('start')
  await el('collection').click()
  await btn('カテゴリー').click()
  assert.match(await el('category-medals').innerText(), /1 \/ 12/)
  assert.match(await el('category-1').innerText(), /コンプリート/)
  await shot('medals')
  await el('category-0').click()
  assert.equal(await btn('未登録').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('[data-testid^="card-"]').count(), 11)
  await shot('filter')
  await btn('清拭を続ける').click()
  await ready()
  await time(50000)
  assert.equal(parseFloat(await el('rush-time').innerText()), 60)
  const timer = page.getByRole('timer', { name: '残り時間' })
  assert.ok(await timer.isVisible())
  assert.equal(await el('rush-bar').getAttribute('width'), '100')
  await btn('拭き残しを拡大').click()
  await page.touchscreen.tap(195, 422)
  await el('tip').waitFor()
  await time(30000)
  await page.locator('[data-testid="rush-bar"][width="50"]').waitFor({ state: 'attached' })
  assert.equal(parseFloat(await el('rush-time').innerText()), 30)
  const normal = await timer.evaluate(el => getComputedStyle(el).backgroundColor)
  await time(20000)
  await timer.getByText('10.0秒').waitFor()
  assert.notEqual(await timer.evaluate(el => getComputedStyle(el).backgroundColor), normal)
  await time(7000)
  await page.getByText('ラスト3秒！').waitFor()
  await time(2000)
  await page.getByText('ラスト1秒！').waitFor()
  await time(1000)
  await el('result-hero').waitFor()
  assert.match(await el('result-hero').innerText(), /60秒/)
  assert.match(await el('result-login').innerText(), /自己ベストと直近5回/)
  assert.match(await el('result-login').innerText(), /次のプレイから/)
  await page.evaluate(() => document.body.setAttribute('data-offline', ''))
  assert.equal(await el('result-login').isVisible(), false)
  await page.evaluate(() => document.body.removeAttribute('data-offline'))
  await shot('countdown')
  await btn('もう一度挑戦').click()
  await ready()
  assert.equal(parseFloat(await el('rush-time').innerText()), 60)
  await btn('じっくりモードへ').click()
  await ready()
  assert.equal(await el('rush-time').count(), 0)
  await btn('拭き残しを拡大').click()
  await page.touchscreen.tap(195, 422)
  await el('tip').waitFor()
  await time(1100)
  const before = await el('coverage').innerText()
  assert.notEqual(before, '0.0%')
  const tip = await el('tip').innerText()
  await el('to-rush').click()
  await ready()
  assert.equal(parseFloat(await el('rush-time').innerText()), 60)
  await btn('拭き残しを拡大').click()
  await page.touchscreen.tap(195, 422)
  await el('tip').waitFor()
  await time(60000)
  await el('result-hero').waitFor()
  await btn('じっくりモードに戻る').click()
  await ready()
  assert.equal(await el('coverage').innerText(), before)
  assert.equal(await el('tip').innerText(), tip)
  assert.ok(await el('to-rush').isVisible())
  await shot('resumed')
  await btn('終了').click()
  assert.equal(await page.getByRole('dialog').locator('details').count(), 0)
  assert.equal(await el('result-login').count(), 0)
  await btn('この台も記録する').click()
  await el('result-hero').waitFor()
  assert.match(await el('result-hero').innerText(), /1\.1秒/)
  assert.match(await el('result-login').innerText(), /ピカピカ図鑑/)
  await shot('normal-login')
  // 認可画面への遷移だけを検証し、外部サービスには接続しない。
  await page.route('**/auth/authorize?*', route => route.fulfill({ status: 204 }))
  const request = page.waitForRequest('**/auth/authorize?*')
  await el('result-login').getByRole('button', { name: 'MANAMED ID でログイン' }).click()
  const url = new URL((await request).url())
  assert.equal(
    url.searchParams.get('redirect_uri'),
    new URL('/auth/callback/', process.argv[2]).href
  )
  assert.equal(
    await page.evaluate(() => JSON.parse(sessionStorage.getItem('cet:login')).returnTo),
    '/cleaning/'
  )
  assert.deepEqual(errors, [])
  console.log('既存記録でメダル・未登録絞込、60秒・再挑戦、終了後に通常の拭き跡と時計を復元 OK')
} finally {
  await browser.close()
}
