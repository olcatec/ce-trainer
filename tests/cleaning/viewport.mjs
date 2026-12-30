// node tests/cleaning/viewport.mjs http://localhost:9000/
import assert from 'node:assert/strict'
import { leaveRush } from './fixtures.mjs'
import { chromium } from 'playwright'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', e => {
    errors.push(e.message)
    console.error(e.message)
  })
  const el = id => page.getByTestId(id)
  const button = name => page.getByRole('button', { name, exact: true })
  const canvas = el('cleaning-canvas')
  const sizes = [
    [1280, 800],
    [390, 844],
    [375, 667],
    [844, 390],
    [568, 320],
    [320, 568],
    [768, 1024]
  ]
  async function checkControls(width) {
    const home = await button('全体に戻す').boundingBox()
    const zoom = await button('拭き残しを拡大').boundingBox()
    assert.ok(home.x + home.width < zoom.x && home.y === zoom.y)
    assert.ok(width - zoom.x - zoom.width <= 16 && zoom.y < 100)
    for (const box of [home, zoom]) {
      assert.ok(box.width >= 44 && box.height >= 44)
      assert.ok(
        await page.evaluate(
          r =>
            !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button'),
          box
        )
      )
    }
    return home
  }
  async function checkTip(width, height) {
    const tip = await el('tip').boundingBox()
    const header = await el('cleaning-play').locator('header').boundingBox()
    const area = await el('cleaning-area').boundingBox()
    assert.ok(tip && tip.y >= header.y + header.height && tip.y + tip.height <= area.y + 1)
    assert.ok(tip.x >= 0 && tip.x + tip.width <= width && tip.y < height / 3)
    for (const name of ['全体に戻す', '拭き残しを拡大']) {
      const control = await button(name).boundingBox()
      assert.ok(tip.y >= control.y + control.height || tip.x + tip.width <= control.x)
    }
  }
  const notice = page.getByText('清掃剤は架空です。拭き取り率は消毒効果を示しません。', {
    exact: true
  })
  await page.goto(new URL('/cleaning/', process.argv[2]).href)
  await page.getByRole('button', { name: '返却ラッシュ', exact: true }).click()
  await button('全体に戻す').waitFor()
  assert.equal(await notice.count(), 0)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(300)
    const home = await checkControls(width)
    const timer = await page.getByRole('timer').boundingBox()
    const score = await el('rush-score').boundingBox()
    assert.ok(timer.x <= 20 && Math.abs(timer.y - home.y) < 4)
    assert.ok(Math.max(timer.x + timer.width, score.x + score.width) < home.x)
    if (process.env.CLEANING_SHOTS)
      await page.screenshot({ path: 'reports/timer-' + width + '.png' })
  }
  await leaveRush(page)
  assert.equal(await notice.count(), 0)
  await el('tool').click()
  assert.ok(await notice.isVisible())
  assert.ok((await notice.boundingBox()).y > (await el('agent-choice').boundingBox()).y)
  await button('清拭を続ける').click()
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(300)
    assert.deepEqual(await canvas.boundingBox(), { x: 0, y: 0, width, height })
    const home = await checkControls(width)
    const target = await el('wipe-target').boundingBox()
    if (target) assert.ok(target.x + target.width <= home.x)
    const box = await el('cleaning-area').boundingBox()
    console.log(width, height, box)
    if (process.env.CLEANING_SHOTS)
      await page.screenshot({ path: 'reports/frame-' + width + '.png' })
    for (const locator of [
      el('collection'),
      el('events'),
      el('tool'),
      el('to-rush'),
      ...(width === 1280 ? [] : [button('スキップして次へ')]),
      button('全体に戻す'),
      button('拭き残しを拡大'),
      button('終了')
    ]) {
      const rect = await locator.boundingBox()
      assert.ok(
        rect.x >= 0 &&
          rect.y >= 0 &&
          rect.x + rect.width <= width + 1 &&
          rect.y + rect.height <= height + 1,
        JSON.stringify(rect)
      )
    }
    assert.ok(box.height > 120)
    if (width !== 1280) await checkTip(width, height)
    if (width === 1280) {
      await page.mouse.move(width / 2 - 60, height / 2)
      await page.mouse.down()
      await page.mouse.move(width / 2 + 60, height / 2, { steps: 4 })
      await page.mouse.up()
      await el('tip').waitFor()
      await checkTip(width, height)
      assert.notEqual(await el('coverage').innerText(), '0.0%')
    }
  }
  const before = await el('coverage').innerText()
  await page.setViewportSize({ width: 1024, height: 768 })
  await button('全画面を終える').click()
  await button('全画面で表示').waitFor()
  assert.ok((await canvas.boundingBox()).height < 768)
  await button('全画面で表示').click()
  await button('全画面を終える').waitFor()
  await el('collection').click()
  await button('清拭を続ける').click()
  assert.equal(await el('coverage').innerText(), before)
  assert.deepEqual(errors, [])
  console.log(
    '左上の残り時間・右上の操作・薬剤の注意書き・全画面・画面回転・清拭・図鑑・表示切替 OK'
  )
} finally {
  await browser.close()
}
