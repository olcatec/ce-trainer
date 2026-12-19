import assert from 'node:assert/strict'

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
  const apply = home.locator('[data-update-apply]')
  const notice = '[data-update-notice]'
  const publish = async name => {
    state.version = name
    await update()
    await apply.waitFor()
  }
  await _observe(home)
  await publish('playing')
  assert.deepEqual(
    state.requests.filter(path => path !== '/sw.js'),
    ['/']
  )
  const expectDeferred = async responses => {
    await home.evaluate(() => {
      window.attempts = []
    })
    await apply.click()
    await home.waitForFunction(n => window.attempts.length >= n, responses.length)
    assert.deepEqual(await home.evaluate(() => window.attempts), responses)
    assert.equal(await home.locator(notice).isVisible(), false)
    assert.equal(await home.locator('[data-update-busy], [data-update-failed]').count(), 0)
    assert.equal(
      await home.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting),
      true
    )
    assert.equal(await home.locator('#new-version').count(), 0)
  }
  await expectDeferred(['busy'])
  await lesson.getByTestId('pm-finish-html').click()
  await publish('findings')
  await expectDeferred(['busy'])
  await lesson.getByTestId('pm-findings-skip').click()
  await lesson.getByTestId('pm-retry').waitFor()
  const result = lesson.locator('[data-sim-phase="result"]')
  await result.evaluate(el => el.firstElementChild.setAttribute('aria-busy', 'true'))
  await publish('saving')
  await expectDeferred(['busy'])
  await result.evaluate(el => el.firstElementChild.removeAttribute('aria-busy'))
  assert.equal(await lesson.locator(notice).isVisible(), false)
  console.log('exercise, findings and saving defer silently OK')

  await publish('later')
  await lesson.locator('[data-update-later]').click()
  await home.locator(notice).waitFor({ state: 'hidden' })
  await home.reload()
  await home.locator('[data-cache-state="ready"]').waitFor()
  assert.equal(await home.locator(notice).isVisible(), false)
  await _observe(home)
  console.log('dismissal across tabs and reload OK')

  // 開始前画面にいるタブが一時的に応答しない状況を作る。
  const intro = await context.newPage()
  await intro.addInitScript(() => {
    window.misses = 3
    navigator.serviceWorker.addEventListener(
      'message',
      e => {
        if (e.data === 'ce:probe' && window.misses > 0) {
          e.stopImmediatePropagation()
          window.misses--
          // 1 回目は無応答、残りは不正な応答を返す。
          if (window.misses !== 2) e.ports[0].postMessage(null)
        }
      },
      { capture: true }
    )
  })
  await intro.goto(new URL('/ventilator/vt-001/', home.url()).href)
  await intro.getByTestId('vent-start').waitFor()
  await publish('unreachable')
  await expectDeferred(['retry', 'retry', 'retry'])
  assert.equal(await home.evaluate(() => document.body.inert), false)
  await intro.evaluate(() => {
    window.misses = 1
  })
  await publish('new')
  await home.evaluate(() => setInterval(() => fetch('/favicon.svg').then(r => r.arrayBuffer()), 65))
  await apply.click()
  await home.locator('#new-version').waitFor({ state: 'attached' })
  await home.locator('[data-cache-state="ready"]').waitFor()
  assert.equal(await intro.evaluate(() => window.misses), 0)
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
  for (const step of ['pm-retry', 'pm-finish-html', 'pm-findings-skip']) {
    await lesson.getByTestId(step).click()
  }
  await lesson.locator('[data-sim-phase="result"]').waitFor()
  console.log('offline retry in the previous version OK')

  // オフラインの間に次の版を配布し、通信復帰時の自動確認だけで準備する。
  state.version = 'current'
  state.offline = false
  await context.setOffline(false)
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
  console.log('automatic activation after the last tab closes OK')
}
