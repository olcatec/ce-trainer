import assert from 'node:assert/strict'
import { checkNewPage } from './recovery.mjs'

/** 制限中と一時的な応答の失敗を分け、更新要求の回数と結果を確認する。 */
async function _observe(home) {
  await home.evaluate(() => {
    window.attempts = []
    const send = ServiceWorker.prototype.postMessage
    ServiceWorker.prototype.postMessage = function (message, ports) {
      if (message !== 'ce:try-update') return send.call(this, message, ports)
      const channel = new MessageChannel()
      channel.port1.onmessage = event => {
        window.attempts.push(event.data)
        ports[0].postMessage(event.data)
        channel.port1.close()
      }
      send.call(this, message, [channel.port2])
    }
  })
}

export async function checkUpdates({ home, context, open, state, session, cached }) {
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
  const notice = '[data-update-notice]'
  await _observe(home)
  const expectBusy = async name => {
    await home.evaluate(() => {
      window.attempts = []
    })
    state.version = name
    assert(await update())
    await home.waitForFunction(() => window.attempts.includes('busy'))
    assert.equal(await home.locator(notice).isVisible(), false)
    assert.equal(await home.locator('#new-version').count(), 0)
  }
  await expectBusy('playing')
  assert.deepEqual(
    state.requests.filter(path => path !== '/sw.js'),
    ['/']
  )
  await lesson.getByTestId('pm-finish-html').click()
  await lesson.locator('[data-sim-phase="findings"]').waitFor()
  await expectBusy('findings')
  await checkNewPage({ home, open, state })

  // 以降は時計だけを進めて、30分の放置と直後の操作を再現する。
  await lesson.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 31 * 60 * 1000
    document.dispatchEvent(new Event('keydown'))
  })
  await expectBusy('active-again')
  const list = await open('/cath/cases/?test=1#cases')
  const url = list.url()
  const navigation = list.waitForEvent('framenavigated', {
    predicate: frame => frame === list.mainFrame()
  })
  await lesson.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 31 * 60 * 1000
  })
  await home.evaluate(() => window.dispatchEvent(new Event('online')))
  await home.locator('#new-version').waitFor({ state: 'attached' })
  await navigation
  assert.equal(list.url(), url)
  await list.close()
  await lesson.locator('[data-sim-phase="findings"]').waitFor()
  console.log('idle answer preserved and list reloaded at the same URL OK')
  await lesson.locator('[data-sim-phase]').evaluate(el => el.setAttribute('aria-busy', 'true'))
  await lesson.getByTestId('pm-findings-skip').click()
  await lesson.getByTestId('pm-retry').waitFor()
  await lesson.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 31 * 60 * 1000
  })
  state.version = 'saving'
  await _observe(home)
  assert(await update())
  await home.waitForFunction(() => window.attempts.includes('busy'))
  const reload = home.waitForEvent('domcontentloaded')
  await lesson.locator('[data-sim-phase]').evaluate(el => el.removeAttribute('aria-busy'))
  await reload
  await home.locator('[data-cache-state="ready"]').waitFor()
  await lesson.getByTestId('pm-retry').waitFor()
  console.log('saving defers activation until completion OK')

  await lesson.getByTestId('pm-retry').click()
  await lesson.getByTestId('pm-finish-html').click()
  await lesson.locator('[data-sim-phase="findings"]').waitFor()
  state.version = 'frozen'
  const activated = home.waitForEvent('domcontentloaded')
  await update()
  await activated
  await lesson.getByTestId('pm-findings-skip').click()
  await lesson.getByTestId('pm-retry').waitFor()
  console.log('frozen background answer resumed after update OK')

  const intro = await context.newPage()
  await intro.addInitScript(() => {
    window.misses = Infinity
    navigator.serviceWorker.addEventListener(
      'message',
      e => {
        if (e.data === 'ce:probe' && window.misses > 0) {
          e.stopImmediatePropagation()
          window.misses--
          e.ports[0].postMessage(null)
        }
      },
      { capture: true }
    )
  })
  await intro.goto(new URL('/ventilator/vt-001/', home.url()).href)
  await intro.getByTestId('vent-start').waitFor()
  state.version = 'unreachable'
  await update()
  await home.locator('[data-update-later]').click()
  await lesson.locator(notice).waitFor({ state: 'hidden' })
  await home.reload()
  await home.locator('[data-cache-state="ready"]').waitFor()
  assert.equal(await home.locator(notice).isVisible(), false)
  await intro.evaluate(() => {
    window.misses = 1
  })
  // 1件目の取得が始まってから更新する。旧版で 350ms かかるアイコンの応答を待ち続けない。
  await home.evaluate(() => {
    const readIcon = () => fetch('/favicon.svg').then(r => r.arrayBuffer())
    void readIcon()
    setInterval(readIcon, 65)
  })
  state.version = 'new'
  const fresh = home.waitForEvent('domcontentloaded')
  await update()
  await fresh
  await home.locator('[data-cache-state="ready"]').waitFor()
  await intro.close()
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
  const newPage = await open('/cath/ca-999/')
  await newPage.locator('#new-version').waitFor({ state: 'attached' })
  await newPage.close()
  for (const step of ['pm-retry', 'pm-finish-html', 'pm-findings-skip']) {
    await lesson.getByTestId(step).click()
  }
  await lesson.locator('[data-sim-phase="result"]').waitFor()
  console.log('offline retry in the previous version OK')

  // オフラインの間に次の版を配布し、通信復帰時の自動確認だけで準備する。
  state.version = 'current'
  state.added = false
  state.offline = false
  await context.setOffline(false)
  await home.locator('#new-version').waitFor({ state: 'detached' })
  await home.locator('[data-cache-state="ready"]').waitFor()
  await lesson.getByTestId('pm-retry').waitFor()
  console.log('automatic activation on reconnect OK')
}
