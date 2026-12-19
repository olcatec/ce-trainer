/** npm run build の後に node tests/pwa/offline.mjs で実行。実際の配信先には接続しない。 */
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { checkInstallIcons, checkInstallTip } from './install.mjs'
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
  await context.setOffline(false)
  state.offline = false
  const lesson = await open('/pacemaker/random/')
  const started = lesson.waitForEvent('worker')
  await lesson.getByTestId('pm-start').click()
  state.retired = [
    new URL((await started).url()).pathname,
    cached.find(path => path.endsWith('.wasm') && path.includes('sim_pacemaker'))
  ]
  assert(state.retired.every(path => path && cached.includes(path)))
  await lesson.locator('[data-sim-phase="playing"]').waitFor()
  const update = () =>
    home.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      await reg.update()
      const worker = reg.installing
      if (worker)
        await new Promise(resolve => {
          worker.onstatechange = () => {
            if (['installed', 'redundant'].includes(worker.state)) resolve()
          }
        })
      return !!reg.waiting
    })
  state.version = 'broken'
  assert.equal(await update(), false)
  assert.equal(await home.locator('[data-update-notice]').isVisible(), false)
  state.requests.length = 0
  state.version = 'new'
  assert.equal(await update(), true)
  const apply = home.locator('[data-update-apply]')
  await apply.waitFor()
  assert.deepEqual(
    state.requests.filter(path => path !== '/sw.js'),
    ['/']
  )
  await apply.click()
  await home.locator('[data-update-busy]').waitFor()
  assert.equal(await lesson.locator('[data-update-notice]').isVisible(), false)
  await lesson.getByTestId('pm-finish-html').click()
  await apply.click()
  await home.locator('[data-update-busy]').waitFor()
  assert.equal(await lesson.locator('[data-update-notice]').isVisible(), false)
  await lesson.getByTestId('pm-findings-skip').click()
  await lesson.locator('[data-update-notice]').waitFor()
  await lesson.locator('[data-update-later]').click()
  await apply.click()
  await home.locator('#new-version').waitFor({ state: 'attached' })
  await home.locator('[data-cache-state="ready"]').waitFor()
  const homeKeys = await home.evaluate(async () => {
    const cache = await caches.open('ce-learning-v1')
    return (await cache.keys()).filter(key => new URL(key.url).pathname === '/').length
  })
  assert.equal(homeKeys, 1)
  console.log('rollback, incremental update, multi-tab deferral and activation OK')

  // 結果を残したタブの「もう一度」は、新版から外れた Worker と WASM を使う。
  await session.send('Network.clearBrowserCache')
  state.offline = true
  await context.setOffline(true)
  for (const step of ['pm-retry', 'pm-finish-html', 'pm-findings-skip']) {
    await lesson.getByTestId(step).click()
  }
  await lesson.locator('[data-sim-phase="result"]').waitFor()
  console.log('offline retry in the previous version OK')
  state.offline = false
  await context.setOffline(false)

  // 次の配布で元の版に戻す。更新ボタンに触れず、最後のタブを閉じたときに切り替わること。
  state.version = 'current'
  assert.equal(await update(), true)
  await home.locator('[data-update-later]').click()
  assert.equal(await home.locator('#new-version').count(), 1)
  await context.setOffline(true)
  state.offline = true
  await home.close()
  assert.equal(
    await lesson.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting),
    true
  )
  await lesson.close()
  const reopened = await open('/')
  await reopened.locator('[data-cache-state="ready"]').waitFor()
  assert.equal(await reopened.locator('#new-version').count(), 0)
  assert.deepEqual(errors, [])
  console.log('automatic activation after the last tab closes OK')
} finally {
  await browser.close()
  close()
}
