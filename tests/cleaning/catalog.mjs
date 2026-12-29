import { enterNormal } from './fixtures.mjs'
// node tests/cleaning/catalog.mjs http://127.0.0.1:9033/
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
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const el = id => page.getByTestId(id)
  const button = name => page.getByRole('button', { name, exact: true })
  const ready = button('全体に戻す')
  const shot = async name => {
    if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/m100-' + name + '.png' })
  }
  await page.goto(new URL('/cleaning/', process.argv[2]).href)
  await enterNormal(page)
  await ready.waitFor()
  const pick = async (id, name) => {
    await el('collection').click()
    assert.match(await el('collected').innerText(), /\/ 100/)
    await page.getByRole('searchbox').fill(name)
    const card = el('card-' + id)
    await card.getByTestId('unknown-device').waitFor()
    assert.equal(await card.locator('img').count(), 0)
    assert.equal(await card.locator('strong').innerText(), '？？？')
    await card.click()
    await page.getByText('100%で登録', { exact: true }).waitFor()
    assert.ok(await el('unknown-device').isVisible())
    assert.equal(await el('collection-model').count(), 0)
    assert.equal(await page.getByRole('dialog').locator('h3').innerText(), '？？？')
    assert.ok(await page.getByRole('dialog').evaluate(d => d.scrollWidth === d.clientWidth))
    await shot(id + '-search')
    await el('clean-selected').click()
  }
  await pick('ventilator', '人工呼吸器')
  await page.getByRole('heading', { name: '人工呼吸器', exact: true }).waitFor()
  await ready.waitFor()
  await shot('ventilator')
  const rect = await el('cleaning-canvas').boundingBox()
  const point = async () => {
    await button('拭き残しを拡大').click()
    await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2)
  }
  await point()
  const rate = await el('coverage').innerText()
  assert.notEqual(rate, '0.0%')
  await pick('aed', 'AED')
  assert.equal(await el('device').innerText(), '人工呼吸器')
  assert.equal(await el('coverage').innerText(), rate)
  await button('スキップして次へ').click()
  await ready.waitFor()
  assert.match(await el('device').innerText(), /AED/)
  await shot('aed')
  for (let i = 0; i < 120 && (await el('device').innerText()).includes('AED'); i++) {
    const r = await el('cleaning-canvas').boundingBox()
    await button('拭き残しを拡大').click()
    await page.mouse.move(r.x + 1, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width - 1, r.y + r.height / 2)
    await page.mouse.up()
  }
  await ready.waitFor()
  assert.match(await el('previous').innerText(), /100.0%/)
  await el('collection').click()
  assert.match(await el('collected').innerText(), /1 \/ 100/)
  assert.equal(await el('unknown-device').count(), 99)
  assert.equal(await el('card-aed').locator('img').count(), 1)
  assert.match(await el('card-aed').innerText(), /AED/)
  assert.equal(await el('card-ventilator').locator('strong').innerText(), '？？？')
  assert.equal(await el('card-ventilator').getByTestId('unknown-device').count(), 1)
  await el('card-thermometer').scrollIntoViewIfNeeded()
  await el('card-thermometer').click()
  await el('shelf-back').click()
  assert.ok(
    await el('card-thermometer').evaluate(node => {
      const r = node.getBoundingClientRect()
      return r.top > 0 && r.bottom < window.innerHeight
    })
  )
  await button('登録済み').click()
  await el('card-aed').waitFor()
  assert.ok((await el('card-aed').boundingBox()).y > (await button('登録済み').boundingBox()).y)
  assert.equal(await page.locator('[data-testid^=card-]').count(), 1)
  await page.reload()
  await enterNormal(page)
  await ready.waitFor()
  await el('collection').click()
  assert.match(await el('collected').innerText(), /1 \/ 100/)
  await el('card-aed').click()
  await el('collection-model').and(page.locator('[data-state="ready"]')).waitFor()
  assert.equal(await el('unknown-device').count(), 0)
  assert.match(await page.getByRole('dialog').locator('h3').innerText(), /AED/)
  assert.equal(await el('best-rate').innerText(), '100.0%')
  assert.deepEqual(errors, [])
  console.log('100機種、検索、人工呼吸器、予約、AEDの全面清拭、登録済み絞り込み、再訪 OK')
} finally {
  await browser.close()
}
