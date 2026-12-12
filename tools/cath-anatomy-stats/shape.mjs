// 血管の区域の形の数値(実際の造影と自前の投影で、同じ式で測る)。長さの単位は「血管の太さ」なので、画像の縮尺によらない。
//   polygonCenterline: 区域の多角形(COCO の segmentation)→ 塗りつぶし → 細線化(Zhang–Suen)→ いちばん長い道
//   measure: 中心線(と平均の太さ)→ 長さ ÷ 太さ・蛇行の指標(弧 ÷ 弦)・45° を超える曲がりの数・向き

/** 多角形(平らな [x, y, x, y, …] の並び)をまとめて塗る。返すのは切り出した枠と 0/1 の画素 */
export function rasterize(polygons) {
  const xs = polygons.flatMap(p => p.filter((_, i) => i % 2 === 0))
  const ys = polygons.flatMap(p => p.filter((_, i) => i % 2 === 1))
  const x0 = Math.floor(Math.min(...xs)) - 2
  const y0 = Math.floor(Math.min(...ys)) - 2
  const w = Math.ceil(Math.max(...xs)) - x0 + 3
  const h = Math.ceil(Math.max(...ys)) - y0 + 3
  const mask = new Uint8Array(w * h)
  for (const poly of polygons) {
    const n = poly.length / 2
    for (let y = 0; y < h; y++) {
      const cy = y + y0 + 0.5
      const cross = []
      for (let i = 0; i < n; i++) {
        const [ax, ay] = [poly[2 * i], poly[2 * i + 1]]
        const [bx, by] = [poly[(2 * i + 2) % poly.length], poly[(2 * i + 3) % poly.length]]
        if (ay <= cy !== by <= cy) cross.push(ax + ((cy - ay) * (bx - ax)) / (by - ay))
      }
      cross.sort((a, b) => a - b)
      for (let k = 0; k + 1 < cross.length; k += 2) {
        const from = Math.max(0, Math.ceil(cross[k] - x0 - 0.5))
        const to = Math.min(w - 1, Math.floor(cross[k + 1] - x0 - 0.5))
        for (let x = from; x <= to; x++) mask[y * w + x] = 1
      }
    }
  }
  return { x0, y0, w, h, mask }
}

/** Zhang–Suen の細線化(mask を書き換える) */
function thin({ w, h, mask }) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x])
  let changed = true
  while (changed) {
    changed = false
    for (const step of [0, 1]) {
      const remove = []
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          if (!mask[y * w + x]) continue
          const p = [
            at(x, y - 1),
            at(x + 1, y - 1),
            at(x + 1, y),
            at(x + 1, y + 1),
            at(x, y + 1),
            at(x - 1, y + 1),
            at(x - 1, y),
            at(x - 1, y - 1)
          ]
          const b = p.reduce((s, v) => s + v, 0)
          if (b < 2 || b > 6) continue
          let a = 0
          for (let i = 0; i < 8; i++) if (!p[i] && p[(i + 1) % 8]) a++
          if (a !== 1) continue
          const [p2, , p4, , p6, , p8] = p
          if (step === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue
          remove.push(y * w + x)
        }
      for (const k of remove) mask[k] = 0
      if (remove.length) changed = true
    }
  }
}

/** 細線のいちばん長い道(端から端。幅優先を 2 回) */
function longestPath({ w, h, mask }) {
  const cells = []
  for (let k = 0; k < mask.length; k++) if (mask[k]) cells.push(k)
  if (!cells.length) return []
  const bfs = start => {
    const prev = new Int32Array(mask.length).fill(-2)
    prev[start] = -1
    const queue = [start]
    let last = start
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q]
      last = k
      const x = k % w
      const y = (k - x) / w
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const n = ny * w + nx
          if (mask[n] && prev[n] === -2) {
            prev[n] = k
            queue.push(n)
          }
        }
    }
    return { last, prev }
  }
  const a = bfs(cells[0]).last
  const { last: b, prev } = bfs(a)
  const path = []
  for (let k = b; k !== -1; k = prev[k]) path.push([k % w, (k - (k % w)) / w])
  return path
}

/** 区域の多角形 → 中心線(画素の座標)と平均の太さ(面積 ÷ 長さ) */
export function polygonCenterline(polygons) {
  return maskCenterline(rasterize(polygons))
}

/** 0/1 の画素の枠({ x0, y0, w, h, mask })→ 中心線と平均の太さ(mask は書き換える) */
export function maskCenterline(grid) {
  const area = grid.mask.reduce((s, v) => s + v, 0)
  thin(grid)
  const raw = longestPath(grid).map(([x, y]) => [x + grid.x0, y + grid.y0])
  // 画素の格子のぎざぎざ(斜めの線で長さが最大 8 % ほど長く出る)を、前後 3 画素の平均でならす
  const path = smooth(raw, 3)
  const length = pathLength(path)
  return { path, width: length > 0 ? area / length : 0 }
}

/** 前後 half 点の移動平均(端は使える点だけで) */
export function smooth(path, half) {
  return path.map((_, i) => {
    let sx = 0
    let sy = 0
    let n = 0
    for (let k = Math.max(0, i - half); k <= Math.min(path.length - 1, i + half); k++) {
      sx += path[k][0]
      sy += path[k][1]
      n++
    }
    return [sx / n, sy / n]
  })
}

export function pathLength(path) {
  let sum = 0
  for (let i = 1; i < path.length; i++)
    sum += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
  return sum
}

/** 道を step ごとに取り直す */
function resample(path, step) {
  const out = [path[0]]
  let carry = 0
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1]
    const [bx, by] = path[i]
    const seg = Math.hypot(bx - ax, by - ay)
    let t = step - carry
    while (t <= seg) {
      out.push([ax + ((bx - ax) * t) / seg, ay + ((by - ay) * t) / seg])
      t += step
    }
    carry = seg - (t - step)
  }
  return out
}

/**
 * 中心線の形の数値。width は平均の太さ(同じ単位)。曲がりは、太さ 2 本ぶんの区間の向きが、次の区間で 45° を超えて変わる所を数える
 * (続けて数えない)。短すぎる区域(太さの 4 倍未満)は null
 */
export function measure(path, width) {
  const length = pathLength(path)
  if (!(width > 0) || path.length < 2 || length < 4 * width) return null
  const chord = Math.hypot(path.at(-1)[0] - path[0][0], path.at(-1)[1] - path[0][1])
  const pts = resample(path, width)
  const dir = []
  for (let i = 0; i + 2 < pts.length; i++)
    dir.push(Math.atan2(pts[i + 2][1] - pts[i][1], pts[i + 2][0] - pts[i][0]))
  let bends = 0
  for (let i = 0; i + 2 < dir.length; i++) {
    let turn = Math.abs(dir[i + 2] - dir[i])
    if (turn > Math.PI) turn = 2 * Math.PI - turn
    if (turn > Math.PI / 4) {
      bends++
      i += 2
    }
  }
  return {
    lengthWidths: length / width,
    tortuosity: chord > 0 ? length / chord : null,
    bends
  }
}
