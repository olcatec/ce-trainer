// node tests/cleaning/rare.mjs http://127.0.0.1:9032/
import { enterNormal, seedDraw, startTarget } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 820 },
    deviceScaleFactor: Number(process.env.CLEANING_TEST_DPR ?? 1),
    reducedMotion: 'no-preference'
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await seedDraw(page, 1)
  await page.goto(new URL('/cleaning/', process.argv[2] ?? 'http://localhost:9000/').href)
  await enterNormal(page)
  const el = id => page.getByTestId(id)
  const ready = page.getByRole('button', { name: '全体に戻す' })
  await ready.waitFor()
  const r = await el('cleaning-canvas').boundingBox()
  const span = (await page.getByTestId('cleaning-area').boundingBox()).height
  const move = (x, y) =>
    page.mouse.move(r.x + r.width / 2 + x * span, r.y + r.height / 2 + y * span)
  const turn = async (dx, dy = 0) => {
    await move(0, 0)
    await page.mouse.down({ button: 'right' })
    await move(dx / span, dy / span)
    await page.mouse.up({ button: 'right' })
  }
  const stroke = async y => {
    await move(-0.22, y)
    await page.mouse.down()
    await move(0.22, y)
    await page.mouse.up()
  }
  const rare = '体外式ペースメーカ'
  let number = 1
  // この抽選では7台目が全面清拭のレア機器。
  for (; number <= 10; number++) {
    const name = await el('device').innerText()
    if (name === rare) break
    await startTarget(page)
    await page.getByRole('button', { name: 'スキップして次へ' }).click()
    await page.getByRole('heading', { name, exact: true }).waitFor({ state: 'hidden' })
    await ready.waitFor()
  }
  assert.ok(number >= 6 && number <= 10)
  assert.equal(await el('device').innerText(), rare)
  assert.match(await el('device').getAttribute('class'), /text-amber/)
  assert.equal(await el('wipe-target').innerText(), '全5面')
  await turn(21, -13)
  for (const face of ['front', 'right', 'back', 'left']) {
    if (face !== 'front') await turn(-175)
    const rate = () => el('face-' + face).getAttribute('data-rate')
    // 背面カバーは高さ58 mmの区画。標準クロスの直径より小さい間隔で重ねる。
    const step = face === 'back' ? 0.05 : 0.08
    for (let y = face === 'back' ? 0.01 : -0.32; y <= 0.37; y += step) {
      await stroke(y)
      if (face === 'back') await stroke(y)
      if ((await rate()) === '1000') break
    }
    assert.equal(await rate(), '1000', face + ' ' + (await rate()))
  }
  await turn(-174, 175)
  await stroke(0.084)
  await ready.waitFor()
  for (let i = 0; i < 20 && (await el('device').innerText()) === rare; i++) {
    await startTarget(page)
    await ready.waitFor()
  }
  await el('perfect').waitFor({ timeout: 5000 })
  await ready.waitFor()
  assert.match(await el('previous').innerText(), /体外式ペースメーカ.*100\.0%/s)
  await page.getByRole('button', { name: '終了' }).click()
  await page.getByRole('dialog').locator('details').last().locator('summary').click()
  assert.ok(await page.getByText('レア機器', { exact: true }).isVisible())
  assert.deepEqual(errors, [])
  console.log(number + '台目のレア機器、5面すべて100%、パーフェクト演出と記録 OK')
} finally {
  await browser.close()
}
