/**
 * 胸腔(肺の入る所)の高さの表を作る。BodyParts3D には肺の表面のメッシュが無い(気管支と血管だけ)ので、
 * 胸郭の内側(肋骨・肋軟骨・胸骨・椎骨の点)と、横隔膜のドームの上面から作る。
 * - 高さごとの輪切り: 中心のまわりの角度ごとに、壁の点のいちばん内側の距離 − 胸膜と肋間の厚み
 * - 縦の柱 (x, y) ごとに: 上 = 輪切りの中にある いちばん高い所(肺尖)、下 = 横隔膜の上面
 * 縦隔(心臓・大血管)は、描く側が心臓の影に合わせて除く
 */

const SECTORS = 72

function smoothCircular(values, passes) {
  let v = values
  for (let p = 0; p < passes; p++) {
    v = v.map((x, i) => (v[(i + SECTORS - 1) % SECTORS] + 2 * x + v[(i + 1) % SECTORS]) / 4)
  }
  return v
}

/**
 * @param {object} input
 * @param {number[][]} input.ribs 肋骨の点(中心を決める)
 * @param {number[][]} input.walls 壁の点(肋骨・肋軟骨・胸骨・椎骨)
 * @param {number[][]} input.diaphragm 横隔膜の点
 * @param {{ stepMm: number, sliceMm: number, insetMm: number, apexAboveMm: number }} options
 */
export function buildCavity({ ribs, walls, diaphragm }, options) {
  const { stepMm, sliceMm, insetMm, apexAboveMm } = options
  const zTop = Math.max(...ribs.map(p => p[2])) + apexAboveMm
  const zBottom = Math.min(...diaphragm.map(p => p[2]))
  const slices = []
  for (let z = zBottom; z <= zTop; z += sliceMm) {
    const near = (p, half) => Math.abs(p[2] - z) <= half
    const ribSlab = ribs.filter(p => near(p, 8))
    if (ribSlab.length < 20) continue
    const center = [0, 1].map(k => ribSlab.reduce((s, p) => s + p[k], 0) / ribSlab.length)
    const radius = new Array(SECTORS).fill(Infinity)
    for (const p of walls.filter(q => near(q, 8))) {
      const dx = p[0] - center[0]
      const dy = p[1] - center[1]
      const sector = Math.floor(
        ((Math.atan2(dy, dx) / (2 * Math.PI)) * SECTORS + SECTORS) % SECTORS
      )
      radius[sector] = Math.min(radius[sector], Math.hypot(dx, dy))
    }
    // 壁の点が無い角度(肋骨の間)は、両隣から補う
    const known = radius.map(r => Number.isFinite(r))
    if (known.filter(Boolean).length < SECTORS / 3) continue
    const filled = radius.map((r, i) => {
      if (known[i]) return r
      let a = i
      let b = i
      while (!known[(a + SECTORS) % SECTORS]) a--
      while (!known[b % SECTORS]) b++
      const t = (i - a) / (b - a)
      return radius[(a + SECTORS) % SECTORS] * (1 - t) + radius[b % SECTORS] * t
    })
    slices.push({ z, center, radius: smoothCircular(filled, 2).map(r => Math.max(0, r - insetMm)) })
  }
  const inside = (slice, x, y) => {
    const dx = x - slice.center[0]
    const dy = y - slice.center[1]
    const f = ((Math.atan2(dy, dx) / (2 * Math.PI)) * SECTORS + SECTORS) % SECTORS
    const i = Math.floor(f)
    const t = f - i
    const r = slice.radius[i] * (1 - t) + slice.radius[(i + 1) % SECTORS] * t
    return Math.hypot(dx, dy) < r
  }
  const xs = walls.map(p => p[0])
  const ys = walls.map(p => p[1])
  const x0 = Math.floor(Math.min(...xs) / stepMm) * stepMm
  const y0 = Math.floor(Math.min(...ys) / stepMm) * stepMm
  const nx = Math.ceil((Math.max(...xs) - x0) / stepMm) + 1
  const ny = Math.ceil((Math.max(...ys) - y0) / stepMm) + 1
  // 横隔膜の上面: 柱ごとの、いちばん高い点(まわり 1 柱まで見る)
  const dome = new Float32Array(nx * ny).fill(-Infinity)
  for (const p of diaphragm) {
    const i = Math.round((p[0] - x0) / stepMm)
    const j = Math.round((p[1] - y0) / stepMm)
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const ii = i + di
        const jj = j + dj
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
        dome[jj * nx + ii] = Math.max(dome[jj * nx + ii], p[2])
      }
    }
  }
  // 横隔膜には腱中心や裂孔で点の無い柱がある。まわりの柱の高さで埋める
  for (let pass = 0; pass < 400; pass++) {
    let missing = 0
    const next = dome.slice()
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (Number.isFinite(dome[k])) continue
        let sum = 0
        let n = 0
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1]
        ]) {
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii >= nx || jj >= ny || !Number.isFinite(dome[jj * nx + ii]))
            continue
          sum += dome[jj * nx + ii]
          n++
        }
        if (n) next[k] = sum / n
        else missing++
      }
    }
    dome.set(next)
    if (!missing) break
  }
  const top = new Float32Array(nx * ny)
  const bottom = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * stepMm
      const y = y0 + j * stepMm
      let high = -Infinity
      let low = Infinity
      for (const slice of slices) {
        if (inside(slice, x, y)) {
          high = Math.max(high, slice.z)
          low = Math.min(low, slice.z)
        }
      }
      const k = j * nx + i
      const floor = Math.max(low, Number.isFinite(dome[k]) ? dome[k] + 2 : low)
      const ok = Number.isFinite(high) && high - floor > 4
      top[k] = ok ? high : 0
      bottom[k] = ok ? floor : 0
    }
  }
  return { x0, y0, nx, ny, stepMm, top, bottom, slices: slices.length }
}
