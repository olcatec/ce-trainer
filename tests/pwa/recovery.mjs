import assert from 'node:assert/strict'

export async function checkRecovery({ home, state, context }) {
  const page = await context.newPage()
  const goto = path => page.goto(new URL(path, home.url()).href)
  for (const [path, count, code] of [
    ['/missing/', 2, 404],
    ['/temporary/', 2, 200],
    ['/auth/missing/', 1, 404]
  ]) {
    const response = await goto(path)
    assert.equal(response.status(), code)
    assert.equal(state.requests.filter(p => p === path).length, count)
  }
  await page.close()

  const repaired = await home.evaluate(async () => {
    const cache = await caches.open('ce-learning-v1')
    const target = '/cath/cases.json'
    const key = (await cache.keys()).find(req => new URL(req.url).pathname === target)
    const original = await (await cache.match(key)).text()
    const results = []
    for (const body of [null, new Response('bad data'), new Response('', { status: 404 })]) {
      if (body) await cache.put(key, body)
      else await cache.delete(key)
      results.push(
        (await (await fetch(target)).text()) === original &&
          (await (await cache.match(key)).text()) === original
      )
    }
    return results
  })
  assert.deepEqual(repaired, [true, true, true])
  console.log('404 retry limit, private routes, missing and corrupt entries OK')
}

export async function checkNewPage({ home, open, state }) {
  const path = '/cath/ca-999/'
  const old = await home.evaluate(async () => (await fetch('/scenarios/index.json')).text())
  state.added = true
  state.version = 'added'
  state.requests.length = 0
  const page = await open(path)
  await page.locator('#new-version').waitFor({ state: 'attached' })
  await home.waitForFunction(async () => !!(await navigator.serviceWorker.ready).waiting)
  assert(state.requests.includes('/sw.js'))
  const catalog = tab => tab.evaluate(async () => (await fetch('/scenarios/index.json')).text())
  assert.equal(await catalog(page), old + '\n')
  assert.equal(await catalog(home), old)
  await page.close()

  // 旧版の HTML がなく、サーバーは新版に切り替わっている。
  await home.evaluate(async () => {
    const cache = await caches.open('ce-learning-v1')
    await cache.delete('/', { ignoreSearch: true })
    // 新版のホームも一緒に消したため、インストール済みの Worker が切り替え前に再取得する。
  })
  const fresh = await open('/')
  await fresh.locator('#new-version').waitFor({ state: 'attached' })
  await fresh.close()
  assert.equal(await home.locator('#new-version').count(), 0)
  console.log('new page, new catalog and missing old HTML while another tab is busy OK')
}
