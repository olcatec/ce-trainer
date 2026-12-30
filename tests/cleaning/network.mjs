// node tests/cleaning/network.mjs [ビルド先]。同じ圧縮条件で初回と再訪を比較する。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'
import { chromium } from 'playwright'
import { serveBuild } from '../pwa/server.mjs'
import { seedDraw } from './fixtures.mjs'

const directory = process.argv[2] ?? 'apps/web/dist'
const models = paths => paths.filter(path => path.endsWith('.glb'))
const sizes = new Map()
function bytes(path) {
  if (!sizes.has(path)) {
    const data = readFileSync(directory + path + (path.endsWith('/') ? 'index.html' : ''))
    sizes.set(
      path,
      /\.(png|webp|jpg)$/.test(path)
        ? data.length
        : brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }).length
    )
  }
  return sizes.get(path)
}
function report(name, paths) {
  console.log(
    name,
    paths.length,
    'requests',
    paths.reduce((sum, p) => sum + bytes(p), 0),
    'bytes (Brotli 5)',
    models(paths)
  )
}

// 図鑑から機器を選んだ場合の目安。初回保存済みの基本6機種は除く。
const manifest = JSON.parse(
  readFileSync(directory + '/sw.js', 'utf8')
    .split('\n')[0]
    .split(' = ')[1]
)
const ids = Object.keys(JSON.parse(readFileSync(directory + '/cleaning/cases.json')))
const assetName = path => path.split('/').at(-1).split('.')[0]
const variants = new Map(models(manifest.onDemand).map(path => [assetName(path), path]))
const extra = ids
  .slice(6)
  .map(id => variants.get('mobile-' + id) ?? variants.get(id))
  .map(bytes)
  .sort((a, b) => a - b)
assert.equal(extra.length, 94)
console.log(
  'Additional GLB bytes (min/mean/max)',
  extra[0],
  Math.round(extra.reduce((sum, n) => sum + n, 0) / extra.length),
  extra.at(-1)
)

const { state, url, close } = await serveBuild(directory, { immutableAssets: true })
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce'
  })
  for (const cold of [true, false]) {
    const start = state.requests.length
    const page = await context.newPage()
    await seedDraw(page, 2186)
    await page.goto(url + '/cleaning/', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: '返却ラッシュ', exact: true }).click()
    await page.getByRole('button', { name: '全体に戻す' }).waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.waitForLoadState('networkidle')
    const paths = state.requests.slice(start)
    report(cold ? 'cold' : 'warm', paths)
    if (!process.env.MEASURE_ONLY) {
      assert(!models(paths).some(p => /\/(fe)?male\./.test(p)))
      const loaded = models(paths).map(assetName)
      for (const [i, id] of ids.entries()) {
        assert(!loaded.includes(id), id)
        if (cold && i < 6) assert(loaded.includes('mobile-' + id), id)
      }
      if (!cold) assert.deepEqual(models(paths), [])
    }
    if (!cold) {
      const count = state.requests.length
      // 既に表示中の1台と展開済みの次の1台に加え、3台目のGLBのみを取得する。
      const ahead = process.env.MEASURE_ONLY
        ? null
        : page.waitForResponse(response => response.url().endsWith('.glb'))
      await page.touchscreen.tap(195, 422)
      await page.getByTestId('tip').waitFor()
      if (ahead) await (await ahead).finished()
      await page.waitForLoadState('networkidle')
      const after = state.requests.slice(count)
      report('first wipe', after)
      if (ahead) {
        const paths = models(after)
        assert.equal(paths.length, 1)
        assert(assetName(paths[0]).startsWith('mobile-'))
        const cached = await page.evaluate(async path => {
          const cache = await caches.open('ce-learning-v1')
          return !!(await cache.match(path, { ignoreSearch: true, ignoreVary: true }))
        }, paths[0])
        assert(cached)
      }
    }
    await page.close()
  }
} finally {
  await browser.close()
  close()
}
