import { enterNormal } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 0.5,
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const client = await page.context().newCDPSession(page)
  const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
  const el = id => page.getByTestId(id)
  const button = name => page.getByRole('button', { name })
  const ready = () => button('全体に戻す').waitFor()
  await page.goto(new URL('/cleaning/', process.argv[2] ?? 'http://localhost:9000/').href)
  await enterNormal(page)
  await ready()
  assert.equal(await el('device').innerText(), '生体情報モニタ')
  assert.equal(await el('face-back').count(), 0)
  for (const y of [422, 377, 467, 332, 512, 287, 557]) {
    if ((await el('device').innerText()) !== '生体情報モニタ') break
    await send('touchStart', [{ x: 14, y }])
    await send('touchMove', [{ x: 376, y }])
    await send('touchEnd', [])
    await ready()
    const rate = await el('coverage').innerText()
    console.log(y, rate)
    assert.equal(
      rate,
      (Number(await el('face-front').getAttribute('data-rate')) / 10).toFixed(1) + '%'
    )
  }
  for (let i = 0; i < 5 && (await el('device').innerText()) === '生体情報モニタ'; i++) {
    await button('拭き残しを拡大').click()
    await page.touchscreen.tap(195, 422)
    await ready()
  }
  assert.equal(await el('device').innerText(), '輸液ポンプ')
  const book = await page.evaluate(() => JSON.parse(localStorage.getItem('cet:cleaning:guest:v1')))
  console.log(book)
  assert.equal(book['rate_patient-monitor'], 1000)
  assert.equal(book['ms_patient-monitor'], undefined)
  const seen = ['生体情報モニタ', '輸液ポンプ']
  for (let i = 0; i < 5; i++) {
    await page.reload()
    await enterNormal(page)
    await ready()
    const name = await el('device').innerText()
    assert.ok(!seen.slice(-3).includes(name), name)
    seen.push(name)
  }
  console.log(seen)
  await el('collection').click()
  await page.getByRole('searchbox').fill('生体情報モニタ')
  await el('card-patient-monitor').click()
  await el('clean-selected').click()
  await ready()
  await el('face-back').waitFor({ state: 'attached' })
  assert.equal(await el('device').innerText(), '生体情報モニタ')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
