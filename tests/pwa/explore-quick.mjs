/** バーチャル画面とクイック判定を往復し、実際のリンクとクリック計測を確かめる。 */
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { serveBuild } from './server.mjs'

const { url, close } = await serveBuild('apps/web/dist')
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
try {
  for (const sim of ['cath', 'pacemaker']) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block'
    })
    await page.route('https://**', route => route.abort())
    await page.addInitScript(() => localStorage.setItem('cet:analytics-debug', '1'))
    const explore = '/' + sim + '/explore/'
    const quick = '/' + sim + '-quick/'
    const link = placement => page.locator('a[data-track="' + sim + '_' + placement + '"]:visible')
    async function follow(placement, path) {
      const anchor = link(placement)
      await anchor.waitFor()
      assert.equal(await anchor.getAttribute('href'), path)
      const click = page.waitForEvent(
        'console',
        msg =>
          msg.text().includes('[analytics] cta_click') &&
          msg.text().includes(sim + '_' + placement) &&
          msg.text().includes(path)
      )
      await Promise.all([click, page.waitForURL(url + path), anchor.tap()])
    }

    await page.goto(url + explore)
    if (sim === 'cath')
      await page.locator('[data-testid="cath-explore-viewer"][data-fullscreen="true"]').waitFor()
    await follow('explore_quick_toolbar', quick)
    async function answer() {
      if (sim === 'cath') {
        await page.getByTestId('cath-to-findings').tap()
        await page.getByTestId('cath-findings-skip').tap()
      } else {
        await page.locator('[data-testid^="pmq-phenomenon-"]').first().tap()
        await page.locator('[data-testid^="pmq-action-"]').first().tap()
      }
    }
    await answer()
    const range = page.getByTestId('quick-range')
    const backgrounds = new Set()
    for (const level of ['3', '2', '1']) {
      await range.selectOption(level)
      backgrounds.add(await range.evaluate(el => getComputedStyle(el).backgroundColor))
    }
    assert.equal(backgrounds.size, 3)
    assert.equal(
      await page.evaluate(key => localStorage.getItem(key), 'cet:random-range:' + sim),
      '1'
    )
    if (sim === 'cath') {
      await page.getByTestId('cath-retry').tap()
      await answer()
      assert.equal(await range.inputValue(), '1')
    }
    await page.getByTestId(sim === 'cath' ? 'cath-next' : 'pmq-next').tap()
    const stage = page.getByTestId(sim === 'cath' ? 'cath-quick-stage' : 'pmq-stage')
    await stage.waitFor()
    assert.equal(await stage.getByTestId('difficulty-badge').getAttribute('data-difficulty'), '1')
    await answer()
    await follow('quick_explore_result', explore)
    await link('explore_quick_toolbar').waitFor()
    if (sim === 'cath') await page.getByTestId('cath-explore-fullscreen').tap()
    await follow('explore_quick_description', quick)
    await follow('quick_explore_heading', explore)
    await page.close()
    console.log(sim, 'OK')
  }
} finally {
  await browser.close()
  close()
}
