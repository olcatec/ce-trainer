// node tests/cleaning/collection.mjs http://localhost:9000/
import { enterNormal, seedDraw, startTarget } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 820 },
    deviceScaleFactor: Number(process.env.CLEANING_TEST_DPR ?? 1),
    reducedMotion: 'reduce'
  })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  // 5台仕上げたゲストが続きから遊ぶ。次の仕上げでフィットクロスを獲得。
  await page.addInitScript(() => {
    const key = 'cet:cleaning:guest:v1'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ finished: 5 }))
  })
  await seedDraw(page, 3)
  await page.goto(new URL('/cleaning/', process.argv[2] ?? 'http://localhost:9000/').href)
  await enterNormal(page)
  const el = id => page.getByTestId(id)
  const button = name => page.getByRole('button', { name })
  const ready = button('全体に戻す')
  await ready.waitFor()
  const r = await el('cleaning-canvas').boundingBox()
  const span = (await page.getByTestId('cleaning-area').boundingBox()).height
  const move = (x, y) =>
    page.mouse.move(r.x + r.width / 2 + x * span, r.y + r.height / 2 + y * span)
  async function turn(dx, dy = 0) {
    await move(0, 0)
    await page.mouse.down({ button: 'right' })
    await move(dx / span, dy / span)
    await page.mouse.up({ button: 'right' })
  }
  async function stroke(y) {
    await move(-0.46, y)
    await page.mouse.down()
    await move(0.46, y)
    await page.mouse.up()
  }
  await el('tool').click()
  const fit = el('tool-choice').locator('option[value="3"]')
  assert.equal(await fit.evaluate(option => option.disabled), true)
  await button('清拭を続ける').click()
  await startTarget(page)
  const rate = await el('coverage').innerText()
  await el('collection').click()
  assert.match(await el('collected').innerText(), /0 \/ 100/)
  assert.equal(await button('右に回す').count(), 0)
  await button('清拭を続ける').click()
  assert.equal(await el('coverage').innerText(), rate)
  const name = 'パルスオキシメータ'
  for (let i = 0; i < 6; i++) {
    const current = await el('device').innerText()
    if (current === name) break
    if (i > 0) await startTarget(page)
    await button('スキップして次へ').click()
    await page.getByRole('heading', { name: current }).waitFor({ state: 'hidden' })
    await ready.waitFor()
  }
  assert.equal(await el('device').innerText(), name)
  await turn(21, -13)
  for (const [face, rows] of [
    ['front', [-0.16, -0.07, 0.02, 0.11, 0.19]],
    ['right', [0.145, 0.185, 0.225, 0.265, 0.31]],
    ['back', [-0.055, -0.013, 0.03, 0.073, 0.116, 0.16, 0.202, 0.245]],
    ['left', [0.145, 0.185, 0.225, 0.265, 0.31]],
    ['top', [-0.16, -0.1, -0.005, 0.08, 0.14]]
  ]) {
    if (face !== 'front') await turn(-175, face === 'top' ? 175 : 0)
    if (face === 'front' || face === 'back') {
      await stroke(-0.365)
      await stroke(-0.32)
    }
    for (const y of rows) {
      await stroke(y)
      if (face === 'back') await stroke(y)
      if ((await el('device').innerText()) !== name) break
    }
    if (face !== 'top')
      assert.equal(await el('face-' + face).getAttribute('data-rate'), '1000', face)
  }
  // 取っ手の裏のように真上から届かない部分も、残り位置の案内から拭き取る。
  await ready.waitFor()
  for (let i = 0; i < 30 && (await el('device').innerText()) === name; i++) {
    await startTarget(page)
    await ready.waitFor()
  }
  await el('perfect').waitFor()
  await ready.waitFor()
  await el('collection').click()
  await button('道具と称号').click()
  assert.match(await el('rank').innerText(), /Lv\.4/)
  await button('機器一覧').click()
  assert.match(await el('collected').innerText(), /1 \/ 100/)
  await el('card-pulse-oximeter').click()
  assert.equal(await el('best-rate').innerText(), '100.0%')
  const time = await el('best-time').innerText()
  assert.match(time, /秒/)
  const canvas = page.locator('canvas[data-state="ready"]')
  await canvas.waitFor()
  const before = await canvas.screenshot()
  await button('右に回す').click()
  await page.waitForTimeout(230)
  assert.ok(!before.equals(await canvas.screenshot()))
  await page.reload()
  await enterNormal(page)
  await ready.waitFor()
  await el('tool').click()
  assert.equal(await fit.evaluate(option => option.disabled), false)
  await el('tool-choice').selectOption('3')
  await button('清拭を続ける').click()
  assert.match(await el('tool').innerText(), /フィットクロス/)
  await el('collection').click()
  await button('道具と称号').click()
  assert.equal(await el('total-finished').innerText(), '6台')
  await button('機器一覧').click()
  await el('card-pulse-oximeter').click()
  assert.equal(await el('best-time').innerText(), time)
  await el('shelf-back').click()
  await button('道具と称号').click()
  assert.equal(await page.locator('[data-unlocked=true]').count(), 4)
  assert.deepEqual(errors, [])
  console.log(
    '新機種の全5面、図鑑の登録と回転、クロス解放、レベル、ゲスト再訪時の最短タイムと累計台数 OK'
  )
} finally {
  await browser.close()
}
