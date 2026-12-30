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
  const normal = page.getByRole('button', { name: 'じっくりモード', exact: true })
  await page.goto(new URL('/cleaning/', process.argv[2]).href)
  await rush.waitFor()
  await normal.waitFor()
  const badge = rush.getByText('週間・歴代ランキングあり', { exact: true })
  const view = page.getByRole('button', { name: '週間・歴代ランキングを見る', exact: true })
  const ranking = process.env.PUBLIC_CLEANING_BROWSER_ONLY !== '1'
  assert.equal(await badge.count(), ranking ? 1 : 0)
  assert.equal(await view.count(), ranking ? 1 : 0)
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
    for (const button of ranking ? [rush, normal, view] : [rush, normal]) {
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
  if (ranking) {
    const dialog = page.getByRole('dialog', { name: '返却ラッシュランキング' })
    await view.tap()
    const login = dialog.getByRole('button', { name: 'MANAMED ID でログイン' })
    await login.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await view.tap()
    await page.route('**/auth/authorize?*', route => route.fulfill({ status: 204 }))
    const request = page.waitForRequest('**/auth/authorize?*')
    await login.click()
    await request
    assert.equal(
      await page.evaluate(() => JSON.parse(sessionStorage.getItem('cet:login')).returnTo),
      '/cleaning/#ranking'
    )
    await dialog.getByRole('button', { name: '閉じる' }).click()
    await dialog.waitFor({ state: 'hidden' })
    // ログインからの復帰先を直接開いても、ゲームを始めず順位表だけを開く。
    await page.goto(new URL('/cleaning/?return=1#ranking', process.argv[2]).href)
    await login.waitFor()
    assert.equal(new URL(page.url()).hash, '')
    assert.equal(new URL(page.url()).search, '?return=1')
    await page.context().setOffline(true)
    await dialog.getByText('オフラインです。接続するとランキングを確認できます。').waitFor()
    await page.context().setOffline(false)
    await login.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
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
  console.log('モード選択、縦横の表示、じっくりモードでラッシュの順番を維持、再訪と60秒待機 OK')
} finally {
  await browser.close()
}
