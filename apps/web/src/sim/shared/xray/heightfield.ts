/**
 * 柱の表(nx × ny の格子)の、上と下の高さから閉じた面を作る(肺の層 1 枚ぶん)。
 * 上の面と下の面を格子の三角形でつなぎ、表のふちで上と下をつなぐ。空の柱は上と下を同じ高さにする(厚み 0)
 */

export interface Grid {
  x0: number
  y0: number
  nx: number
  ny: number
  stepMm: number
}

/** 1 枚の層: 柱ごとの上と下の高さ・肺があるか */
export interface Layer {
  top: Float32Array
  bottom: Float32Array
  filled: Uint8Array
}

export function emptyLayer(grid: Grid): Layer {
  const n = grid.nx * grid.ny
  return { top: new Float32Array(n), bottom: new Float32Array(n), filled: new Uint8Array(n) }
}

/** 空の柱を、となりの肺の柱の中ほどの高さにそろえる(上と下が同じ。厚み 0) */
export function settleEmpty(grid: Grid, layer: Layer): void {
  const { nx, ny } = grid
  const { top, bottom, filled } = layer
  const set = new Uint8Array(filled)
  for (let pass = 0; pass < 4; pass++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (set[k]) continue
        let sum = 0
        let n = 0
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1]
        ] as const) {
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
          const kk = jj * nx + ii
          if (set[kk]) {
            sum += (top[kk]! + bottom[kk]!) / 2
            n++
          }
        }
        if (n) {
          top[k] = bottom[k] = sum / n
          set[k] = 2
        }
      }
    }
    // この回にそろえた柱は、次の回から手本にする
    for (let k = 0; k < set.length; k++) if (set[k] === 2) set[k] = 1
  }
}

/** 層の閉じた面を、positions(x, y, z の並び)と index に足す */
export function appendLayer(grid: Grid, layer: Layer, positions: number[], index: number[]): void {
  const { x0, y0, nx, ny, stepMm } = grid
  const base = positions.length / 3
  for (const sheet of [layer.top, layer.bottom]) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++)
        positions.push(x0 + i * stepMm, y0 + j * stepMm, sheet[j * nx + i]!)
    }
  }
  const t = (i: number, j: number) => base + j * nx + i
  const b = (i: number, j: number) => base + nx * ny + j * nx + i
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      // 上の面は上(+Z)向き、下の面は下向き
      index.push(t(i, j), t(i + 1, j), t(i + 1, j + 1), t(i, j), t(i + 1, j + 1), t(i, j + 1))
      index.push(b(i, j), b(i + 1, j + 1), b(i + 1, j), b(i, j), b(i, j + 1), b(i + 1, j + 1))
    }
  }
  // 表のふちで、上と下の面をつなぐ(ふちの柱は空なので、壁は厚み 0)
  const ring: [number, number][] = []
  for (let i = 0; i < nx - 1; i++) ring.push([i, 0])
  for (let j = 0; j < ny - 1; j++) ring.push([nx - 1, j])
  for (let i = nx - 1; i > 0; i--) ring.push([i, ny - 1])
  for (let j = ny - 1; j > 0; j--) ring.push([0, j])
  for (let r = 0; r < ring.length; r++) {
    const [i0, j0] = ring[r]!
    const [i1, j1] = ring[(r + 1) % ring.length]!
    index.push(t(i0, j0), b(i0, j0), b(i1, j1), t(i0, j0), b(i1, j1), t(i1, j1))
  }
}

/** 肺のふちを細らせる回数(1 回で柱 1 本ぶん。柱の格子に沿ったまっすぐな段の線を消す) */
const _TAPER_PASSES = 2

/**
 * 肺のふちを細らせる: 肺の無い柱から n 本目(n ≤ _TAPER_PASSES)の柱の肺を、厚みの n / (_TAPER_PASSES + 1) にする
 * (2 枚の層とも、中ほどの高さを保って薄くする。肺の有る無しは 2 枚の層の和で見る)。
 * 柱の格子のままだと、肺の厚みが柱 1 本(4 mm)で 0 から全部に変わり、透視で格子に沿ったまっすぐな線になる
 */
export function taperEdges(grid: Grid, layers: readonly Layer[]): void {
  const { nx, ny } = grid
  const n = nx * ny
  const reach = new Uint8Array(n).fill(_TAPER_PASSES + 1)
  for (let k = 0; k < n; k++) if (!layers.some(layer => layer.filled[k])) reach[k] = 0
  // 肺の無い柱からの近さ(8 方向に 1 本ずつ)
  for (let pass = 1; pass <= _TAPER_PASSES; pass++) {
    const before = new Uint8Array(reach)
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (before[k]! <= pass) continue
        let near = i === 0 || j === 0 || i === nx - 1 || j === ny - 1
        for (let dj = -1; dj <= 1 && !near; dj++)
          for (let di = -1; di <= 1; di++) if (before[k + dj * nx + di] === pass - 1) near = true
        if (near) reach[k] = pass
      }
    }
  }
  for (const { top, bottom, filled } of layers) {
    for (let k = 0; k < n; k++) {
      if (!filled[k] || reach[k]! > _TAPER_PASSES) continue
      const ratio = reach[k]! / (_TAPER_PASSES + 1)
      const mid = (top[k]! + bottom[k]!) / 2
      const half = ((top[k]! - bottom[k]!) * ratio) / 2
      top[k] = mid + half
      bottom[k] = mid - half
    }
  }
}
