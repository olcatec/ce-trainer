/**
 * build.ts が一覧を先頭に付け、単独で動く /sw.js を出力する。
 * 各 Worker は自分の一覧だけを見る。同じ URL の新版は別のキーに保存して旧版に触れない。
 */
declare const _release: { version: string; files: Record<string, string> }
const _sw = self as unknown as ServiceWorkerGlobalScope
const _cacheName = 'ce-learning-v1'
const _paths = Object.keys(_release.files)
let _pending = 0
let _lastRead = 0

// 読み込み中に skipWaiting を呼ぶと、結果画面の遅延 import と切り替えが競合する。
// 応答を返した後に続く import も含めて、旧 Worker が落ち着いたことを確認する。
async function _track<T>(task: Promise<T>): Promise<T> {
  _pending++
  try {
    return await task
  } finally {
    _pending--
    _lastRead = performance.now()
  }
}

async function _whenIdle(port: MessagePort): Promise<void> {
  const deadline = performance.now() + 2000
  do {
    await new Promise(resolve => setTimeout(resolve, 150))
    if (!_pending && performance.now() - _lastRead >= 150) {
      port.postMessage(true)
      return
    }
  } while (performance.now() < deadline)
  port.postMessage(false)
}

function _key(path: string): string {
  return `${_sw.location.origin}${path}?ce-rev=${encodeURIComponent(_release.files[path]!)}`
}

async function _download(path: string): Promise<Response> {
  const response = await fetch(path, {
    credentials: 'omit',
    cache: path.startsWith('/_astro/') ? 'default' : 'no-cache',
    redirect: 'error',
    integrity: `sha256-${_release.files[path]}`
  })
  if (response.status !== 200) throw new Error(`${path}: ${response.status}`)
  return response
}

async function _missing(cache: Cache): Promise<string[]> {
  const saved = new Set((await cache.keys()).map(request => request.url))
  return _paths.filter(path => !saved.has(_key(path)))
}

/** 初回は全教材と描画素材、次回からは新規・変更・消失したものだけを取得する。 */
async function _prepare(): Promise<void> {
  const cache = await caches.open(_cacheName)
  const paths = await _missing(cache)
  async function saveFiles() {
    for (let path = paths.shift(); path; path = paths.shift()) {
      await cache.put(_key(path), await _download(path))
    }
  }
  await Promise.all(Array.from({ length: 6 }, saveFiles))
  if ((await _missing(cache)).length) throw new Error('Incomplete offline cache')
}

_sw.addEventListener('install', event => {
  // 新版が揃わなければ install は失敗し、今の Worker がそのまま動く。
  event.waitUntil(_prepare())
})

// 別タブの結果画面は、再挑戦時に旧版の Worker と WASM を読み直す。
// 内容ごとに URL が変わる素材だけを残し、HTML や症例一覧は常に新版を使う。
function _immutable(path: string): boolean {
  return path.startsWith('/_astro/') || (path.startsWith('/scenarios/') && path.includes('@'))
}

async function _activate(): Promise<void> {
  const cache = await caches.open(_cacheName)
  const keep = new Set(_paths.map(_key))
  const shared = (await _tabs()).length > 1
  const old = (await cache.keys()).filter(request => {
    const path = new URL(request.url).pathname
    if (shared && _immutable(path) && !Object.hasOwn(_release.files, path)) return false
    return !keep.has(request.url)
  })
  await Promise.all(old.map(request => cache.delete(request)))
  await _sw.clients.claim()
}

_sw.addEventListener('activate', event => event.waitUntil(_activate()))

async function _serve(path: string): Promise<Response> {
  const key = _key(path)
  const cache = await caches.open(_cacheName).catch(() => null)
  const saved = await cache?.match(key, { ignoreVary: true })
  if (saved) return saved
  // 消去された場合も、この画面と同じ版のファイルだけを復旧する。
  const response = await _download(path)
  await cache?.put(key, response.clone()).catch(() => {})
  return response
}

async function _previous(request: Request): Promise<Response> {
  const cache = await caches.open(_cacheName).catch(() => null)
  const saved = await cache?.match(request, { ignoreSearch: true, ignoreVary: true })
  return saved ?? fetch(request)
}

_sw.addEventListener('fetch', event => {
  _lastRead = performance.now()
  const request = event.request
  if (
    request.method !== 'GET' ||
    request.headers.has('Range') ||
    request.headers.has('Authorization')
  )
    return
  const url = new URL(request.url)
  if (url.origin !== _sw.location.origin) return
  const path = url.pathname
  if (Object.hasOwn(_release.files, path)) {
    event.respondWith(_track(_serve(path)))
  } else if (request.mode !== 'navigate' && _immutable(path)) {
    event.respondWith(_track(_previous(request)))
  } else if (request.mode === 'navigate' && Object.hasOwn(_release.files, path + '/')) {
    url.pathname += '/'
    event.respondWith(Response.redirect(url.href, 308))
  }
})

/** 応答できないタブや読み込み中の Worker があれば、強制的には切り替えない。 */
function _canUpdate(client: WindowClient | ServiceWorker, request: string): Promise<boolean> {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const finish = (ready: boolean) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(ready)
    }
    const timer = setTimeout(() => finish(false), 2500)
    channel.port1.onmessage = event => finish(event.data === true)
    client.postMessage(request, [channel.port2])
  })
}

async function _tabs(): Promise<WindowClient[]> {
  const clients = await _sw.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return clients.filter(client => client.frameType !== 'nested')
}

async function _apply(port: MessagePort): Promise<void> {
  // 準備完了後に端末側で消されたファイルがあっても欠けたまま切り替えない。
  try {
    await _prepare()
  } catch {
    port.postMessage('incomplete')
    return
  }
  const windows = await _tabs()
  const ready = await Promise.all(
    windows.map(client => _canUpdate(client, 'ce:prepare-update').catch(() => false))
  )
  const active = _sw.registration.active
  const safe =
    ready.every(Boolean) && active && (await _canUpdate(active, 'ce:idle').catch(() => false))
  // 確認中に別のタブが開いた場合も保留する。
  const ids = new Set(windows.map(client => client.id))
  if (!safe || (await _tabs()).some(client => !ids.has(client.id))) {
    for (const client of windows) client.postMessage('ce:cancel-update')
    port.postMessage('busy')
    return
  }
  await _sw.skipWaiting()
  port.postMessage('updating')
}

_sw.addEventListener('message', event => {
  const port = event.ports[0]
  if (!port) return
  if (event.data === 'ce:version') port.postMessage(_release.version)
  if (event.data === 'ce:idle') event.waitUntil(_whenIdle(port))
  if (event.data === 'ce:apply') event.waitUntil(_apply(port))
  if (event.data === 'ce:check') {
    event.waitUntil(
      _track(_prepare()).then(
        () => port.postMessage('ready'),
        () => port.postMessage('incomplete')
      )
    )
  }
})
