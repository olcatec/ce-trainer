/**
 * 三角形のメッシュの道具(OBJ の読み込み・溶接・閉じているかの検査・体積・頂点の法線・内側への厚み)。
 * 座標は mm。外の道具に頼らない
 */
import { readFileSync } from 'node:fs'

/** OBJ の頂点(v)と面(f)だけを読む。多角形は扇形に三角形へ分ける */
export function readObj(path) {
  const positions = []
  const faces = []
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/)
    if (parts[0] === 'v') positions.push([+parts[1], +parts[2], +parts[3]])
    else if (parts[0] === 'f') {
      const ids = parts.slice(1).map(token => {
        const index = parseInt(token.split('/')[0], 10)
        return index < 0 ? positions.length + index : index - 1
      })
      for (let k = 1; k + 1 < ids.length; k++) faces.push([ids[0], ids[k], ids[k + 1]])
    }
  }
  return { positions, faces }
}

/** 同じ位置(tolerance mm 以内)の頂点を 1 つにし、つぶれた面を捨てる */
export function weld({ positions, faces }, tolerance = 1e-4) {
  const key = p => p.map(v => Math.round(v / tolerance)).join(',')
  const map = new Map()
  const merged = []
  const remap = positions.map(p => {
    const k = key(p)
    if (!map.has(k)) {
      map.set(k, merged.length)
      merged.push(p)
    }
    return map.get(k)
  })
  const out = []
  for (const [a, b, c] of faces) {
    const f = [remap[a], remap[b], remap[c]]
    if (f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2]) out.push(f)
  }
  return { positions: merged, faces: out }
}

/** 閉じているか: どの辺もちょうど 2 つの面に、逆向きで使われている */
export function checkClosed({ faces }) {
  const edges = new Map()
  for (const f of faces) {
    for (let k = 0; k < 3; k++) {
      const a = f[k]
      const b = f[(k + 1) % 3]
      const id = a < b ? `${a},${b}` : `${b},${a}`
      const entry = edges.get(id) ?? { count: 0, forward: 0 }
      entry.count++
      if (a < b) entry.forward++
      edges.set(id, entry)
    }
  }
  let open = 0
  let nonManifold = 0
  let flipped = 0
  for (const entry of edges.values()) {
    if (entry.count === 1) open++
    else if (entry.count > 2) nonManifold++
    else if (entry.forward !== 1) flipped++
  }
  return {
    edges: edges.size,
    open,
    nonManifold,
    flipped,
    closed: open === 0 && nonManifold === 0 && flipped === 0
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** 体積(mm³。外向きの面なら正) */
export function volume({ positions, faces }) {
  let sum = 0
  for (const [a, b, c] of faces) sum += dot(positions[a], cross(positions[b], positions[c]))
  return sum / 6
}

/** 面積で重みを付けた、頂点の外向きの法線 */
export function vertexNormals({ positions, faces }) {
  const normals = positions.map(() => [0, 0, 0])
  for (const [a, b, c] of faces) {
    const n = cross(sub(positions[b], positions[a]), sub(positions[c], positions[a]))
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) normals[i][k] += n[k]
  }
  return normals.map(n => {
    const length = Math.hypot(...n) || 1
    return n.map(v => v / length)
  })
}

/** 点 origin から向き dir へ進んで、最初に当たる面までの距離(当たらなければ Infinity)。自分の周りの面は除く */
function _castInward(mesh, origin, dir, skip) {
  let best = Infinity
  for (let f = 0; f < mesh.faces.length; f++) {
    const face = mesh.faces[f]
    if (face.includes(skip)) continue
    const p0 = mesh.positions[face[0]]
    const e1 = sub(mesh.positions[face[1]], p0)
    const e2 = sub(mesh.positions[face[2]], p0)
    const h = cross(dir, e2)
    const det = dot(e1, h)
    if (Math.abs(det) < 1e-12) continue
    const s = sub(origin, p0)
    const u = dot(s, h) / det
    if (u < 0 || u > 1) continue
    const q = cross(s, e1)
    const v = dot(dir, q) / det
    if (v < 0 || u + v > 1) continue
    const t = dot(e2, q) / det
    if (t > 1e-6 && t < best) best = t
  }
  return best
}

/**
 * 皮質の内側の面: 頂点を法線の逆へ inset だけ動かす。ただし、その場所の骨の厚み(内へ進んで向こうの面に当たるまで)の
 * fraction 倍を超えては動かさない(薄い突起で内の面が外へ突き抜けないように)。
 * scaleAt(点, 番号) は、その頂点の皮質の厚みに掛ける割合(0 で皮質なし = 海綿骨の濃さだけ)
 */
export function innerSurface(mesh, normals, inset, fraction, scaleAt = () => 1) {
  return mesh.positions.map((p, i) => {
    const inward = normals[i].map(v => -v)
    const thickness = _castInward(mesh, p, inward, i)
    const step =
      Math.min(inset, Number.isFinite(thickness) ? thickness * fraction : 0) * scaleAt(p, i)
    return [p[0] + inward[0] * step, p[1] + inward[1] * step, p[2] + inward[2] * step]
  })
}

/**
 * 端の近く(点 tip から radiusMm 以内)の頂点だけを、となりの頂点の平均へ寄せる(ラプラシアンでならす)。
 * 肋骨の前の端は、肋軟骨の入る杯の形のくぼみがあり、端から見ると輪に見える。ならして丸くする(つながりは変えないので、閉じたまま)
 */
export function smoothTip(mesh, tip, radiusMm, iterations) {
  const neighbors = mesh.positions.map(() => new Set())
  for (const [a, b, c] of mesh.faces) {
    neighbors[a].add(b).add(c)
    neighbors[b].add(a).add(c)
    neighbors[c].add(a).add(b)
  }
  const weight = p => {
    const d = Math.hypot(p[0] - tip[0], p[1] - tip[1], p[2] - tip[2])
    return d >= radiusMm ? 0 : 1 - d / radiusMm
  }
  const near = mesh.positions.map(p => weight(p))
  let positions = mesh.positions.map(p => [...p])
  for (let it = 0; it < iterations; it++) {
    positions = positions.map((p, i) => {
      if (!near[i]) return p
      const avg = [0, 0, 0]
      for (const j of neighbors[i])
        for (let k = 0; k < 3; k++) avg[k] += positions[j][k] / neighbors[i].size
      const t = 0.5 * near[i]
      return p.map((v, k) => v + (avg[k] - v) * t)
    })
  }
  return { positions, faces: mesh.faces }
}
