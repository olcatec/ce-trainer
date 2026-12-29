import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { enterNormal, startTarget } from './fixtures.mjs'
import { UNITS } from '../../apps/web/src/sim/cleaning/units.ts'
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
  const el = id => page.getByTestId(id)
  await page.goto(new URL('cleaning/', process.argv[2]).href)
  await enterNormal(page)
  for (const [device, labels] of Object.entries(UNITS)) {
    for (const [unit, name] of labels.entries()) {
      await el('collection').click()
      await page.getByRole('searchbox').fill(device)
      await el('card-' + device).click()
      assert.equal(await el('model-unit').getAttribute('aria-label'), '？？？')
      await el('model-unit').selectOption({ label: '？？？（' + (unit + 1) + '）' })
      await el('clean-selected').click()
      await el('device').filter({ hasText: name }).waitFor({ timeout: 10000 })
      await page.getByRole('button', { name: '全体に戻す' }).waitFor()
      if (process.env.CLEANING_SHOTS)
        await page.screenshot({ path: 'reports/split-' + device + unit + '.png' })
      console.log(name)
    }
  }
  await startTarget(page)
  assert.notEqual(await el('coverage').innerText(), '0.0%')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
