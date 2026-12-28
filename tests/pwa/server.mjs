/** 静的なビルドをローカルで配信し、更新失敗・差分更新・通信断を再現する。 */
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve, sep, extname } from 'node:path'
import { once } from 'node:events'

export async function serveBuild(directory, { immutableAssets = false } = {}) {
  const types = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html; charset=utf-8',
    '.wasm': 'application/wasm',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.glb': 'model/gltf-binary'
  }
  const root = resolve(directory)
  const original = readFileSync(resolve(root, 'sw.js'), 'utf8')
  const home = readFileSync(resolve(root, 'index.html'), 'utf8')
  const updated = home.replace('</body>', '<div id="new-version"></div></body>')
  const hash = body => createHash('sha256').update(body).digest('base64')
  const state = { version: 'current', offline: false, requests: [], retired: [], added: false }
  const page = '/cath/ca-999/'
  const index = '/scenarios/index.json'
  const catalog = readFileSync(resolve(root, '.' + index), 'utf8') + '\n'
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname
    const file = resolve(root, '.' + path + (path.endsWith('/') ? 'index.html' : ''))
    state.requests.push(path)
    if (
      !state.offline &&
      path === '/temporary/' &&
      state.requests.filter(p => p === path).length === 2
    ) {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('published')
      return
    }
    if (!state.offline && state.added && (path === page || path === index)) {
      response.writeHead(200, {
        'Content-Type': path === page ? 'text/html' : 'application/json',
        'Cache-Control': 'no-store'
      })
      response.end(path === page ? updated : catalog)
      return
    }
    if (state.offline || !file.startsWith(root + sep) || !existsSync(file)) {
      response.writeHead(state.offline ? 503 : 404).end()
      return
    }
    response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
    response.setHeader(
      'Cache-Control',
      immutableAssets && path.startsWith('/_astro/')
        ? 'public, max-age=31536000, immutable'
        : 'no-store'
    )
    if (path === '/sw.js' && state.version !== 'current') {
      const line = original.split('\n', 1)[0]
      const release = JSON.parse(line.slice('const _release = '.length))
      // バージョン番号が同じまま、Worker の内容だけが変わる配布も再現する。
      release.id = hash(original + state.version)
      if (state.added) {
        release.files[page] = hash(updated)
        release.files[index] = hash(catalog)
      }
      for (const name of state.retired) delete release.files[name]
      const next = original.replace(line, 'const _release = ' + JSON.stringify(release))
      // この版の有効化後は、次の更新中もアイコン取得が重なる低速な端末を再現する。
      const frozen =
        state.version === 'frozen'
          ? `
        const match = Cache.prototype.match
        Cache.prototype.match = async function (key, options) {
          if (typeof key === 'string' && new URL(key).pathname === '/favicon.svg')
            await new Promise(resolve => setTimeout(resolve, 350))
          return match.call(this, key, options)
        }
        // ヘッドレスでは全タブが可視になるため、応答を止めた回答タブだけ非表示扱いにする。
        const visible = Object.getOwnPropertyDescriptor(WindowClient.prototype, 'visibilityState').get
        Object.defineProperty(WindowClient.prototype, 'visibilityState', { get() {
          return this.url.endsWith('/pacemaker/random/') ? 'hidden' : visible.call(this)
        } })
        const send = WindowClient.prototype.postMessage
        WindowClient.prototype.postMessage = function (...args) {
          if (this.visibilityState !== 'hidden') send.apply(this, args)
        }
      `
          : ''
      response.end(next.replace(hash(home), hash(updated)) + frozen + '\n// ' + state.version)
    } else if (path === '/' && !['current', 'broken'].includes(state.version)) {
      response.end(updated)
    } else response.end(readFileSync(file))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}
