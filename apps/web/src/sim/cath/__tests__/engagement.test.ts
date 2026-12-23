import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  AortaModel,
  InjectionModel,
  type Approach,
  type CatheterKind,
  type CatheterSpec,
  type VesselName
} from '../aortaCore'
import { loadCathCoreSync } from '../core'
import { DEFAULT_CATHETER, defaultInjection, TEST_AORTA } from '../spike/testAorta'
import { DEFAULT_TREE } from '../coronaryCore'
import { fillContrast, INLET_STEP_MS, LOOP_SECONDS, treeFromCore } from '../spike/testTree'
import { POINT_STRIDE } from '../xray/vesselLayer'

const _file = (path: string) => fileURLToPath(new URL(path, import.meta.url))
let aorta: AortaModel

beforeAll(() => {
  loadCathCoreSync(readFileSync(_file('../../../wasm/sim-cath/sim_cath_bg.wasm')))
  aorta = new AortaModel(TEST_AORTA)
})
afterAll(() => aorta.dispose())

const _distance = (a: ArrayLike<number>, b: ArrayLike<number>, at = 0) =>
  Math.hypot(a[at]! - b[0]!, a[at + 1]! - b[1]!, a[at + 2]! - b[2]!)
const _dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
const _ostia = () => ({ lca: aorta.ostium('lca'), rca: aorta.ostium('rca') })
const _tree = () => treeFromCore(aorta.coronaryTree(DEFAULT_TREE))
const _inlet = (vessel: VesselName) => {
  const injection = new InjectionModel(defaultInjection(vessel), 70)
  const count = (LOOP_SECONDS * 1000) / INLET_STEP_MS
  const curves = {
    inlet: injection.inletCurve(INLET_STEP_MS, count),
    flowTime: injection.flowTimeCurve(INLET_STEP_MS, count)
  }
  injection.dispose()
  return curves
}

describe('測定用の仮の大動脈', () => {
  it('コアのテストの値(fixtures/aorta.json)と同じ', () => {
    const fixture = _file('../../../../../../crates/sim-cath/tests/fixtures/aorta.json')
    expect(TEST_AORTA).toEqual(JSON.parse(readFileSync(fixture, 'utf8')))
  })

  it('入口部は左右に約 123° 開き、右は前、左は患者の左を向く', () => {
    const { lca, rca } = _ostia()
    const between = (Math.acos(_dot(lca.outward, rca.outward)) * 180) / Math.PI
    expect(between).toBeCloseTo(123, 1)
    expect(rca.outward[1]).toBeLessThan(-0.8)
    expect(lca.outward[0]).toBeGreaterThan(0.6)
  })
})

describe('カテーテルの道筋', () => {
  const combos: [CatheterKind, VesselName][] = [
    ['jl', 'lca'],
    ['il', 'lca'],
    ['il', 'rca'],
    ['jr', 'rca']
  ]
  const approaches: Approach[] = ['femoral', 'right_arm', 'left_arm']

  it('どの組み合わせでも、先は入口部の中(深さ 2.5 mm)で終わり、入口部の向きにほぼ沿う', () => {
    for (const [kind, vessel] of combos) {
      for (const approach of approaches) {
        const spec: CatheterSpec = { ...DEFAULT_CATHETER, kind, vessel, approach }
        const shape = aorta.catheter(spec)
        const ostium = aorta.ostium(vessel)
        const target = ostium.position.map((v, k) => v + ostium.outward[k]! * 2.5)
        expect(_distance(shape.points, target, shape.points.length - 3)).toBeLessThan(0.3)
        expect(shape.vessel).toBe(vessel)
        expect(_dot(shape.tipDirection, ostium.outward)).toBeGreaterThan(0.85)
        expect(shape.radiusMm).toBeCloseTo(5 / 6, 5)
        // JR だけ、対側の壁の支えが無い
        expect(shape.contact === null).toBe(kind === 'jr')
      }
    }
  })

  it('JL は右に、JR は左にかけられない。IL は左右のどちらにもかかる', () => {
    expect(() => aorta.catheter({ ...DEFAULT_CATHETER, kind: 'jl', vessel: 'rca' })).toThrow()
    expect(() => aorta.catheter({ ...DEFAULT_CATHETER, kind: 'jr', vessel: 'lca' })).toThrow()
    expect(aorta.catheter({ ...DEFAULT_CATHETER, kind: 'il', vessel: 'rca' }).vessel).toBe('rca')
  })

  it('腕と対側の壁の角度は、IL(右腕)> JL(大腿)> JL(右腕)', () => {
    const angle = (kind: CatheterKind, approach: Approach, size: number) =>
      aorta.catheter({ ...DEFAULT_CATHETER, kind, approach, size }).contactAngleDeg!
    const il = angle('il', 'right_arm', 3.5)
    const femoral = angle('jl', 'femoral', 4)
    const rightArm = angle('jl', 'right_arm', 4)
    expect(il).toBeGreaterThan(femoral + 8)
    expect(femoral).toBeGreaterThan(rightArm + 15)
  })
})

