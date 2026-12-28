/**
 * build.ts が一覧を先頭に付け、単独で動く /sw.js を出力する。
 * 各 Worker は自分の一覧だけを見る。同じ URL の新版は別のキーに保存して旧版に触れない。
 */
declare const _release: {
  id: string
  version: string
  files: Record<string, string>
  onDemand?: string[]
}
const _sw = self as unknown as ServiceWorkerGlobalScope
const _cacheName = 'ce-learning-v1'
const _paths = Object.keys(_release.files)
const _onDemand = new Set(_release.onDemand)
// Workerには画面情報がないため登録URLで判別する。追加機種は両版とも初回利用まで保留。
if (_sw.location.search === '?phone') {
  const required = new Map<string, string>()
  for (const path of _paths) {
    if (path.endsWith('.glb') && !_onDemand.has(path)) required.set(path.split('.')[0]!, path)
  }
  for (const mobile of _release.onDemand ?? []) {
    const match = /^\/_astro\/mobile-([\w-]+)\.[\w-]+\.glb$/.exec(mobile)
    if (!match) continue
    const standard = required.get('/_astro/' + match[1])
    if (!standard) continue
    _onDemand.add(standard)
    _onDemand.delete(mobile)
  }
}
let _pending = 0
let _lastRead = 0

// 読み込み中に skipWaiting を呼ぶと、結果画面の遅延 import と切り替えが競合する。
// 応答を返した後に続く import も含めて、旧 Worker が落ち着いたことを確認する。
async function _track<T>(task: Promise<T>, settle = true): Promise<T> {
  _pending++
  try {
    return await task
  } finally {
    _pending--
    if (settle) _lastRead = performance.now()
  }
}

// skipWaiting は旧 Worker の処理が途切れるまで進まない。切り替え中に繰り返し
// 要求されるアイコンは、整合性を検査した応答を共有し、低速な再読込の連鎖を防ぐ。
let _icons: Map<string, Promise<Response>> | undefined

function _shareIconsDuringUpdate(): void {
  if (_icons) return
  _icons = new Map()
  // 他のタブの都合で切り替えを中止した場合も、操作ロックと同じ時間で破棄する。
  setTimeout(() => {
    _icons = undefined
  }, 8000)
}

async function _whenIdle(port: MessagePort): Promise<void> {
  _shareIconsDuringUpdate()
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

async function _download(path: string, reload = false): Promise<Response> {
  const response = await fetch(path, {
    credentials: 'omit',
    cache: reload ? 'reload' : path.startsWith('/_astro/') ? 'default' : 'no-cache',
    redirect: 'error',
    integrity: `sha256-${_release.files[path]}`
  })
  if (response.status !== 200) throw new Error(`${path}: ${response.status}`)
  return response
}

async function _missing(cache: Cache): Promise<string[]> {
  const saved = new Set((await cache.keys()).map(request => request.url))
  return _paths.filter(path => !_onDemand.has(path) && !saved.has(_key(path)))
}

/** 初回は全教材と基本の描画素材、次回からは新規・変更・消失したものだけを取得する。 */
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
  // 結果や3D、書きかけのリクエストを表示したまま切り替えた場合は、1タブでも旧版の遅延読み込みが必要。
  const shared = (await _tabs()).some(client =>
    /^\/(cath|cath-quick|pacemaker|pacemaker-quick|ventilator|cleaning|request)\//.test(
      new URL(client.url).pathname
    )
  )
  const old = (await cache.keys()).filter(request => {
    const path = new URL(request.url).pathname
    if (shared && _immutable(path) && !Object.hasOwn(_release.files, path)) return false
    return !keep.has(request.url)
  })
  await Promise.all(old.map(request => cache.delete(request)))
  await _sw.clients.claim()
}

_sw.addEventListener('activate', event => event.waitUntil(_activate()))

_sw.addEventListener('message', event => {
  const port = event.ports[0]
  if (!port) return
  if (event.data === 'ce:version') port.postMessage(_release.version)
  if (event.data === 'ce:release') port.postMessage({ id: _release.id, version: _release.version })
  if (event.data === 'ce:has-page' && event.source && 'url' in event.source) {
    port.postMessage(Object.hasOwn(_release.files, new URL(event.source.url).pathname))
  }
  if (event.data === 'ce:idle') event.waitUntil(_whenIdle(port))
  if (event.data === 'ce:check') {
    event.waitUntil(
      _track(_prepare(), false).then(
        () => port.postMessage('ready'),
        () => {
          port.postMessage('incomplete')
          return _refreshRelease()
        }
      )
    )
  }
})
