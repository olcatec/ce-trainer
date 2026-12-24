/**
 * 閉じた三角形のメッシュを軽くする(短い辺から順に つぶす)。外の道具に頼らない。
 * - 辺 (a, b) を中点へつぶす。つぶしても穴や重なりができない時だけ(両端の隣の頂点で共通なのが 2 つだけ)
 * - 面が裏返る・細くなりすぎる時はつぶさない
 * - 閉じたまま・向きもそのまま(厚みの計算に使えるように)
 */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const length = a => Math.hypot(a[0], a[1], a[2])

function normal(p, face) {
  return cross(sub(p[face[1]], p[face[0]]), sub(p[face[2]], p[face[0]]))
}

/**
 * @param {{ positions: number[][], faces: number[][] }} mesh 閉じたメッシュ(weld 済み)
 * @param {number} edgeMm この長さより短い辺をつぶす
 */
export function simplify(mesh, edgeMm) {
  const positions = mesh.positions.map(p => [...p])
  const faces = mesh.faces.map(f => [...f])
  const alive = faces.map(() => true)
  const around = positions.map(() => new Set())
  faces.forEach((face, f) => face.forEach(v => around[v].add(f)))
  const neighbors = v => {
    const out = new Set()
    for (const f of around[v]) for (const u of faces[f]) if (u !== v) out.add(u)
    return out
  }
  let changed = true
  while (changed) {
    changed = false
    const edges = []
    faces.forEach((face, f) => {
      if (!alive[f]) return
      for (let k = 0; k < 3; k++) {
        const a = face[k]
        const b = face[(k + 1) % 3]
        if (a < b) {
          const d = length(sub(positions[a], positions[b]))
          if (d < edgeMm) edges.push([d, a, b])
        }
      }
    })
    edges.sort((x, y) => x[0] - y[0])
    const touched = new Set()
    for (const [, a, b] of edges) {
      if (touched.has(a) || touched.has(b)) continue
      const shared = [...neighbors(a)].filter(u => neighbors(b).has(u))
      const common = [...around[a]].filter(f => around[b].has(f))
      // 辺はちょうど 2 つの面にあり、両端の共通の隣は、その 2 つの面の向かいの頂点だけ
      if (common.length !== 2 || shared.length !== 2) continue
      const middle = positions[a].map((v, i) => (v + positions[b][i]) / 2)
      let ok = true
      for (const f of new Set([...around[a], ...around[b]])) {
        if (common.includes(f)) continue
        const before = normal(positions, faces[f])
        const moved = faces[f].map(v => (v === a || v === b ? middle : positions[v]))
        const after = cross(sub(moved[1], moved[0]), sub(moved[2], moved[0]))
        const lb = length(before)
        const la = length(after)
        // 裏返る・つぶれて細くなる時はやめる
        if (la < 1e-9 || dot(before, after) / (lb * la) < 0.3 || la < lb * 0.05) {
          ok = false
          break
        }
      }
      if (!ok) continue
      positions[a] = middle
      for (const f of common) {
        alive[f] = false
        for (const v of faces[f]) around[v].delete(f)
      }
      for (const f of around[b]) {
        faces[f] = faces[f].map(v => (v === b ? a : v))
        around[a].add(f)
      }
      around[b].clear()
      touched.add(a)
      touched.add(b)
      for (const u of neighbors(a)) touched.add(u)
      changed = true
    }
  }
  // 使っている頂点だけに詰める
  const remap = new Map()
  const out = { positions: [], faces: [] }
  faces.forEach((face, f) => {
    if (!alive[f]) return
    out.faces.push(
      face.map(v => {
        if (!remap.has(v)) {
          remap.set(v, out.positions.length)
          out.positions.push(positions[v])
        }
        return remap.get(v)
      })
    )
  })
  return out
}
