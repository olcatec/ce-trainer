// node tests/cleaning/rotate.mjs http://localhost:9000/
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { enterNormal, selectDevice } from './fixtures.mjs'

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
  page.setDefaultTimeout(15000)
  const client = await page.context().newCDPSession(page)
  const send = (type, points) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const el = id => page.getByTestId(id)
  const shot = async name => {
    if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/turn-' + name + '.png' })
  }
  const face = id => el('look-' + id)
  const pair = (x, radius) => [
    { x, y: 422 - radius, id: 1 },
    { x, y: 422 + radius, id: 2 }
  ]
  async function movePair(x, radius) {
    await send('touchMove', pair(x, radius))
    await page.evaluate(
      () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
  }
  const selected = async id =>
    page.waitForFunction(
      id =>
        document.querySelector('[data-testid="look-' + id + '"]')?.getAttribute('aria-pressed') ===
        'true',
      id
    )
  const drag = async (hold = false) => {
    await send('touchStart', [{ x: 300, y: 422 }])
    if (hold) await page.waitForTimeout(420)
    await send('touchMove', [{ x: 125, y: 422 }])
    await send('touchEnd', [])
  }
  await page.goto(new URL('cleaning/', process.argv[2] ?? 'http://localhost:9000/').href)
  await enterNormal(page)
  await page.getByRole('button', { name: '全体に戻す' }).waitFor()
  assert.equal(await el('one-finger-turn').count(), 0)
  const hint = el('gesture-hint')
  assert.equal(await hint.count(), 0)
  await page.evaluate(
    () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  await shot('first')
  await drag()
  await el('tip').waitFor()
  assert.equal(await hint.count(), 0)
  await page.reload()
  await enterNormal(page)
  assert.equal(await hint.count(), 0)
  await selectDevice(page, 'patient-monitor')
  await face('right').waitFor()
  await shot('full')
  await send('touchStart', pair(55, 45))
  await send('touchEnd', [])
  assert.equal(await hint.count(), 0)
  const model = async name => {
    await page.evaluate(
      () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    return page.screenshot({
      clip: { x: 0, y: 200, width: 390, height: 440 },
      path: process.env.CLEANING_SHOTS ? 'reports/turn-' + name + '.png' : undefined
    })
  }
  const initial = await model('original')
  await send('touchStart', pair(55, 45))
  await movePair(55, 55)
  await send('touchEnd', [])
  await hint.waitFor({ state: 'hidden' })
  const fromLeft = await model('left-pinch')
  assert.ok(!initial.equals(fromLeft))
  await page.getByRole('button', { name: '全体に戻す' }).tap()
  // 指を離さずに拡大 → 回転 → 回転しながら縮小。途中で布の処理を挟まない。
  await send('touchStart', pair(335, 45))
  await movePair(335, 55)
  await selected('front')
  await shot('pinch')
  assert.ok(
    fromLeft.equals(await model('right-pinch')),
    '左右の端で同じ倍率に拡大したときに機器の位置が一致する'
  )
  await movePair(170, 55)
  await selected('right')
  await movePair(17, 45)
  await selected('back')
  await send('touchEnd', [])
  assert.equal(await el('coverage').innerText(), '0.0%')
  assert.equal(await el('tip').count(), 0)
  await drag(true)
  await el('tip').waitFor()
  const rate = await el('coverage').innerText()
  assert.notEqual(rate, '0.0%')
  assert.equal(await el('face-front').getAttribute('data-rate'), '0')
  assert.ok(Number(await el('face-back').getAttribute('data-rate')) > 0)
  await selected('back')
  assert.equal(await el('coverage').innerText(), rate)
  await shot('back')
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [568, 320],
    [390, 844]
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(250)
    await shot(width)
    for (const id of ['left', 'back', 'right', 'top', 'front']) {
      const button = face(id)
      const box = await button.boundingBox()
      assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify({ width, id, box }))
      assert.ok(
        box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= width + 1 &&
          box.y + box.height <= height + 1
      )
      await button.tap()
      await selected(id)
      assert.equal(await el('coverage').innerText(), rate)
    }
  }
  await face('right').tap()
  await drag()
  assert.ok(Number(await el('face-right').getAttribute('data-rate')) > 0)
  await page.reload()
  await enterNormal(page)
  await page.getByRole('button', { name: '全体に戻す' }).waitFor()
  assert.equal(await hint.count(), 0)
  // 複数面の台では最初の清拭後に初めて小さな案内を出し、回転で閉じる。
  await page.evaluate(() => localStorage.removeItem('cet:cleaning:two-finger:v1'))
  await page.reload()
  await enterNormal(page)
  assert.equal(await hint.count(), 0)
  await selectDevice(page, 'patient-monitor')
  await face('right').waitFor()
  assert.equal(await hint.count(), 0)
  await drag()
  await hint.waitFor()
  await send('touchStart', pair(270, 45))
  await movePair(140, 45)
  await send('touchEnd', [])
  await hint.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log('初回案内、左右のピンチで画像一致、回転とズームの同時操作、1本指清拭、5面移動 OK')
} finally {
  await browser.close()
}
