import { enterNormal } from './fixtures.mjs'
// node tests/cleaning/results.mjs http://localhost:9000/
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const btn = name => page.getByRole('button', { name, exact: true })
  const el = id => page.getByTestId(id)
  const shot = async name => {
    if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/v9-' + name + '.png' })
  }
  const saved = () => page.evaluate(() => localStorage.getItem('cet:cleaning:guest:v1'))
  const dialog = page.getByRole('dialog')
  await page.goto(new URL('/cleaning/', process.argv[2]).href)
  await enterNormal(page)
  await btn('全体に戻す').waitFor()
  await el('collection').click()
  await page.getByRole('searchbox').waitFor()
  assert.ok((await dialog.boundingBox()).x > 683)
  assert.ok(await dialog.evaluate(d => d.scrollWidth === d.clientWidth))
  assert.equal(await el('unknown-device').count(), 100)
  assert.doesNotMatch(await dialog.innerText(), /このブラウザに図鑑と成績を/)
  await el('card-patient-monitor').click()
  await page.getByText('100%で登録', { exact: true }).waitFor()
  assert.ok(await el('unknown-device').isVisible())
  assert.equal(await el('collection-model').count(), 0)
  await shot('side')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await btn('拭き残しを拡大').click()
  await page.mouse.click(683, 384)
  await btn('終了').click()
  await btn('この台も記録する').waitFor()
  assert.equal(await saved(), null)
  await btn('この台も記録する').click()
  await el('result-hero').waitFor()
  await page.waitForTimeout(1100)
  await shot('summary')
  const state = await saved()
  assert.equal(JSON.parse(state)['plays_patient-monitor'], 1)
  await btn('清拭を続ける').click()
  await btn('全体に戻す').waitFor()
  await btn('終了').click()
  assert.equal(await saved(), state)
  assert.equal(await dialog.locator('details').count(), 1)
  assert.deepEqual(errors, [])
  console.log('右カラム、途中の台の明示確定、再開と再表示、重複防止 OK')
} finally {
  await browser.close()
}
