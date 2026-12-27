// スマホ相当の実際のタッチイベントで、ドラッグ途中の清拭・自由回転・1台の完了を確認する。
import { enterNormal, seedDraw, selectDevice } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: Number(process.env.CLEANING_TEST_DPR ?? 1),
    hasTouch: true,
    isMobile: true
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.addInitScript(() => {
    window.pulses = []
    Object.defineProperty(navigator, 'vibrate', {
      value: d => {
        window.pulses.push(d)
        return true
      }
    })
  })
  const client = await page.context().newCDPSession(page)
  await seedDraw(page, 1)
  await page.goto(new URL('/cleaning/', process.argv[2] ?? 'http://localhost:9000/').href)
  await enterNormal(page)
  const ready = page.getByRole('button', { name: '全体に戻す' })
  await ready.waitFor()
  await selectDevice(page, 'patient-monitor')
  const rect = await page.getByTestId('cleaning-canvas').boundingBox()
  const x = rect.x + rect.width / 2
  const y = rect.y + rect.height / 2
  const send = (type, points) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const rate = async face =>
    Number(await page.getByTestId('face-' + face).getAttribute('data-rate'))
  const swipe = async ay => {
    await send('touchStart', [{ x: x - 181, y: y + ay }])
    await send('touchMove', [{ x: x + 181, y: y + ay }])
    await send('touchEnd', [])
  }
  const rotate = async (dx, dy = 0) => {
    const held = [
      { x: x + 92, y: y - 45 },
      { x: x + 92, y: y + 45 }
    ]
    const before = await page.getByTestId('coverage').innerText()
    await send('touchStart', held)
    await send(
      'touchMove',
      held.map(p => ({ x: p.x + dx, y: p.y + dy }))
    )
    await send('touchEnd', [])
    assert.equal(await page.getByTestId('coverage').innerText(), before)
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await send('touchStart', [{ x: x - 120, y }])
  await send('touchMove', [{ x: x - 48, y }])
  await page.getByTestId('tip').waitFor()
  const first = await page.getByTestId('tip').innerText()
  const lens = page.getByTestId('touch-lens')
  await lens.waitFor()
  assert.ok((await lens.boundingBox()).x > x)
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid=touch-lens] canvas')
        .getContext('2d')
        .getImageData(96, 96, 1, 1).data[1] > 0
  )
  if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/v6-lens.png' })
  const partial = await rate('front')
  await send('touchMove', [{ x: x + 82, y }])
  await page.waitForFunction(
    n => Number(document.querySelector('[data-testid="face-front"]').dataset.rate) > n,
    partial,
    { timeout: 3000 }
  )
  assert.ok((await lens.boundingBox()).x < x)
  assert.ok(partial > 0)
  await send('touchEnd', [])
  await lens.waitFor({ state: 'hidden' })
  // 開始点・終点がどちらも機器の外にあるひと拭き。
  const before = await rate('front')
  await swipe(-55)
  assert.ok((await rate('front')) > before + 100)
  await rotate(-66, -13)
  const front = await rate('front')
  const right = await rate('right')
  await page.waitForTimeout(320)
  await swipe(70)
  assert.ok((await rate('front')) > front)
  assert.ok((await rate('right')) > right)
  assert.equal(await rate('back'), 0)
  // 2本指で回した後、片方を残せば同じ位置からなぞれる。ピンチ中は拭かない。
  const current = await page.getByTestId('coverage').innerText()
  await send('touchStart', [
    { x: x - 40, y: y - 25, id: 1 },
    { x: x + 40, y: y - 25, id: 2 }
  ])
  await send('touchMove', [
    { x: x - 55, y: y - 25, id: 1 },
    { x: x + 85, y: y - 25, id: 2 }
  ])
  await send('touchEnd', [{ x: x + 85, y: y - 25, id: 2 }])
  assert.equal(await page.getByTestId('coverage').innerText(), current)
  await send('touchMove', [{ x: x + 120, y: y - 25, id: 1 }])
  await send('touchEnd', [])
  assert.notEqual(await page.getByTestId('coverage').innerText(), current)
  await selectDevice(page, 'infusion-pump')
  await ready.click()
  await rotate(21, -13)
  for (const face of ['front', 'right', 'back', 'left', 'top']) {
    if (face !== 'front') await rotate(-175, face === 'top' ? 176 : 0)
    assert.equal(await page.getByTestId('tip').innerText(), first)
    if (face === 'front' || face === 'back') {
      const post = await rate(face)
      await swipe(-70 * Math.min(rect.width / 238, rect.height / 216))
      assert.ok((await rate(face)) > post, face + ' post')
      const top = await rate('top')
      await swipe(-81 * Math.min(rect.width / 238, rect.height / 216))
      assert.ok((await rate('top')) > top, face + ' grip')
    }
    for (let j = -92; j <= 120; j += face === 'top' ? 9 : face === 'back' ? 16 : 24) {
      await swipe(j)
      if ((await page.getByTestId('previous').count()) || (await rate(face)) === 1000) break
    }
    if (face !== 'top') assert.equal(await rate(face), 1000, face)
  }
  await page.getByRole('heading', { name: '輸液ポンプ' }).waitFor({ timeout: 5000 })
  await ready.waitFor()
  assert.match(await page.getByTestId('previous').innerText(), /100.0%/)
  assert.equal(await page.getByTestId('tip').count(), 0)
  assert.equal(await page.getByTestId('coverage').innerText(), '0.0%')
  assert.deepEqual(await page.evaluate(() => window.pulses.at(-1)), [15, 32, 24])
  const vibration = page.getByRole('checkbox', { name: '区画を拭き終えたら振動' })
  await page.getByTestId('tool').click()
  assert.equal(await vibration.isChecked(), true)
  await vibration.uncheck()
  await page.getByRole('button', { name: '清拭を続ける' }).click()
  await page.getByTestId('tool').click()
  assert.equal(await vibration.isChecked(), false)
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  assert.deepEqual(errors, [])
  console.log(
    'なぞっている途中の清拭、速いスワイプ、拡大鏡、2本指回転とピンチ、取っ手を含む5面、Tipsの維持、振動の通知と切替、100%自動搬出、次の機器への入力持ち越しなし OK'
  )
} finally {
  await browser.close()
}
