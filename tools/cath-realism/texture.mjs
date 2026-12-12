// 透視の画像の「質感」の数値: 実際の造影(ARCADE。血管の多角形つき)と、自前の描画(造影剤の層から血管の型)を同じ式で測る
//   node texture.mjs arcade <annotations.json> <images dir> [count]
//   node texture.mjs render <dir with N-normal.png and N-iodine.png>
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
const require = createRequire('C:/projects/ce-trainer/package.json')
const sharp = require('sharp')

const W = 512
async function gray(file) {
  const { data, info } = await sharp(file)
    .grayscale()
    .resize(W, W, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.channels !== 1) throw new Error('channels')
  return Float32Array.from(data)
}
async function blur(img, sigma) {
  const buf = Buffer.from(Uint8Array.from(img, v => Math.max(0, Math.min(255, Math.round(v)))))
  const { data } = await sharp(buf, { raw: { width: W, height: W, channels: 1 } })
    .blur(sigma)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return Float32Array.from(data)
}
// 高い精度のぼかし(残差のため): 分けた 1 次元のガウス
function gauss(img, sigma) {
  const r = Math.ceil(sigma * 3)
  const k = []
  let s = 0
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma))
    k.push(v)
    s += v
  }
  const kk = k.map(v => v / s)
  const tmp = new Float32Array(W * W)
  const out = new Float32Array(W * W)
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      let a = 0
      for (let i = -r; i <= r; i++)
        a += img[y * W + Math.min(W - 1, Math.max(0, x + i))] * kk[i + r]
      tmp[y * W + x] = a
    }
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      let a = 0
      for (let i = -r; i <= r; i++)
        a += tmp[Math.min(W - 1, Math.max(0, y + i)) * W + x] * kk[i + r]
      out[y * W + x] = a
    }
  return out
}
function fillPolygon(mask, poly) {
  const pts = []
  for (let i = 0; i < poly.length; i += 2) pts.push([poly[i], poly[i + 1]])
  let minY = Infinity,
    maxY = -Infinity
  for (const [, y] of pts) {
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(W - 1, Math.ceil(maxY)); y++) {
    const xs = []
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]
      const [x2, y2] = pts[(i + 1) % pts.length]
      if ((y1 <= y + 0.5 && y2 > y + 0.5) || (y2 <= y + 0.5 && y1 > y + 0.5))
        xs.push(x1 + ((y + 0.5 - y1) * (x2 - x1)) / (y2 - y1))
    }
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(W - 1, Math.floor(xs[i + 1])); x++)
        mask[y * W + x] = 1
  }
}
function dilate(mask, n) {
  // 正方形の窓(2n+1)の最大値を、横と縦に分けて
  const tmp = new Uint8Array(W * W)
  const out = new Uint8Array(W * W)
  for (let y = 0; y < W; y++) {
    let run = 0
    for (let x = -n; x < W + n; x++) {
      // 窓 [x-n, x+n] に 1 があるか(累積で数える)
      if (x + n < W && x + n >= 0 && mask[y * W + x + n]) run++
      if (x - n - 1 >= 0 && x - n - 1 < W && mask[y * W + x - n - 1]) run--
      if (x >= 0 && x < W) tmp[y * W + x] = run > 0 ? 1 : 0
    }
  }
  for (let x = 0; x < W; x++) {
    let run = 0
    for (let y = -n; y < W + n; y++) {
      if (y + n < W && y + n >= 0 && tmp[(y + n) * W + x]) run++
      if (y - n - 1 >= 0 && y - n - 1 < W && tmp[(y - n - 1) * W + x]) run--
      if (y >= 0 && y < W) out[y * W + x] = run > 0 ? 1 : 0
    }
  }
  return out
}
function erode(mask, n) {
  const inv = mask.map(v => 1 - v)
  return dilate(inv, n).map(v => 1 - v)
}
const pct = (arr, p) => {
  const s = Float32Array.from(arr).sort()
  return s[Math.floor((s.length - 1) * p)]
}
const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length)

