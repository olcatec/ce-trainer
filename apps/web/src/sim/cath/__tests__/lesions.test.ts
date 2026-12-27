import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AortaModel, InjectionModel, type VesselName } from '../aortaCore'
import { DEFAULT_TREE } from '../coronaryCore'
import { loadCathCoreSync } from '../core'
import { normalizeLesion, NEW_LESION } from '../lab/lesionControls'
import { FEATURE_KIND, type LesionSpec } from '../lesionSpec'
import { createFeatureContrast, stainCurve } from '../spike/lesionLayer'
import { defaultInjection, TEST_AORTA } from '../spike/testAorta'
import {
  fillContrastFrom,
  INLET_STEP_MS,
  LOOP_SECONDS,
  treeFromCore,
  type ContrastSource,
  type TestTree
} from '../spike/testTree'
import { POINT_STRIDE } from '../xray/vesselLayer'

let aorta: AortaModel

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
  aorta = new AortaModel(TEST_AORTA)
})
afterAll(() => aorta.dispose())

const _source = (vessel: VesselName): ContrastSource => {
  const injection = new InjectionModel(defaultInjection(vessel), 70)
  const count = (LOOP_SECONDS * 1000) / INLET_STEP_MS
  const out = {
    inlet: injection.inletCurve(INLET_STEP_MS, count),
    flowTime: injection.flowTimeCurve(INLET_STEP_MS, count)
  }
  injection.dispose()
  return out
}

const _tree = (lesion: Partial<LesionSpec>): TestTree =>
  treeFromCore(aorta.coronaryTree({ ...DEFAULT_TREE, lesions: [{ ...NEW_LESION, ...lesion }] }))

/** 時刻 seconds の、形の種類 kind の点の濃さ(木と形の両方を左の造影で入れる) */
function _feature(tree: TestTree, kind: number, seconds: number): number[] {
  const sources = { lca: _source('lca') }
  const lumen = tree.base.slice()
  fillContrastFrom(tree, sources, seconds, lumen)
  const out = tree.features.points.slice()
  createFeatureContrast(tree)(lumen, sources, seconds, out)
  const values: number[] = []
  for (const f of tree.features.list.filter(f => f.kind === kind))
    for (let i = f.first; i < f.first + f.count; i++) values.push(out[i * POINT_STRIDE + 4]!)
  return values
}

describe('病変の染まり', () => {
  it('流れ去る時定数が長いほど、遅れて染まり、長く残る', () => {
    const inlet = Float32Array.from({ length: 1000 }, (_, i) => (i * 10 < 3000 ? 1 : 0))
    const short = stainCurve(inlet, 10, 500)
    const long = stainCurve(inlet, 10, 2200)
    expect(stainCurve(new Float32Array(2000).fill(1), 10, 500)[1999]).toBeCloseTo(1, 3)
    expect(long[290]!).toBeLessThan(short[290]!)
    // 注入が終わって 3 秒後: 短い方はほぼ消え、長い方は残る
    expect(short[600]!).toBeLessThan(0.01)
    expect(long[600]!).toBeGreaterThan(0.15)
  })
})

describe('病変のまわりの形(コア)', () => {
  it('高度の石灰化は、造影の前から骨の層に写る', () => {
    const tree = _tree({ calcification: 'severe' })
    const shells = tree.features.list.filter(f => f.kind === FEATURE_KIND.calcium)
    expect(shells.length).toBeGreaterThanOrEqual(18)
    expect(_feature(tree, FEATURE_KIND.calcium, 0).every(v => v > 1)).toBe(true)
  })

  it('血栓の欠損は、内腔が染まっている間だけ、内腔の造影剤を引く', () => {
    const tree = _tree({ severity_pct: 50, thrombus: 3 })
    expect(tree.features.list.filter(f => f.kind === FEATURE_KIND.defect)).toHaveLength(1)
    expect(Math.max(..._feature(tree, FEATURE_KIND.defect, 0).map(Math.abs))).toBe(0)
    expect(Math.min(..._feature(tree, FEATURE_KIND.defect, 3))).toBeLessThan(-0.5)
  })

  it('解離の帽子状の染まり(NHLBI C)は、流れ去った後も残る', () => {
    const tree = _tree({ severity_pct: 50, dissection: 'nhlbi_c' })
    const lumenTip = (seconds: number) => {
      const out = tree.base.slice()
      fillContrastFrom(tree, { lca: _source('lca') }, seconds, out)
      return out[tree.branches[0]!.first * POINT_STRIDE + 4]!
    }
    const cap = (seconds: number) => Math.max(..._feature(tree, FEATURE_KIND.stain, seconds))
    const spec = defaultInjection('lca')
    const end = (spec.start_ms + spec.duration_ms) / 1000
    // 注入終了から 2 秒で入口の内腔はほぼ流れ去り、染まりは残る
    expect(lumenTip(end + 2)).toBeLessThan(0.05)
    expect(cap(end + 2)).toBeGreaterThan(0.1)
    expect(cap(end + 2)).toBeLessThan(cap(end))
  })

  it('CTO の先は、反対側の造影だけで遅れて淡く染まる(両側同時の造影)', () => {
    const lesion = normalizeLesion(
      { ...NEW_LESION, severity_pct: 100, kind: 'cto' },
      { kind: 'cto' }
    )
    lesion.cto!.collaterals = [
      { kind: 'septal', donor: '4PD', recipient: '8', werner_cc: 2, rentrop: 3 }
    ]
    const tree = _tree(lesion)
    const lad = tree.branches[0]!
    const tip = lad.first + lad.count - 1
    const at = (sources: Parameters<typeof fillContrastFrom>[1], seconds: number) => {
      const out = tree.base.slice()
      fillContrastFrom(tree, sources, seconds, out)
      return out[tip * POINT_STRIDE + 4]!
    }
    const left = { lca: _source('lca') }
    const both = { lca: _source('lca'), rca: _source('rca') }
    const times = Array.from({ length: LOOP_SECONDS * 2 }, (_, i) => i / 2)
    expect(Math.max(...times.map(s => at(left, s)))).toBe(0)
    const filled = times.map(s => at(both, s))
    expect(filled[2]).toBe(0)
    expect(Math.max(...filled)).toBeGreaterThan(0.1)
    expect(Math.max(...filled)).toBeLessThan(0.6)
    // 側副血行路の管は右の造影で写る
    expect(tree.features.list.some(f => f.kind === FEATURE_KIND.lumen && f.side === 1)).toBe(true)
  })
})
