/** npm run build の後に node tests/pwa/offline.mjs で実行。実際の配信先には接続しない。 */
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import web from '../../apps/web/package.json' with { type: 'json' }
import { checkInstallIcons, checkInstallTip } from './install.mjs'
import { checkUpdates } from './updates.mjs'
import { checkRecovery } from './recovery.mjs'
import { serveBuild } from './server.mjs'

const { state, url, close } = await serveBuild(process.argv[2] ?? 'apps/web/dist')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const context = await browser.newContext({ viewport: { width: 1200, height: 850 } })
  // アンケートとログインの準備による外部接続を止める。
  await context.route('https://**', route => route.abort())
  const errors = []
  context.on('weberror', error => errors.push(error.error().message))
  const open = async path => {
    const page = await context.newPage()
    page.setDefaultTimeout(30000)
    await page.goto(url + path, { waitUntil: 'domcontentloaded' })
    return page
  }
  const home = await open('/')
  await home.locator('[data-cache-state="ready"]').waitFor({ timeout: 90000 })
  await home.waitForFunction(() => navigator.serviceWorker.controller)
  await checkInstallTip(home)
  const cached = await home.evaluate(async () => {
    const cache = await caches.open('ce-learning-v1')
    return (await cache.keys()).map(key => new URL(key.url).pathname)
  })
  assert(!cached.some(path => path.startsWith('/_astro/mobile-') && path.endsWith('.glb')))
  assert(cached.every(path => !/^\/(auth|mypage|contact|dev)\//.test(path)))
  const session = await context.newCDPSession(home)
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors')
  assert.deepEqual(installabilityErrors, [])
  const { errors: manifestErrors } = await session.send('Page.getAppManifest')
  assert.deepEqual(manifestErrors, [])
  await session.send('Network.clearBrowserCache')
  state.offline = true
  await context.setOffline(true)
  // 初めて開く症例もオフラインで動くこと。
  await home.reload()
  await home.locator('[data-cache-state="ready"]').waitFor()
  await home.locator('[data-offline-banner]').waitFor()
  await checkInstallIcons(home)
  assert.equal(await home.getByTestId('login-button').isVisible(), false)
  const about = await open('/about/')
  assert(await about.locator('#version').getByText(`v${web.version}`, { exact: true }).isVisible())
  await about.close()
  console.log('/about/ version', web.version, 'OK')
  const scenarios = await home.evaluate(
    async () => (await (await fetch('/scenarios/index.json')).json()).scenarios
  )
  for (const row of scenarios) {
    assert(cached.includes(`/${row.sim}/${row.id}/`))
    assert(cached.includes('/scenarios/' + row.path))
    if (row.model) assert(cached.includes('/scenarios/' + row.model))
  }
  const ids = await home.evaluate(async rows => {
    const cases = []
    for (const row of rows) {
      const response = await fetch('/scenarios/' + row.path)
      cases.push((await response.json()).id)
      if (row.model) await (await fetch('/scenarios/' + row.model)).json()
    }
    return cases
  }, scenarios)
  assert.deepEqual(
    ids,
    scenarios.map(row => row.id)
  )
  console.log('offline', scenarios.length, 'cases,', cached.length, 'resources')
  for (const [path, steps] of [
    ['/pacemaker/pm-001/', ['pm-start', 'pm-finish-html', 'pm-findings-skip']],
    ['/ventilator/vt-001/', ['vent-start', 'vent-to-findings', 'vent-findings-skip']],
    ['/ventilator/vd-001/', ['vent-start', 'vent-to-findings', 'vent-finish']],
    [
      '/cath/ca-025/',
      ['cath-start', 'cath-to-findings', 'cath-findings-normal', 'cath-findings-submit']
    ],
    ['/cath-quick/', ['cath-to-findings', 'cath-findings-skip']],
    ['/cath/explore/', []]
  ]) {
    const page = await open(path)
    for (const step of steps) await page.getByTestId(step).click()
    if (steps.length) await page.locator('[data-sim-phase="result"]').waitFor()
    else await page.getByTestId('cath-explore-viewer').waitFor()
    await page.close()
    console.log(path, 'OK')
  }
  // 通信がなくても、プログラマから判定に進み、回答後に復習に戻れる。
  const quick = await open('/pacemaker/explore/')
  await quick.locator('[data-track="pacemaker_explore_quick_toolbar"]:visible').click()
  await quick.locator('[data-sim-phase="playing"] [data-testid^="pmq-phenomenon-"]').first().click()
  await quick.locator('[data-testid^="pmq-action-"]').first().click()
  await quick
    .locator('[data-sim-phase="result"] [data-track="pacemaker_quick_explore_result"]')
    .click()
  await quick.getByTestId('vpm-root').waitFor()
  await quick.close()
  console.log('/pacemaker/explore/ ↔ /pacemaker-quick/ OK')
  // リクエストのページもホームから開ける。入力はでき、送信は通信が戻るまで止める。
  const request = await open('/')
  await request.locator('main a[href="/request/"]').first().click()
  await request.getByTestId('contact-offline').waitFor()
  assert(await request.locator('img[src="/images/request/owl.webp"]').evaluate(i => i.naturalWidth))
  await request.getByTestId('contact-message').fill('draft')
  await request.getByTestId('contact-agree').check()
  assert(await request.getByTestId('contact-submit').isDisabled())
  state.offline = false
  await context.setOffline(false)
  await request.getByTestId('contact-offline').waitFor({ state: 'detached' })
  assert(await request.getByTestId('contact-submit').isEnabled())
  console.log('/request/ OK')
  await checkRecovery({ home, state, context })
  await checkUpdates({ home, context, open, state, session, cached })
  // 何度か自動更新されても、書きかけの内容は残る。
  assert.equal(await request.getByTestId('contact-message').inputValue(), 'draft')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  close()
}
