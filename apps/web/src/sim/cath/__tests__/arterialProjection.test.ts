import { describe, expect, it } from 'vitest'
import { FEATURE_KIND } from '@/sim/cath/lesionSpec'
import { arterialProjection } from '@/sim/cath/spike/arterialProjection'
import { createFeatureContrast } from '@/sim/cath/spike/lesionLayer'
import { fillContrastFrom, type CineTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

function _branch(diameters: number[], side = 0): CineTree {
  const n = diameters.length
  return {
    branches: [{ first: 0, count: n }],
    points: n,
    base: Float32Array.from(diameters.flatMap((d, i) => [i, 0, 0, d / 2, 50])),
    density: new Float32Array(n).fill(1),
    side: new Uint8Array(n).fill(side),
    segments: new Uint8Array(n),
    cross: Float32Array.from(diameters.flatMap(() => [1e9, 0])),
    features: {
      points: new Float32Array(),
      density: new Float32Array(),
      anchor: new Int32Array(),
      list: []
    }
  }
}

const _root = new Int32Array([-1])
const _source = {
  inlet: Float32Array.from({ length: 80 }, (_, k) => (k < 10 || k >= 50 ? 0 : k < 30 ? 0.25 : 1)),
  flowTime: Float32Array.from({ length: 80 }, (_, k) => k * 10)
}

describe('造影柱の厚みに応じた冠動脈の表示', () => {
  it.each([
    { side: 0, targetMm: 1.05 },
    { side: 1, targetMm: 1.45 }
  ])('主要部の濃さを確保し、細い枝では元の濃さをほぼ保つ（側 $side）', ({ side, targetMm }) => {
    const main = arterialProjection(_branch([4], side), _root)
    const fine = arterialProjection(_branch([0.5], side), _root)
    // 十分に造影された幹の等価厚と、小枝の補正量を別々に確認する。
    expect(4 * main.lumen.density[0]!).toBeCloseTo(targetMm, 1)
    expect(fine.lumen.density[0]).toBeGreaterThan(0.98)
    expect(fine.lumen.density[0]).toBeLessThanOrEqual(1)
  })

  it.each([0, 1])('太い近位部を抑え、薄い末梢は残す（側 %i）', side => {
    const tree = _branch([4, 4, 4, 4], side)
    tree.density.set([1, 0.5, 0.05, 0])
    const original = tree.density.slice()
    const { lumen, gain } = arterialProjection(tree, _root)
    expect(gain[0]).toBeLessThan(0.4)
    expect(gain[2]).toBeGreaterThan(0.99)
    expect(lumen.density[0]).toBeGreaterThan(lumen.density[1]!)
    expect(lumen.density[1]).toBeGreaterThan(lumen.density[2]!)
    expect(lumen.density[3]).toBe(0)
    expect(lumen.base).toBe(tree.base)
    expect(tree.density).toEqual(original)
  })

  it('狭窄や閉塞で局所的に径が落ちても、造影を濃く戻さず実際の内径で描く', () => {
    const tree = _branch([4, 4, 2, 0.4, 0, 3, 4])
    const { gain, lumen } = arterialProjection(tree, _root)
    expect(gain.every(v => v === gain[0])).toBe(true)
    expect(lumen.base[2 * POINT_STRIDE + 3]).toBe(1)
    expect(lumen.base[4 * POINT_STRIDE + 3]).toBe(0)
    const stump = arterialProjection(_branch([4, 4, 0.1, 0]), _root)
    expect(stump.gain[2]).toBeLessThan(stump.gain[1]! * 1.05)
  })

  it('コアの分岐と表示用の再分岐では親の係数を引き継ぎ、子の径へ連続的に移る', () => {
    const tree = _branch([4, 4, 1, 1, 1, 1, 0.2, 0.2])
    tree.branches = [
      { first: 0, count: 2 },
      { first: 2, count: 4 },
      { first: 6, count: 2 }
    ]
    tree.terminalOrigins = new Map([[6, 5]])
    const { gain } = arterialProjection(tree, new Int32Array([-1, 1]))
    expect(gain[2]).toBe(gain[1])
    expect(gain[3]).toBeGreaterThan(gain[2]!)
    expect(gain[3]! - gain[2]!).toBeLessThanOrEqual(1 / 25 + 1e-6)
    expect(gain[3]).toBeLessThan(gain[5]!)
    expect(gain[6]).toBe(gain[5])
    expect(gain[7]).toBeGreaterThan(gain[6]!)
  })

  it('順行性・側副血行ともに、未到達・流入・洗い出しの各時刻で同じ比率を保つ', () => {
    const tree = _branch([3, 3])
    tree.density[1] = 0
    tree.cross.set([120, 0.5], 2)
    const { lumen, gain } = arterialProjection(tree, _root)
    const sources = { lca: _source, rca: _source }
    const raw = tree.base.slice()
    const after = tree.base.slice()
    for (const t of [0, 0.15, 0.2, 0.33, 0.5, 0.6, 0.79]) {
      fillContrastFrom(tree, sources, t, raw)
      fillContrastFrom(lumen, sources, t, after)
      for (const i of [0, 1]) {
        const index = i * POINT_STRIDE + 4
        expect(after[index]).toBeCloseTo(raw[index]! * gain[i]!, 6)
      }
    }
    expect(tree.cross[3]).toBe(0.5)
    expect(lumen.cross[2]).toBe(120)
    expect(lumen.density[1]).toBe(0)
  })

  it('欠損を二重に弱めず、停滞や染まりも内腔と揃え、石灰化と独立した側副路は保つ', () => {
    const tree = _branch([4])
    const kinds = [
      FEATURE_KIND.defect,
      FEATURE_KIND.stagnant,
      FEATURE_KIND.stain,
      FEATURE_KIND.lumen,
      FEATURE_KIND.calcium,
      FEATURE_KIND.lumen
    ]
    tree.features = {
      points: new Float32Array(kinds.length * POINT_STRIDE),
      density: new Float32Array(kinds.length).fill(0.5),
      anchor: Int32Array.from([0, 0, 0, 0, -1, -1]),
      list: kinds.map((kind, first) => ({ kind, first, count: 1, washoutMs: 80, side: 0 }))
    }
    const { lumen, gain } = arterialProjection(tree, _root)
    const raw = tree.features.points.slice()
    const after = raw.slice()
    // 0.5 秒の注入終了後、0.05 秒の到達遅れと流れの分散を過ぎた所で停滞を確かめる。
    for (const t of [0.4, 0.68]) {
      const sources = { lca: _source }
      const beforePoints = tree.base.slice()
      const afterPoints = tree.base.slice()
      fillContrastFrom(tree, sources, t, beforePoints)
      fillContrastFrom(lumen, sources, t, afterPoints)
      createFeatureContrast(tree)(beforePoints, sources, t, raw)
      createFeatureContrast(tree, gain)(afterPoints, sources, t, after)
      for (const i of kinds.keys()) {
        const j = i * POINT_STRIDE + 4
        expect(after[j]).toBeCloseTo(raw[j]! * (i < 4 ? gain[0]! : 1), 6)
      }
      if (t === 0.4) expect(after[4]).toBeLessThan(0)
      else expect(after[POINT_STRIDE + 4]).toBeGreaterThan(0)
    }
  })
})
