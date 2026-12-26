// node tests/cleaning/agents.mjs http://127.0.0.1:9032/
import { enterNormal, seedDraw, selectDevice } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 820 },
    deviceScaleFactor: 0.45,
    reducedMotion: 'reduce'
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
  const text = id => el(id).innerText()
  const button = name => page.getByRole('button', { name })
  const ready = button('全体に戻す')
  await ready.waitFor()
  const rect = await el('cleaning-canvas').boundingBox()
  assert.ok(rect)
  const span = (await page.getByTestId('cleaning-area').boundingBox()).height
  const move = (x, y) =>
    page.mouse.move(rect.x + rect.width / 2 + x * span, rect.y + rect.height / 2 + y * span)
  const swipe = async (x1, x2, y) => {
    await move(x1, y)
    await page.mouse.down()
    await move(x2, y)
    await page.mouse.up()
  }
  const next = async name => {
    await button('スキップして次へ').click()
    await ready.waitFor()
    assert.equal(await text('device'), name)
    assert.equal(await el('tip').count(), 0)
  }
  const setAgent = async label => {
    await el('tool').click()
    await el('agent-choice').selectOption({ label })
  }
  const resume = () => button('清拭を続ける').click()
  assert.equal(await text('stain'), '指紋')
  assert.equal(await text('applied-agent'), '清掃剤A')
  await setAgent('清掃剤B')
  assert.match(await text('fallback'), /清掃剤A/)
  await resume()
  assert.equal(await text('applied-agent'), '清掃剤A')
  await swipe(-0.1, 0.1, 0)
  await selectDevice(page, 'infusion-pump')
  await next('輸液ポンプ')
  assert.equal(await text('stain'), '乾いた汚れ')
  await el('tool').click()
  assert.equal(await el('agent-choice').inputValue(), '1')
  await el('agent-choice').selectOption({ label: 'おまかせ' })
  await resume()
  assert.equal(await text('applied-agent'), '清掃剤C')
  await swipe(-0.1, 0.2, -0.22)
  assert.match(await el('tip').getAttribute('data-tip'), /^dry-/)
  await next('輸液ポンプ')
  assert.equal(await text('stain'), '薬液跡')
  assert.equal(await text('applied-agent'), '清掃剤B')
  await swipe(-0.1, 0.2, -0.22)
  await selectDevice(page, 'defibrillator')
  await next('除細動器')
  await move(0, 0)
  await page.mouse.down({ button: 'right' })
  await move(21 / span, -13 / span)
  await page.mouse.up({ button: 'right' })
  await swipe(0.27, 0.38, 0.29)
  assert.equal(await text('stain'), '模擬血液')
  assert.equal(await text('applied-agent'), '清掃剤C')
  assert.equal(await text('repeat'), '濃い跡は2回')
  const partial = await text('coverage')
  const tip = await text('tip')
  assert.match(tip, /血液/)
  await setAgent('清掃剤A')
  assert.match(await text('agent-material'), /操作部.*模擬血液/)
  await resume()
  assert.equal(await text('repeat'), '濃い跡は3回')
  await swipe(0.27, 0.38, 0.29)
  assert.notEqual(await text('coverage'), partial)
  const finished = await text('coverage')
  await swipe(0.27, 0.38, 0.29)
  assert.equal(await text('coverage'), finished)
  assert.equal(await text('tip'), tip)
  await selectDevice(page, 'patient-monitor')
  await next('生体情報モニタ')
  await button('終了').click()
  const details = page.getByRole('dialog').locator('details')
  assert.equal(await details.count(), 4)
  await details.last().locator('summary').click()
  const record = await details.last().innerText()
  assert.match(record, /模擬血液 · 清掃剤C/)
  assert.match(record, /模擬血液 · 清掃剤A/)
  assert.deepEqual(errors, [])
  console.log('5台の汚れ、薬剤のおまかせ・指定の維持・自動切替、重ね拭き、汚れ別Tipsと使用履歴 OK')
} finally {
  await browser.close()
}
