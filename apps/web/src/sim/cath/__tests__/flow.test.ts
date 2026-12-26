import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AortaModel, InjectionModel, type VesselName } from '../aortaCore'
import { DEFAULT_TREE, type LesionSpec } from '../coronaryCore'
import { loadCathCoreSync } from '../core'
import { defaultInjection, TEST_AORTA } from '../spike/testAorta'
import { contrastSource } from '@/sim/cath/spike/dualInjection'
import {
  contrastReader,
  fillContrast,
  INLET_STEP_MS,
  LOOP_SECONDS,
  treeFromCore
} from '../spike/testTree'
import { POINT_STRIDE } from '../xray/vesselLayer'

let aorta: AortaModel

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
  aorta = new AortaModel(TEST_AORTA)
})
afterAll(() => aorta.dispose())

const _curves = (vessel: VesselName = 'lca') => {
  const injection = new InjectionModel(defaultInjection(vessel), 70)
  const count = (LOOP_SECONDS * 1000) / INLET_STEP_MS
  const out = {
    inlet: injection.inletCurve(INLET_STEP_MS, count),
    flowTime: injection.flowTimeCurve(INLET_STEP_MS, count)
  }
  injection.dispose()
  return out
}

/** 前下行枝の終わりの点が、最初に半分の濃さになる時刻(秒) */
function _distalFillSeconds(lesions: LesionSpec[]): number {
  const tree = treeFromCore(aorta.coronaryTree({ ...DEFAULT_TREE, lesions }))
  const { inlet, flowTime } = _curves()
  const lad = tree.branches[0]!
  const last = (lad.first + lad.count - 1) * POINT_STRIDE + 4
  const out = tree.base.slice()
  for (let s = 0; s < LOOP_SECONDS; s += 0.02) {
    fillContrast(tree, 'lca', inlet, flowTime, s, out)
    if (out[last]! > 0.5 * tree.density[lad.first + lad.count - 1]!) return s
  }
  return Infinity
}

const _lesion = (severity: number): LesionSpec => ({
  segment: '7',
  kind: severity === 100 ? 'acute_occlusion' : 'stenosis',
  position_pct: 50,
  severity_pct: severity,
  length_dmm: 80,
  eccentricity_pct: 0
})