describe('冠動脈の木(コア)を描く形にしたもの', () => {
  it('点の数は見込み(小枝を入れて 3,000 点まで)に収まり、値はすべて有限。左右の本幹は入口部から始まり、なめらかにつながる', () => {
    const ostia = _ostia()
    const tree = _tree()
    expect(tree.points).toBeGreaterThan(700)
    expect(tree.points).toBeLessThan(3000)
    expect(tree.branches.reduce((sum, branch) => sum + branch.count, 0)).toBe(tree.points)
    expect(tree.base.every(Number.isFinite)).toBe(true)
    expect(tree.side.length).toBe(tree.points)
    expect(
      _distance(tree.base, ostia.lca.position, tree.branches[0]!.first * POINT_STRIDE)
    ).toBeLessThan(1e-4)
    expect(
      _distance(tree.base, ostia.rca.position, tree.branches[2]!.first * POINT_STRIDE)
    ).toBeLessThan(1e-4)
    // つなぎ目で折れない(隣り合う点の間は 2 mm 以内)
    for (const branch of [tree.branches[0]!, tree.branches[2]!]) {
      for (let i = branch.first + 1; i < branch.first + branch.count; i++) {
        const here = tree.base.subarray(i * POINT_STRIDE, i * POINT_STRIDE + 3)
        expect(_distance(tree.base, here, (i - 1) * POINT_STRIDE)).toBeLessThan(2)
      }
    }
  })

  it('造影剤は入口部から先へ進む(同じ時刻に、近位が先に染まる)', () => {
    const tree = _tree()
    const out = tree.base.slice()
    const lad = tree.branches[0]!
    const at = (index: number) => out[index * POINT_STRIDE + 4]!
    fillContrast(tree, 'lca', _inlet('lca').inlet, _inlet('lca').flowTime, 1.1, out)
    expect(at(lad.first + 5)).toBeGreaterThan(at(lad.first + lad.count - 5))
    fillContrast(tree, 'lca', _inlet('lca').inlet, _inlet('lca').flowTime, 0.2, out)
    expect(at(lad.first + 5)).toBe(0)
  })

  it('造影されるのは、カテーテルをかけた側の冠動脈だけ', () => {
    const tree = _tree()
    const out = tree.base.slice()
    const total = (side: number) => {
      let sum = 0
      for (let i = 0; i < tree.points; i++)
        if (tree.side[i] === side) sum += out[i * POINT_STRIDE + 4]!
      return sum
    }
    fillContrast(tree, 'lca', _inlet('lca').inlet, _inlet('lca').flowTime, 3, out)
    expect(total(0)).toBeGreaterThan(100)
    expect(total(1)).toBe(0)
    fillContrast(tree, 'rca', _inlet('rca').inlet, _inlet('rca').flowTime, 3, out)
    expect(total(0)).toBe(0)
    expect(total(1)).toBeGreaterThan(50)
  })
})

describe('注入と、カスプへの逆流', () => {
  it('注入の前は何も無く、注入の間に洞に溜まり、止めると数拍で消える', () => {
    const spec = defaultInjection('lca')
    const endMs = spec.start_ms + spec.duration_ms
    const injection = new InjectionModel(spec, 70)
    const before = injection.state(500)
    expect(before.pool).toBe(0)
    expect(before.inlet).toBe(0)
    let peak = 0
    for (let ms = spec.start_ms; ms <= endMs; ms += 20)
      peak = Math.max(peak, injection.state(ms).pool)
    expect(peak).toBeGreaterThan(0.03)
    expect(peak).toBeLessThanOrEqual(1)
    expect(injection.state(endMs + 3 * 857).pool).toBeLessThan(peak * 0.1)
    // カテーテルの内腔には残る
    expect(injection.state(endMs + 2300).catheter).toBe(1)
    injection.dispose()
  })

  it('右は左より多くあふれる(拡張期にもあふれる)', () => {
    const left = new InjectionModel(defaultInjection('lca'), 70)
    const right = new InjectionModel(defaultInjection('rca'), 70)
    // 手押しのピーク付近、4 拍目の拡張期
    const ms = 4 * 857 - 200
    expect(left.state(ms).refluxUlS).toBe(0)
    expect(right.state(ms).refluxUlS).toBeGreaterThan(0)
    expect(left.state(ms).inlet).toBeCloseTo(0.9, 1)
    left.dispose()
    right.dispose()
  })
})