async function measure(img, vessel) {
  const inside = (x, y) => x >= 16 && y >= 16 && x < W - 16 && y < W - 16
  const all = []
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (inside(x, y)) all.push(img[y * W + x])
  const core = erode(vessel, 1)
  const near = dilate(vessel, 7)
  // 血管と、まわりの背景
  const v = [],
    r = []
  const d2 = dilate(vessel, 2)
  for (let i = 0; i < W * W; i++) {
    const x = i % W,
      y = (i / W) | 0
    if (!inside(x, y)) continue
    if (core[i]) v.push(img[i])
    if (near[i] && !d2[i]) r.push(img[i])
  }
  const contrast = r.length && v.length ? (mean(r) - mean(v)) / mean(r) : NaN
  // ノイズ: 残差 = 画像 − ぼかし(σ 2)。血管から離れた背景で、局所の明るさごとの標準偏差
  const smooth = gauss(img, 2)
  const local = gauss(img, 6)
  const far = dilate(vessel, 10)
  const bins = new Map()
  let lag1 = 0,
    lag2 = 0,
    var0 = 0,
    n = 0
  for (let y = 20; y < W - 20; y++)
    for (let x = 20; x < W - 22; x++) {
      const i = y * W + x
      if (far[i] || far[i + 1] || far[i + 2]) continue
      const e = img[i] - smooth[i]
      const b = Math.min(7, Math.floor(local[i] / 32))
      const list = bins.get(b) ?? []
      list.push(e)
      bins.set(b, list)
      const e1 = img[i + 1] - smooth[i + 1]
      const e2 = img[i + 2] - smooth[i + 2]
      lag1 += e * e1
      lag2 += e * e2
      var0 += e * e
      n++
    }
  const noiseByLevel = {}
  for (const [b, list] of [...bins].sort((a, c) => a[0] - c[0])) {
    if (list.length < 400) continue
    const m = mean(list)
    noiseByLevel[b * 32 + 16] = Math.sqrt(mean(list.map(x => (x - m) ** 2)))
  }
  // 背景のゆっくりした模様の強さ(血管から離れた所の σ 6 の明るさのばらつき ÷ 平均)
  const bg = []
  for (let y = 20; y < W - 20; y += 2)
    for (let x = 20; x < W - 20; x += 2) if (!far[y * W + x]) bg.push(local[y * W + x])
  const clutter = Math.sqrt(mean(bg.map(x => (x - mean(bg)) ** 2))) / mean(bg)
  // ふちの暗さ: 外側 24 画素の帯 ÷ 真ん中の半分
  const band = [],
    center = []
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (x < 24 || y < 24 || x >= W - 24 || y >= W - 24) band.push(img[i])
      else if (x > W / 4 && x < (3 * W) / 4 && y > W / 4 && y < (3 * W) / 4) center.push(img[i])
    }
  // 血管のふちの鋭さ: ふちの画素の勾配 ÷ (背景 − 血管)
  let grad = 0,
    gn = 0
  const edge = dilate(vessel, 1).map((x, i) => (x && !core[i] ? 1 : 0))
  for (let y = 20; y < W - 20; y++)
    for (let x = 20; x < W - 20; x++) {
      const i = y * W + x
      if (!edge[i]) continue
      const gx = img[i + 1] - img[i - 1]
      const gy = img[i + W] - img[i - W]
      grad += Math.hypot(gx, gy) / 2
      gn++
    }
  const step = mean(r) - mean(v)
  return {
    p5: pct(all, 0.05),
    p50: pct(all, 0.5),
    p95: pct(all, 0.95),
    vessel: mean(v),
    background: mean(r),
    contrast,
    noiseByLevel,
    grainLag1: lag1 / var0,
    grainLag2: lag2 / var0,
    clutter,
    border: mean(band) / mean(center),
    edgeSharpness: step > 1 ? grad / gn / step : NaN,
    vesselFraction: v.length / (W * W)
  }
}

function summarize(results) {
  const keys = [
    'p5',
    'p50',
    'p95',
    'vessel',
    'background',
    'contrast',
    'grainLag1',
    'grainLag2',
    'clutter',
    'border',
    'edgeSharpness',
    'vesselFraction'
  ]
  const out = {}
  for (const k of keys) {
    const vals = results.map(r => r[k]).filter(Number.isFinite)
    out[k] = { median: pct(vals, 0.5), p25: pct(vals, 0.25), p75: pct(vals, 0.75) }
  }
  const levels = {}
  for (const r of results)
    for (const [lvl, s] of Object.entries(r.noiseByLevel)) (levels[lvl] ??= []).push(s)
  out.noiseByLevel = Object.fromEntries(
    Object.entries(levels).map(([l, s]) => [l, { median: pct(s, 0.5), n: s.length }])
  )
  return out
}

const [mode, a, b, countArg] = process.argv.slice(2)
const results = []
if (mode === 'arcade') {
  const ann = JSON.parse(readFileSync(a, 'utf8'))
  const byImage = new Map()
  for (const an of ann.annotations) {
    if (an.category_id === 26) continue
    const list = byImage.get(an.image_id) ?? []
    list.push(an)
    byImage.set(an.image_id, list)
  }
  const images = ann.images.slice(0, Number(countArg ?? 60))
  for (const im of images) {
    const mask = new Uint8Array(W * W)
    for (const an of byImage.get(im.id) ?? [])
      for (const poly of an.segmentation) fillPolygon(mask, poly)
    results.push(await measure(await gray(`${b}/${im.file_name}`), mask))
  }
} else {
  const files = readdirSync(a).filter(f => f.endsWith('-normal.png'))
  for (const f of files) {
    const img = await gray(`${a}/${f}`)
    const iod = await gray(`${a}/${f.replace('-normal', '-iodine')}`)
    const mask = iod.map(v => (v > 40 ? 1 : 0))
    results.push(await measure(img, Uint8Array.from(mask)))
  }
}
console.log(JSON.stringify({ mode, n: results.length, summary: summarize(results) }, null, 1))
