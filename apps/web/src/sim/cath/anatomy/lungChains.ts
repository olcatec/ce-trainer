import { POINT_STRIDE, type Branch } from '../xray/vesselLayer'
import type { LUNG_TREE, LungTree } from './lungTree'

/**
 * 肺紋理の枝の点(親の番号つき)から、太さと、分かれ目で切った点の並びを作る。太さは末端から根へ r³ を足す
 * (Murray の法則)。末端の枝は、先へ向かって細くする(実際の血管は、分かれなくても少しずつ細くなる)
 */
export function treeChains(
  pos: readonly number[],
  parent: readonly number[],
  seedCount: number,
  density: number,
  options: Pick<typeof LUNG_TREE, 'leafRadiusMm' | 'maxRadiusMm' | 'tipTaper'>
): LungTree {
  const n = parent.length
  const children: number[][] = Array.from({ length: n }, () => [])
  for (let i = seedCount; i < n; i++) children[parent[i]!]!.push(i)
  const cube = new Float64Array(n)
  // 子は親より後に作るので、後ろから足せば子が先に決まる
  for (let i = n - 1; i >= seedCount; i--) {
    if (!children[i]!.length) cube[i] = options.leafRadiusMm ** 3
    const up = parent[i]!
    if (up >= seedCount) cube[up] = cube[up]! + cube[i]!
  }
  const radius = (i: number) => Math.min(options.maxRadiusMm, Math.cbrt(cube[i]!))
  const points: number[] = []
  const branches: Branch[] = []
  const push = (node: number, r: number) =>
    points.push(pos[node * 3]!, pos[node * 3 + 1]!, pos[node * 3 + 2]!, r, density)
  for (let start = seedCount; start < n; start++) {
    const from = parent[start]!
    // 枝の始まり: 根から出る点か、分かれ目の子
    if (from >= seedCount && children[from]!.length === 1) continue
    const first = points.length / POINT_STRIDE
    push(from, radius(start))
    let node = start
    for (;;) {
      push(node, radius(node))
      if (children[node]!.length !== 1) break
      node = children[node]![0]!
    }
    const count = points.length / POINT_STRIDE - first
    // 末端の枝(先が分かれない)は、先へ向かって細くする
    if (!children[node]!.length) {
      for (let k = 1; k < count; k++) {
        points[(first + k) * POINT_STRIDE + 3]! *= 1 - ((1 - options.tipTaper) * k) / (count - 1)
      }
    }
    branches.push({ first, count })
  }
  return { points: new Float32Array(points), branches }
}
