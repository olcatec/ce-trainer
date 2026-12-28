// node tests/cleaning/start.mjs http://localhost:9000/
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { enterNormal } from './fixtures.mjs'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 }
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const lineup = () => page.evaluate(() => localStorage.getItem('cet:cleaning:rush-lineup:v1'))
  const rush = page.getByRole('button', { name: '返却ラッシュ', exact: true })
  const normal = page.getByRole('button', { name: '通常清掃', exact: true })
  await page.goto(new URL('/cleaning/', process.argv[2]).href)
  await rush.waitFor()
  await normal.waitFor()
  const badge = rush.getByText('週間・歴代ランキングあり', { exact: true })
  const ranking = process.env.PUBLIC_CLEANING_BROWSER_ONLY !== '1'
  assert.equal(await badge.count(), ranking ? 1 : 0)
  assert.equal(
    await rush.getAttribute('aria-describedby'),
    ranking ? 'hint-rush rush-ranking' : 'hint-rush'
  )
  assert.doesNotMatch(await normal.innerText(), /ランキング/)
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
    [568, 320],
    [320, 568]
  ]) {
    await page.setViewportSize({ width, height })
    if (ranking) {
      const label = await badge.boundingBox()
      const title = await rush.getByText('返却ラッシュ', { exact: true }).boundingBox()
      assert.ok(label && title && label.y + label.height <= title.y)
    }
    for (const button of [rush, normal]) {
      const box = await button.boundingBox()
      assert.ok(
        box &&
          box.x >= 0 &&
          box.x + box.width <= width &&
          box.y >= 0 &&
          box.y + box.height <= height
      )
    }
    if (process.env.CLEANING_SHOTS)
      await page.screenshot({ path: 'reports/start-menu-' + width + '.png' })
  }
  assert.equal(await page.getByTestId('cleaning-canvas').count(), 0)
  assert.equal(await page.getByRole('timer').count(), 0)
  assert.equal(await lineup(), null)
  await enterNormal(page)
  assert.equal(await page.getByTestId('cleaning-start').count(), 0)
  assert.equal(await page.getByRole('timer').count(), 0)
  assert.equal(await lineup(), null)
  await page.reload()
  await rush.tap()
  await page.getByRole('button', { name: '全体に戻す' }).waitFor()
  assert.equal(parseFloat(await page.getByTestId('rush-time').innerText()), 60)
  assert.ok(await lineup())
  assert.deepEqual(errors, [])
  console.log('モード選択、縦横の表示、通常清掃でラッシュの順番を維持、再訪と60秒待機 OK')
} finally {
  await browser.close()
}
