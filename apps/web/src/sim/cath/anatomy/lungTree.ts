/**
 * 肺紋理の細い枝。BodyParts3D の肺の血管は区域の枝(太さ 3〜10 mm)までしか無く、実際の透視の肺野に見える細い網目と、
 * 端から見た細い血管の点が出ない。そこで、BodyParts3D の血管の部品ごとの末端から、肺の中へ細い枝を伸ばす。
 * 伸ばし方は空間の植民地化(space colonization。Runions ほか 2007): 肺の中に誘いの点をばらまき、いちばん近い枝の先を、
 * まわりの誘いの点の向きへ一歩ずつ伸ばす。枝が近づいた誘いの点は消す。太さは末端から根へ r³ を足す(Murray の法則)。
 * 種の決まった乱数で、毎回同じ形。見た目のためだけ(採点には関わらない)
 */
import type { Branch } from '../xray/vesselLayer'
import type { Cavity, HeartColumns, LungLayers } from './lungs'
import { treeChains } from './lungChains'
import { folds, SpatialHash, seededRandom } from './treeTools'

export const LUNG_TREE = {
  /** 誘いの点の数 */
  attractors: 6200,
  /** 誘いの点が枝を引く距離・消える距離・1 歩(mm) */
  influenceMm: 40,
  killMm: 6.6,
  stepMm: 4,
  /** 末端と根の太さ(半径 mm) */
  leafRadiusMm: 0.47,
  maxRadiusMm: 2,
  maxIterations: 100,
  /** 1 歩ごとの向きの揺れ(大きいほど曲がる)と、ほかの枝の点にこれより近くは伸ばさない(mm) */
  jitter: 0.26,
  minGapMm: 2,
  /** 末端の枝の先の太さ(枝の根の太さに対する割合) */
  tipTaper: 0.42,
  /** BodyParts3D の血管の点を、この間隔に間引いて、まわりの誘いの点を消す(そこへは伸ばさない)(mm) */
  blockerSpacingMm: 4,
  seed: 20261212
}

export interface LungTree {
  /** 点ごとに [x, y, z, 半径, 濃さ](POINT_STRIDE) */
  points: Float32Array
  branches: Branch[]
}

export type Inside = (x: number, y: number, z: number) => boolean

/** 点が肺の空気の中か(心臓の所は除く) */
export function insideLung(cavity: Cavity, layers: LungLayers, heart: HeartColumns): Inside {
  const { x0, y0, nx, ny, stepMm } = cavity
  return (x, y, z) => {
    const i = Math.round((x - x0) / stepMm)
    const j = Math.round((y - y0) / stepMm)
    if (i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1) return false
    const k = j * nx + i
    const range = heart(i, j)
    if (range && z >= range[0] && z <= range[1]) return false
    for (const layer of [layers.lower, layers.upper]) {
      if (layer.filled[k] && z >= layer.bottom[k]! && z <= layer.top[k]!) return true
    }
    return false
  }
}

/**
 * 細い枝を伸ばす。roots は根(BodyParts3D の血管の部品の末端)、blockers は BodyParts3D の血管の頂点(xyz の並び。
 * まわりへは伸ばさない)、box は誘いの点をばらまく範囲 [最小, 最大]、density は描く濃さ
 */
