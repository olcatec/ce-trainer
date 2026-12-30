// MANAMED の GLB をローカルで展開し、清拭可能な外装の奥行きを5方向から採取する。
import { stripTypeScriptTypes } from 'node:module'
import { UNITS, modelKey } from '../apps/web/src/sim/cleaning/units.ts'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export async function bakeSurfaces(source, ids, prefix = '') {
  const browser = await chromium.launch()
  const root = dirname(dirname(fileURLToPath(import.meta.resolve('three'))))
  const table = {}
  try {
    const page = await browser.newPage()
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'https://models.local') return route.abort()
      if (url.pathname === '/housing.js')
        return route.fulfill({
          contentType: 'text/javascript',
          body: stripTypeScriptTypes(
            await readFile(
              new URL('../apps/web/src/sim/cleaning/housing.ts', import.meta.url),
              'utf8'
            )
          )
        })
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<script type="importmap">{"imports":{"three":"/build/three.module.js"}}</script>'
        })
      if (!/^\/[\w./-]+$/.test(url.pathname)) return route.abort()
      const path = url.pathname.endsWith('.glb')
        ? join(source, prefix + url.pathname.slice(1))
        : join(root, url.pathname)
      return route.fulfill({
        body: await readFile(path),
        contentType: path.endsWith('js')
          ? 'text/javascript'
          : path.endsWith('wasm')
            ? 'application/wasm'
            : 'application/octet-stream'
      })
    })
    await page.goto('https://models.local/')
    await page.evaluate(async () => {
      const { GLTFLoader } = await import('/examples/jsm/loaders/GLTFLoader.js')
      const { DRACOLoader } = await import('/examples/jsm/loaders/DRACOLoader.js')
      window.loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setWorkerLimit(2))
    })
    for (const id of ids) {
      for (let unit = 0; unit < (UNITS[id]?.length ?? 1); unit++) {
        const key = modelKey(id, unit)
        const view = await page.evaluate(_project, { id, unit })
        console.log(key, view.size.join('x'), view.faces.map(f => f.count).join('/'))
        table[key] = view
      }
    }
    return table
  } finally {
    await browser.close()
  }
}