describe('造影剤の流れ(コアの届くまでの時間と、拍動の流れ)', () => {
  it('流れで進む時間は増え続け、拡張期に速く、収縮期に遅く進む', () => {
    const { flowTime } = _curves()
    for (let i = 1; i < flowTime.length; i++)
      expect(flowTime[i]!).toBeGreaterThanOrEqual(flowTime[i - 1]!)
    // 心拍 70: 拍の始まり(収縮期)の 200 ms と、拍の終わり(拡張期)の 200 ms
    const at = (ms: number) => flowTime[Math.round(ms / INLET_STEP_MS)]!
    const systole = at(857 + 250) - at(857 + 50)
    const diastole = at(857 + 750) - at(857 + 550)
    expect(diastole).toBeGreaterThan(systole * 1.3)
    // 1 拍の平均は、実際の時間と同じ
    expect(at(857 * 3) / (857 * 3)).toBeCloseTo(1, 1)
  })

  it.each(['lca', 'rca'] as const)(
    '%s の動脈像だけ濃い時間を延ばし、心筋・静脈に渡す曲線や流れの時間を保つ',
    vessel => {
      const raw = _curves(vessel)
      const { model, source } = contrastSource(defaultInjection(vessel), { heartRateBpm: 70 })
      model.dispose()
      expect(source.inlet).toEqual(raw.inlet)
      expect(source.flowTime).toEqual(raw.flowTime)
      const early = contrastReader(source, 1.5)
      expect(early(0)).toBeGreaterThan(early(350))
      expect(early(350)).toBeGreaterThan(early(700))
      for (const t of [1.5, 1.8, 4.45, 5.2]) {
        const hold = contrastReader(source, t)
        expect(hold(0)).toBeGreaterThan(0.97)
        expect(hold(0)).toBeGreaterThan(contrastReader(raw, t)(0))
        expect(hold(1e9)).toBe(0)
      }
      expect(contrastReader(source, 5.5)(0)).toBeCloseTo(0.5, 1)
      const late = contrastReader(source, 5.8)
      expect(late(0)).toBe(0)
      expect(late(700)).toBeGreaterThan(0.9)
      expect(contrastReader(source, 9.9)(700)).toBe(0)
    }
  )

  it.each(['lca', 'rca'] as const)(
    '%s の既定の注入では、入口から順に染まり、末梢に残る',
    vessel => {
      const source = _curves(vessel)
      const spec = defaultInjection(vessel)
      const end = (spec.start_ms + spec.duration_ms) / 1000
      // 同じ拍動の中で、入口・350 ms 先・700 ms 先の濃さの順が入れ替わる。
      const early = contrastReader(source, 1.9)
      expect(early(0)).toBeGreaterThan(early(350))
      expect(early(350)).toBeGreaterThan(early(700))
      const late = contrastReader(source, end)
      expect(late(0)).toBe(0)
      expect(late(350)).toBeGreaterThan(0.15)
      expect(late(700)).toBeGreaterThan(late(350))
      expect(contrastReader(source, end + 2)(700)).toBeLessThan(0.02)
      expect(contrastReader(source, 1.9)(350)).toBe(early(350))
    }
  )

  it('前下行枝の終わりが入口より遅れて染まり、99 % ではさらに遅れ、100 % では染まらない', () => {
    const inlet = (_curves().inlet.findIndex(v => v > 0.5) * INLET_STEP_MS) / 1000
    const normal = _distalFillSeconds([])
    expect(normal - inlet).toBeGreaterThan(0.7)
    expect(normal - inlet).toBeLessThan(1.7)
    expect(_distalFillSeconds([_lesion(75)])).toBeLessThan(normal + 0.15)
    const delayed = _distalFillSeconds([_lesion(99)])
    expect(delayed).toBeGreaterThan(normal + 0.8)
    expect(delayed).toBeLessThan(LOOP_SECONDS)
    expect(_distalFillSeconds([_lesion(100)])).toBe(Infinity)
  })
})

describe('枝の中での造影剤の混ざり方', () => {
  const source = {
    inlet: Float32Array.from({ length: 1000 }, (_, i) => (i >= 80 && i < 420 ? 1 : 0)),
    flowTime: Float32Array.from({ length: 1000 }, (_, i) => i * INLET_STEP_MS)
  }

  it('入口で先読みせず、末梢は遅れて染まり、注入を止めてから少しずつ薄くなる', () => {
    expect(contrastReader(source, 0.79)(0)).toBe(0)
    expect(contrastReader(source, 0.8)(0)).toBeCloseTo(1)
    expect(contrastReader(source, 0.8)(800)).toBe(0)
    expect(contrastReader(source, 3)(800)).toBeCloseTo(1)
    const stop = contrastReader(source, 4.2)
    expect(stop(0)).toBe(0)
    expect(stop(800)).toBeCloseTo(1)
    const fading = contrastReader(source, 5.1)(800)
    expect(fading).toBeGreaterThan(0.5)
    expect(fading).toBeLessThan(1)
    const tail = contrastReader(source, 5.7)(800)
    expect(tail).toBeGreaterThan(0)
    expect(tail).toBeLessThan(fading)
    expect(contrastReader(source, 6.3)(800)).toBe(0)
  })

  it('流れが遅い枝でも尾を延ばしすぎず、閉塞の先には届かない', () => {
    expect(contrastReader(source, 3.5)(3000)).toBe(0)
    expect(contrastReader(source, 6)(3000)).toBeCloseTo(1)
    expect(contrastReader(source, 8.5)(3000)).toBe(0)
    expect(contrastReader(source, 3)(1e8)).toBe(0)
  })
})
