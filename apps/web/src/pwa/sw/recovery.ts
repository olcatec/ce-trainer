/** 一覧にない公開ページも配信元で確認する。認証や個人用の画面は介さない。 */
function _publicPage(path: string): boolean {
  return (
    !/^\/(auth|mypage|contact|dev|__|_astro|scenarios|images|icons)(\/|$)/.test(path) &&
    !/\.[^/]+$/.test(path)
  )
}

let _refreshing: Promise<void> | undefined

function _refreshRelease(): Promise<void> {
  if (_sw.registration.installing || !_sw.navigator.onLine) return Promise.resolve()
  return (_refreshing ??= _sw.registration
    .update()
    .then(
      () => {},
      () => {}
    )
    .finally(() => {
      _refreshing = undefined
    }))
}

async function _network(event: FetchEvent): Promise<Response> {
  const request = event.request
  const response = await fetch(request)
  if (response.status !== 404) return response
  if (request.mode !== 'navigate') event.waitUntil(_refreshRelease())
  // 配信の切り替え直後や HTTP キャッシュに残った 404 を一度だけ再確認する。
  return fetch(request, { cache: 'reload' }).catch(() => response)
}

async function _previous(event: FetchEvent): Promise<Response> {
  const cache = await caches.open(_cacheName).catch(() => null)
  const saved = await cache
    ?.match(event.request, { ignoreSearch: true, ignoreVary: true })
    .catch(() => null)
  if (saved?.status === 200) return saved
  return _network(event)
}

async function _valid(response: Response, path: string): Promise<boolean> {
  if (response.status !== 200) return false
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
  return btoa(String.fromCharCode(...new Uint8Array(digest))) === _release.files[path]
}

// 新設された症例ページで旧版の一覧を使うと、新しい症例を選べない。
async function _newPage(event: FetchEvent, path: string): Promise<boolean> {
  if (!event.clientId || !(path === '/scenarios/index.json' || path.endsWith('/cases.json')))
    return false
  const client = await _sw.clients.get(event.clientId)
  if (!client) return false
  const page = new URL(client.url).pathname
  return _publicPage(page) && !Object.hasOwn(_release.files, page)
}

async function _serve(event: FetchEvent, path: string): Promise<Response> {
  if (await _newPage(event, path)) {
    const latest = await fetch(event.request, { cache: 'reload' }).catch(() => null)
    if (latest?.status === 200) return latest
  }
  const key = _key(path)
  const cache = await caches.open(_cacheName).catch(() => null)
  const saved = await cache?.match(key, { ignoreVary: true }).catch(() => null)
  if (saved) {
    if (await _valid(saved, path).catch(() => false)) return saved
    await cache?.delete(key, { ignoreVary: true }).catch(() => {})
  }

  // 破損・欠落したファイルだけを直す。別の版の内容を旧版のキーには保存しない。
  let response: Response
  try {
    // 初回にWorkerの有効化より先に読んだCGはHTTPキャッシュを再利用する。
    // 欠損した必須教材や破損時は従来どおり取り直す。どちらも integrity で照合する。
    response = await _download(path, !!saved || !_onDemand.has(path))
  } catch {
    event.waitUntil(_refreshRelease())
    if (event.request.mode === 'navigate' && path.endsWith('/')) {
      return fetch(event.request, { cache: 'reload' })
    }
    response = await _download(path, true)
  }
  await cache?.put(key, response.clone()).catch(() => {})
  return response
}

function _icon(event: FetchEvent, path: string, icons: Map<string, Promise<Response>>) {
  let response = icons.get(path)
  if (!response) {
    response = _track(_serve(event, path), false)
    icons.set(path, response)
    void response.catch(() => icons.delete(path))
  }
  return response.then(icon => icon.clone())
}

_sw.addEventListener('fetch', event => {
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
    if (_icons && (path === '/favicon.svg' || path.startsWith('/icons/'))) {
      event.respondWith(_icon(event, path, _icons))
      return
    }
    const settle = request.mode === 'navigate' || /\.(js|wasm|json)$/.test(path)
    event.respondWith(_track(_serve(event, path), settle))
  } else if (request.mode !== 'navigate' && _immutable(path)) {
    event.respondWith(_track(_previous(event)))
  } else if (request.mode === 'navigate' && Object.hasOwn(_release.files, path + '/')) {
    url.pathname += '/'
    event.respondWith(Response.redirect(url.href, 308))
  } else if (request.mode === 'navigate' && _publicPage(path)) {
    event.waitUntil(_refreshRelease())
    event.respondWith(_track(_network(event)))
  }
})