export function growLungTree(
  inside: Inside,
  box: readonly [readonly number[], readonly number[]],
  roots: readonly (readonly number[])[],
  blockers: ArrayLike<number>,
  density: number,
  options = LUNG_TREE
): LungTree {
  const { influenceMm, killMm, stepMm } = options
  const pos: number[] = roots.flatMap(r => [r[0]!, r[1]!, r[2]!])
  const parent: number[] = roots.map(() => -1)
  const seedCount = parent.length
  const random = seededRandom(options.seed)
  const targets: number[] = []
  for (
    let tries = 0;
    targets.length < options.attractors * 3 && tries < options.attractors * 60;
    tries++
  ) {
    const p = [0, 1, 2].map(k => box[0][k]! + random() * (box[1][k]! - box[0][k]!))
    if (inside(p[0]!, p[1]!, p[2]!)) targets.push(...p)
  }
  const count = targets.length / 3
  const alive = new Uint8Array(count).fill(1)
  const closest = new Int32Array(count).fill(-1)
  const distance = new Float32Array(count).fill(Infinity)
  const targetHash = new SpatialHash(influenceMm)
  for (let a = 0; a < count; a++)
    targetHash.add(a, targets[a * 3]!, targets[a * 3 + 1]!, targets[a * 3 + 2]!)
  /** 点 node のまわりの誘いの点の、いちばん近い枝を書き直す(近すぎる誘いの点は消す) */
  const claim = (node: number) => {
    const [x, y, z] = [pos[node * 3]!, pos[node * 3 + 1]!, pos[node * 3 + 2]!]
    targetHash.near(x, y, z, a => {
      if (!alive[a]) return
      const d = Math.hypot(targets[a * 3]! - x, targets[a * 3 + 1]! - y, targets[a * 3 + 2]! - z)
      if (d < killMm) alive[a] = 0
      else if (d < influenceMm && d < distance[a]!) {
        closest[a] = node
        distance[a] = d
      }
    })
  }
  const thin = new SpatialHash(options.blockerSpacingMm)
  for (let v = 0; v < blockers.length; v += 3) {
    const [x, y, z] = [blockers[v]!, blockers[v + 1]!, blockers[v + 2]!]
    if (thin.has(x, y, z)) continue
    thin.add(0, x, y, z)
    targetHash.near(x, y, z, a => {
      if (
        Math.hypot(targets[a * 3]! - x, targets[a * 3 + 1]! - y, targets[a * 3 + 2]! - z) < killMm
      )
        alive[a] = 0
    })
  }
  for (let n = 0; n < seedCount; n++) claim(n)
  // 枝の点(ほかの枝に重ねて伸ばさないため)
  const nodes = new SpatialHash(options.minGapMm)
  const crowded = (p: readonly number[], node: number) => {
    let hit = false
    nodes.near(p[0]!, p[1]!, p[2]!, other => {
      if (other === node) return
      const d = Math.hypot(...[0, 1, 2].map(k => pos[other * 3 + k]! - p[k]!))
      if (d < options.minGapMm) hit = true
    })
    return hit
  }
  for (let step = 0; step < options.maxIterations; step++) {
    const pull = new Map<number, [number, number, number]>()
    for (let a = 0; a < count; a++) {
      const node = closest[a]!
      if (!alive[a] || node < 0) continue
      const d = distance[a]!
      const sum = pull.get(node) ?? [0, 0, 0]
      for (let k = 0; k < 3; k++) sum[k] = sum[k]! + (targets[a * 3 + k]! - pos[node * 3 + k]!) / d
      pull.set(node, sum)
    }
    const added: number[] = []
    for (const [node, [x, y, z]] of pull) {
      // 向きを少し揺らす(まっすぐに伸び続けると、X 線と平行な所が濃い棒になる)
      const shake = [random() - 0.5, random() - 0.5, random() - 0.5]
      const norm = Math.hypot(x, y, z)
      if (norm < 1e-3) continue
      const [jx, jy, jz] = [x, y, z].map((v, k) => v / norm + shake[k]! * 2 * options.jitter)
      const length = Math.hypot(jx!, jy!, jz!)
      let p = [jx!, jy!, jz!].map((v, k) => pos[node * 3 + k]! + (v / length) * stepMm)
      // 急に曲がる向きなら、いまの向きとの間へ曲げる(折り返す枝は描くと継ぎ目が崩れる)
      const from = parent[node]!
      if (from >= 0 && folds(pos, from, node, p)) {
        const back = Math.hypot(...[0, 1, 2].map(k => pos[node * 3 + k]! - pos[from * 3 + k]!))
        const dir = [jx!, jy!, jz!].map(
          (v, k) => v / length + (pos[node * 3 + k]! - pos[from * 3 + k]!) / back
        )
        const size = Math.hypot(...dir)
        if (size < 1e-3) continue
        p = dir.map((v, k) => pos[node * 3 + k]! + (v / size) * stepMm)
        if (folds(pos, from, node, p)) continue
      }
      if (!inside(p[0]!, p[1]!, p[2]!) || crowded(p, node)) continue
      nodes.add(parent.length, p[0]!, p[1]!, p[2]!)
      added.push(parent.length)
      pos.push(...p)
      parent.push(node)
    }
    if (!added.length) break
    added.forEach(claim)
  }
  return treeChains(pos, parent, seedCount, density, options)
}
