/** 肺紋理の枝を伸ばすための道具: 決まった種の乱数・点の番号を升ごとに持つ表・急な曲がりの判定 */

/** 決まった種の乱数(0〜1。mulberry32) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 点の番号を、立方体の升ごとに持つ */
export class SpatialHash {
  private readonly _map = new Map<number, number[]>()
  constructor(private readonly _cell: number) {}
  private _key(i: number, j: number, k: number): number {
    return ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512)
  }
  add(index: number, x: number, y: number, z: number): void {
    const key = this._key(...this._cellOf(x, y, z))
    const list = this._map.get(key)
    if (list) list.push(index)
    else this._map.set(key, [index])
  }
  has(x: number, y: number, z: number): boolean {
    return this._map.has(this._key(...this._cellOf(x, y, z)))
  }
  /** まわりの 27 升の番号 */
  near(x: number, y: number, z: number, visit: (index: number) => void): void {
    const [ci, cj, ck] = this._cellOf(x, y, z)
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++)
        for (let k = ck - 1; k <= ck + 1; k++) this._map.get(this._key(i, j, k))?.forEach(visit)
  }
  private _cellOf(x: number, y: number, z: number): [number, number, number] {
    const c = this._cell
    return [Math.floor(x / c), Math.floor(y / c), Math.floor(z / c)]
  }
}

/** 親 from → node → p が、急に(約 70° より大きく)曲がるか */
export function folds(
  pos: readonly number[],
  from: number,
  node: number,
  p: readonly number[]
): boolean {
  let dot = 0
  let a = 0
  let b = 0
  for (let k = 0; k < 3; k++) {
    const u = pos[node * 3 + k]! - pos[from * 3 + k]!
    const v = p[k]! - pos[node * 3 + k]!
    dot += u * v
    a += u * u
    b += v * v
  }
  return dot < 0.35 * Math.sqrt(a * b)
}