async function _project({ id, unit }) {
  const { isolateHousing } = await import('/housing.js')
  const T = await import('three')
  const { scene } = await window.loader.loadAsync('/' + id + '.glb')
  scene.scale.setScalar(1000)
  scene.updateMatrixWorld(true)
  const bounds = new T.Box3()
  const meshes = []
  scene.traverse(node => {
    if (
      !node.isMesh ||
      node.name.startsWith('anim') ||
      node.parent?.name.startsWith('anim') ||
      node.material.name === 'ao_floor_disc'
    )
      return
    isolateHousing(node, id, unit)
    if (!node.visible) return
    const pos = node.geometry.getAttribute('position').clone().applyMatrix4(node.matrixWorld)
    const point = new T.Vector3()
    for (const i of node.geometry.index.array)
      bounds.expandByPoint(point.fromBufferAttribute(pos, i))
    meshes.push([pos.array, node.geometry.index.array])
  })
  const center = bounds
    .getCenter(new T.Vector3())
    .toArray()
    .map(x => Math.round(x * 100) / 100)
  const size = bounds
    .getSize(new T.Vector3())
    .toArray()
    .map(x => Math.ceil(x * 100) / 100)
  const span = Math.max(...size)
  const step = span / 250
  const faces = []
  for (const [a, b, c, sign, up] of [
    [0, 1, 2, 1, 1],
    [2, 1, 0, -1, 1],
    [0, 1, 2, -1, 1],
    [2, 1, 0, 1, 1],
    [0, 2, 1, 1, -1]
  ]) {
    const front = b === 2 ? 1 : a === 0 ? sign : -sign
    const w = Math.max(10, Math.round((size[a] * 76) / span)),
      h = Math.max(10, Math.round((size[b] * 76) / span))
    const depth = new Float32Array(w * h).fill(-Infinity)
    const main = new Uint8Array(w * h)
    for (const [pos, idx] of meshes) {
      const uv = new Float32Array(pos.length)
      for (let i = 0; i < pos.length; i += 3) {
        uv[i] = ((sign * (pos[i + a] - center[a])) / size[a] + 0.5) * w - 0.5
        uv[i + 1] = ((up * (pos[i + b] - center[b])) / size[b] + 0.5) * h - 0.5
        uv[i + 2] = (front * (pos[i + c] - center[c])) / step
      }
      for (let i = 0; i < idx.length; i += 3) {
        const u = idx[i] * 3,
          v = idx[i + 1] * 3,
          t = idx[i + 2] * 3
        const x = uv[u],
          y = uv[u + 1],
          z = uv[u + 2]
        const dx = uv[v] - x,
          dy = uv[v + 1] - y,
          dz = uv[v + 2] - z
        const ex = uv[t] - x,
          ey = uv[t + 1] - y,
          ez = uv[t + 2] - z
        const det = dx * ey - dy * ex
        if (Math.abs(det) < 1e-8) continue
        const left = Math.max(0, Math.ceil(Math.min(x, uv[v], uv[t]))),
          right = Math.min(w - 1, Math.floor(Math.max(x, uv[v], uv[t])))
        const bottom = Math.max(0, Math.ceil(Math.min(y, uv[v + 1], uv[t + 1]))),
          top = Math.min(h - 1, Math.floor(Math.max(y, uv[v + 1], uv[t + 1])))
        const dominant =
          Math.abs(det) >=
          Math.max(
            (Math.abs(dy * ez - dz * ey) * w) / size[a],
            (Math.abs(dx * ez - dz * ex) * h) / size[b]
          ) *
            step
        for (let j = bottom; j <= top; j++)
          for (let k = left; k <= right; k++) {
            const s = ((k - x) * ey - (j - y) * ex) / det,
              q = ((j - y) * dx - (k - x) * dy) / det
            if (s < 0 || q < 0 || s + q > 1) continue
            const d = z + s * dz + q * ez,
              n = j * w + k
            if (d > depth[n]) {
              depth[n] = d
              main[n] = Number(dominant)
            }
          }
      }
    }
    // 細いホースなど孤立した小片を避け、まとまって見える領域を採用する。
    function mask(min, limit) {
      const bytes = new Uint8Array(w * h)
      for (let i = 0; i < bytes.length; i++) {
        if (!Number.isFinite(depth[i]) || (!main[i] && min > 1)) continue
        const near = [i - w, i + w, i % w ? i - 1 : -1, (i + 1) % w ? i + 1 : -1].filter(
          n => Math.abs(depth[n] - depth[i]) <= 10
        )
        if (near.length >= min) bytes[i] = Math.round(depth[i]) + 128
      }
      const seen = new Set()
      for (let n = 0; n < bytes.length; n++)
        if (bytes[n] && !seen.has(n)) {
          const part = [n]
          seen.add(n)
          for (const i of part)
            for (const j of [i - w, i + w, i % w ? i - 1 : -1, (i + 1) % w ? i + 1 : -1]) {
              if (bytes[j] && !seen.has(j)) {
                part.push(j)
                seen.add(j)
              }
            }
          if (part.length < limit) for (const i of part) bytes[i] = 0
        }
      return bytes
    }
    let data = mask(3, 16)
    if (data.filter(Boolean).length < 50) data = mask(2, 6)
    if (data.filter(Boolean).length < 20) data = mask(1, 2)
    const count = data.filter(Boolean).length
    if (!count) throw Error(id + ' projection ' + faces.length)
    const packed = []
    for (let i = 0; i < data.length;) {
      let j = i + 1
      while (j < data.length && data[j] === data[i] && j - i < 255) j++
      packed.push(j - i, data[i])
      i = j
    }
    faces.push({ w, h, count, runs: btoa(String.fromCharCode(...packed)) })
  }
  for (const node of scene.children)
    node.traverse(m => {
      if (!m.isMesh) return
      m.geometry.dispose()
      for (const value of Object.values(m.material)) if (value?.isTexture) value.image?.close?.()
      m.material.dispose()
    })
  return { center, size, faces }
}
