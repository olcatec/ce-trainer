import { describe, expect, it } from 'vitest'
import { growLungTree, LUNG_TREE, type LungTree } from '../anatomy/lungTree'
import { POINT_STRIDE } from '../xray/vesselLayer'

/** 半径 70 mm の球を肺に見立てる */
const _inside = (x: number, y: number, z: number) => Math.hypot(x, y, z) < 70
const _box = [
  [-70, -70, -70],
  [70, 70, 70]
] as const
const _roots = [
  [0, 0, 0],
  [20, 10, -5]
]

const _point = (tree: LungTree, i: number) =>
  [0, 1, 2].map(k => tree.points[i * POINT_STRIDE + k]!) as [number, number, number]
const _radius = (tree: LungTree, i: number) => tree.points[i * POINT_STRIDE + 3]!
const _distance = (p: readonly number[], q: readonly number[]) =>
  Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!)

describe('肺紋理の細い枝', () => {
  const tree = growLungTree(_inside, _box, _roots, [], 0.82)

  it('種が同じなら毎回同じ形で、肺の中に伸びる', () => {
    const again = growLungTree(_inside, _box, _roots, [], 0.82)
    expect(Array.from(again.points)).toEqual(Array.from(tree.points))
    expect(tree.branches.length).toBeGreaterThan(20)
    for (let i = 0; i < tree.points.length / POINT_STRIDE; i++) {
      const p = _point(tree, i)
      const root = _roots.some(r => _distance(r, p) < 1e-3)
      expect(root || _inside(...p)).toBe(true)
      expect(tree.points[i * POINT_STRIDE + 4]).toBeCloseTo(0.82, 5)
    }
  })

  it('枝は急に折り返さず、ほかの枝の点に重ならない', () => {
    for (const branch of tree.branches) {
      for (let i = branch.first + 1; i < branch.first + branch.count - 1; i++) {
        const [a, b, c] = [_point(tree, i - 1), _point(tree, i), _point(tree, i + 1)]
        const u = [0, 1, 2].map(k => b[k]! - a[k]!)
        const v = [0, 1, 2].map(k => c[k]! - b[k]!)
        const cos =
          (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / _distance(a, b) / _distance(b, c)
        expect(cos).toBeGreaterThanOrEqual(0.35 - 1e-6)
      }
    }
    // 枝の最初の点は分かれ目(親の枝と同じ点)なので除く
    const points = tree.branches.flatMap((branch, index) =>
      Array.from({ length: branch.count - 1 }, (_, k) => ({
        index,
        p: _point(tree, branch.first + k + 1)
      }))
    )
    let closest = Infinity
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        if (points[i]!.index === points[j]!.index) continue
        closest = Math.min(closest, _distance(points[i]!.p, points[j]!.p))
      }
    }
    expect(closest).toBeGreaterThanOrEqual(LUNG_TREE.minGapMm - 1e-6)
  })

  it('太さ: 分かれ目では親の r³ が子の r³ の和(Murray)。末端の枝は先へ細くなる', () => {
    const starts = new Map<string, number[]>()
    for (const branch of tree.branches) {
      const key = _point(tree, branch.first).join()
      starts.set(key, [...(starts.get(key) ?? []), _radius(tree, branch.first)])
    }
    let checked = 0
    for (const branch of tree.branches) {
      const last = branch.first + branch.count - 1
      const children = starts.get(_point(tree, last).join())
      const r = _radius(tree, last)
      if (!children) {
        // 末端: 先は根元の tipTaper 倍
        expect(r).toBeCloseTo(_radius(tree, branch.first) * LUNG_TREE.tipTaper, 5)
        continue
      }
      if (r >= LUNG_TREE.maxRadiusMm - 1e-6) continue
      const sum = children.reduce((s, c) => s + c ** 3, 0)
      expect(r ** 3).toBeCloseTo(sum, 3)
      checked++
    }
    expect(checked).toBeGreaterThan(5)
  })

  it('BodyParts3D の血管(blockers)のまわりへは伸ばさない', () => {
    // 球の x < 0 の半分を血管で埋める
    const blockers: number[] = []
    for (let x = -68; x < 0; x += 4)
      for (let y = -68; y <= 68; y += 4)
        for (let z = -68; z <= 68; z += 4) if (_inside(x, y, z)) blockers.push(x, y, z)
    const half = growLungTree(_inside, _box, _roots, blockers, 0.82)
    let left = 0
    let total = 0
    for (let i = 0; i < half.points.length / POINT_STRIDE; i++) {
      total++
      if (_point(half, i)[0] < -LUNG_TREE.killMm) left++
    }
    expect(total).toBeGreaterThan(20)
    expect(left / total).toBeLessThan(0.05)
  })
})
