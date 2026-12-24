/**
 * 調整の画面(/cath/lab/)から、標準の 9 方向 × 2 時刻の画像と、同じコマの造影剤の層(血管の型)を書き出す。
 *
 *   node tools/cath-realism/capture.mjs <出力の場所> [サイトの場所。既定 http://localhost:9000]
 *
 * レンダラーの数値は既定のまま(調整の画面の既定)。GPU の Chromium(Playwright)を使う
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const [out, base = 'http://localhost:9000'] = process.argv.slice(2)
if (!out) {
  console.error('使い方: node tools/cath-realism/capture.mjs <出力の場所> [サイトの場所]')
  process.exit(1)
}
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
})
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
await page.goto(`${base}/cath/lab/`)
await page.waitForFunction(
  () => document.querySelector('[data-testid="cath-lab-status"]')?.textContent?.startsWith('GPU'),
  null,
  { timeout: 30000 }
)
await page.getByRole('button', { name: '止める' }).click()
const setRange = (locator, value) =>
  locator.evaluate((el, v) => {
    el.value = String(v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
const slider = text => page.locator('label', { hasText: text }).locator('input[type=range]')
const display = page.locator('select:has(option[value="soft"])')
const VIEWS = [
  ['lca-rao30-cau25', 'jl', -30, -25],
  ['lca-rao30-cra30', 'jl', -30, 30],
  ['lca-ap-cra35', 'jl', 0, 35],
  ['lca-lao50-cra30', 'jl', 50, 30],
  ['lca-lao45-cau30', 'jl', 45, -30],
  ['lca-ap-cau30', 'jl', 0, -30],
  ['rca-lao50', 'jr', 50, 0],
  ['rca-rao30', 'jr', -30, 0],
  ['rca-ap-cra30', 'jr', 0, 30]
]
for (const [name, kind, lao, cranial] of VIEWS) {
  await page.getByTestId('cath-lab-kind').selectOption(kind)
  await setRange(slider('LAO(+)'), lao)
  await setRange(slider('頭側(+)'), cranial)
  for (const seconds of [2.4, 3.0]) {
    await setRange(page.getByLabel('時刻'), Math.round(seconds * 15))
    for (const mode of ['normal', 'iodine']) {
      await display.selectOption(mode)
      await page.waitForTimeout(350)
      await page
        .getByTestId('cath-lab-canvas')
        .screenshot({ path: `${out}/${name}-${seconds}-${mode}.png` })
    }
  }
}
await browser.close()
console.log(`${VIEWS.length * 2} 組を ${out} に書き出しました`)
