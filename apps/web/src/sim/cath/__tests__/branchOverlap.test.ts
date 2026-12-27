import { describe, expect, it } from 'vitest'
import { branchOverlaps } from '@/sim/cath/xray/branchOverlap'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import { VesselLayer } from '@/sim/cath/xray/vesselLayer'
import { DEFAULT_PARAMS } from '@/sim/shared/xray/params'

const _branches = [
  { first: 0, count: 13 },
  { first: 13, count: 8 }
]

function _bifurcation(depth = 0) {
  const trunk = Array.from({ length: 13 }, (_, i) => [i - 6, 0, 0, 2, 1])
  const side = Array.from({ length: 8 }, (_, i) => [0, i + 1.2, depth, 1, 1])
  return { branches: _branches, base: new Float32Array([...trunk, ...side].flat()) }
}

describe('冠動脈の分岐部の造影', () => {
  it('本幹と重なり得る側枝の付け根だけを補正する', () => {
    const tree = _bifurcation()
    const joins = branchOverlaps(tree, new Int32Array([-1, 6]))
    expect(joins.map(j => j.segment)).toEqual([12, 13, 14])
    for (const j of joins) {
      expect(j.lo).toBeLessThan(6)
      expect(j.hi).toBeGreaterThan(6)
    }
    expect(
      branchOverlaps({ ...tree, terminalOrigins: new Map([[13, 6]]) }, new Int32Array([-1]))
    ).toEqual(joins)
  })

  it('投影だけが重なる血管や、端からの延長には補正をかけない', () => {
    expect(branchOverlaps(_bifurcation(6), new Int32Array([-1, 6]))).toEqual([])
    expect(branchOverlaps(_bifurcation(), new Int32Array([-1, -1]))).toEqual([])
    expect(branchOverlaps(_bifurcation(), new Int32Array([-1, 12]))).toEqual([])
  })

  it('拍動後の位置と濃さで親枝を更新し、元の点列は変えない', () => {
    const tree = _bifurcation()
    const joins = branchOverlaps(tree, new Int32Array([-1, 6]))
    const layer = new VesselLayer(tree.branches, 'iodine', 'coronary', joins)
    try {
      const a = layer.mesh.geometry.getAttribute('iParentA')
      const b = layer.mesh.geometry.getAttribute('iParentB')
      const points = tree.base.slice()
      layer.update(points)
      expect(points).toEqual(tree.base)
      expect(a.getW(12)).toBe(2)
      expect(b.getW(12)).toBe(1)
      expect(b.getW(11)).toBe(0)
      expect(b.getW(15)).toBe(0)
      // 曲がりの両側に内接するよう軸も動かし、半径の減少を半分に抑える。
      points[5 * 6 + 2] = 0.75
      layer.update(points)
      expect(a.getZ(12)).toBeCloseTo(0.375)
      expect(b.getZ(12)).toBeCloseTo(0.375)
      expect(a.getW(12)).toBeCloseTo(1.625)
      points[5 * 6 + 2] = 0
      points[5 * 7 + 3] = 0.5
      layer.update(points)
      expect(a.getZ(12)).toBe(0)
      expect(a.getW(12)).toBeCloseTo(0.5)
      for (let i = 0; i < tree.branches[0]!.count; i++) points[5 * i + 2] = 3
      points[5 * 6 + 4] = 0
      layer.update(points)
      expect(a.getZ(12)).toBe(3)
      expect(b.getW(12)).toBe(0)
    } finally {
      layer.dispose()
    }
  })

  it('曲がった親枝の狭窄部を越えて差し引かず、共通部分が消えたら補正を止める', () => {
    const tree = _bifurcation()
    const joins = branchOverlaps(tree, new Int32Array([-1, 6]))
    const layer = new VesselLayer(tree.branches, 'iodine', 'coronary', joins)
    try {
      const a = layer.mesh.geometry.getAttribute('iParentA')
      const b = layer.mesh.geometry.getAttribute('iParentB')
      const points = tree.base.slice()
      points[5 * 5 + 1] = -0.5
      points[5 * 6 + 1] = 0.75
      points[5 * 6 + 3] = 0.4
      layer.update(points)
      expect(a.getY(12)).toBeCloseTo(0.75)
      expect(a.getW(12)).toBeCloseTo(0.4)
      expect(b.getW(12)).toBe(1)
      points[5 * 6 + 1] = 2.5
      layer.update(points)
      expect(a.getW(12)).toBe(0)
      expect(b.getW(12)).toBe(0)
    } finally {
      layer.dispose()
    }
  })

  it('造影の重なりの圧縮は心カテのシネ撮影で有効にする', () => {
    expect(DEFAULT_PARAMS.iodineCompression).toBe(0)
    expect(CINE_PARAMS.iodineCompression).toBeGreaterThan(0)
  })
})
