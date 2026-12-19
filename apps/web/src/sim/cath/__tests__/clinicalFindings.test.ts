import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '@/sim/cath/aortaCore'
import { loadCathCoreSync } from '@/sim/cath/core'
import { SEGMENT_LABELS } from '@/sim/cath/coronaryCore'
import { posedAorta } from '@/sim/cath/heartPose'
import { FEATURE_KIND } from '@/sim/cath/lesionSpec'
import { caseAorta, caseRhythm, caseTree, parseCathCase } from '@/sim/cath/quiz/caseDoc'
import { quickPairs } from '@/sim/cath/quiz/caseViews'
import { caseVariant, VARIANT_COUNT } from '@/sim/cath/quiz/variants'
import { viewFraming } from '@/sim/cath/quiz/viewFraming'
import { lesionPoint } from '@/sim/cath/review/vesselTubes'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  loadCathCoreSync(
    readFileSync(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  )
})

function _case(id: number) {
  const url = new URL(
    '../../../../../../scenarios/cath/ca-' + String(id).padStart(3, '0') + '.yaml',
    import.meta.url
  )
  return parseCathCase(JSON.stringify(parse(readFileSync(url, 'utf8'))))
}

function _generate(base: ReturnType<typeof _case>, k: number) {
  const doc = caseVariant(base, k)
  const model = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
  try {
    return { tree: model.coronaryTree(caseTree(doc)), doc }
  } finally {
    model.dispose()
  }
}

describe('造影で区域を決める目印と病変の位置', () => {
  it.each([2, 11, 30])('ca-%i の全走行で右室枝と鋭縁枝を目印に病変をたどれる', id => {
    const base = _case(id)
    for (let k = 0; k < VARIANT_COUNT; k++) {
      const { tree, doc } = _generate(base, k)
      const origin = (name: string) => tree.branchOrigins[tree.names.indexOf(name)]!
      const rv = origin('RV')
      const am = origin('AM')
      const at = lesionPoint(tree, doc.lesions[0]!)!.index
      const labels = [rv, rv + 1, am, am + 1].map(i => SEGMENT_LABELS[tree.segments[i]!])
      expect(labels).toEqual(['1', '2', '2', '3'])
      if (id === 2) {
        expect(at).toBeGreaterThan(rv)
        expect(at).toBeLessThan(am)
      } else expect(at).toBeGreaterThan(am)
    }
  })

  it('ca-005 の走行4で鋭縁の幹が折り返さず、閉塞より先の枝に順行性の造影を足さない', () => {
    const { tree } = _generate(_case(5), 4)
    const am = tree.names.indexOf('AM')
    const at = tree.branchOrigins[am]!
    const delta = [0, 1, 2].map(
      d => tree.points[(at + 7) * POINT_STRIDE + d]! - tree.points[at * POINT_STRIDE + d]!
    )
    expect(Math.hypot(...delta)).toBeGreaterThan(5)
    for (const name of ['RV', 'AM']) {
      const { first } = tree.branches[tree.names.indexOf(name)]!
      expect(tree.points[first * POINT_STRIDE + 4]).toBeGreaterThanOrEqual(1e8)
    }
  })

  it.each([
    [3, 20],
    [30, 22]
  ])('ca-%i の走行%iで #13 の狭窄部から出る後側壁枝が内腔につながる', (id, k) => {
    const { tree } = _generate(_case(id), k)
    const cp = tree.names.indexOf('CP')
    const at = tree.branchOrigins[cp]!
    const { first } = tree.branches[cp]!
    const delta = [0, 1, 2].map(
      d => tree.points[first * POINT_STRIDE + d]! - tree.points[at * POINT_STRIDE + d]!
    )
    expect(Math.hypot(...delta)).toBeLessThanOrEqual(tree.points[at * POINT_STRIDE + 3]!)
  })

  it.each([12, 18, 21, 27, 28])('ca-0%i の全走行で、分岐・病変・3Dの印が一致する', id => {
    const base = _case(id)
    for (let k = 0; k < VARIANT_COUNT; k++) {
      const { tree, doc } = _generate(base, k)
      const origin = (name: string) => tree.branchOrigins[tree.names.indexOf(name)]!
      const label = (i: number) => SEGMENT_LABELS[tree.segments[i]!]
      const lesion = doc.lesions[0]!
      const at = lesionPoint(tree, lesion)!.index
      if (lesion.segment === '7') {
        expect(at).toBeGreaterThan(origin('S1'))
        expect(at).toBeLessThan(origin('D2'))
        expect(label(origin('S1'))).toBe('6')
        expect(label(origin('D2') + 1)).toBe('8')
        if (id === 27) expect(label(origin('D1'))).toBe('6')
        if (id === 21) {
          const closed = tree.points.findIndex((r, i) => i % POINT_STRIDE === 3 && r === 0)
          const first = Math.floor(closed / POINT_STRIDE)
          expect(first).toBeGreaterThan(origin('S1'))
          expect(first).toBeLessThanOrEqual(at)
          expect(tree.points[origin('D2') * POINT_STRIDE + 4]).toBeGreaterThanOrEqual(1e8)
        }
      } else if (id === 28) {
        expect(at).toBeLessThan(origin('M1'))
        expect(label(origin('M1') + 1)).toBe('13')
      } else {
        const cp = tree.branches[tree.names.indexOf('CP')]!
        expect(at).toBeGreaterThanOrEqual(cp.first)
        expect(at).toBeLessThan(cp.first + cp.count)
      }
    }
  })

  it.each([
    // 下壁の分担を連動させた後は、走行1で頭側30°の寝台移動が比較部にかかる。
    [23, 1, 0, 30],
    [29, 7, -30, 30]
  ] as const)(
    'ca-0%i の走行 %i で寝台移動後も比較できる角度を選ぶ',
    async (id, k, lao, cranial) => {
      const { tree, doc } = _generate(_case(id), k)
      const at = lesionPoint(tree, doc.lesions[0]!)!.index
      const penalty = viewFraming(tree, [at - 5, at, at + 5], caseRhythm(doc))
      expect(penalty({ lao, cranial })).toBeGreaterThan(0)
      for (const view of (await quickPairs(doc)).lca) expect(penalty(view)).toBe(0)
    }
  )
})

describe('新しい陽性例で描画する形と流れ', () => {
  it.each([
    [31, FEATURE_KIND.calcium],
    [32, FEATURE_KIND.defect],
    [33, FEATURE_KIND.stain],
    [34, FEATURE_KIND.lumen],
    [35, FEATURE_KIND.lumen]
  ] as const)('ca-0%i の全走行で造影所見が生成される', (id, kind) => {
    const base = _case(id)
    for (let k = 0; k < VARIANT_COUNT; k++) {
      const { tree } = _generate(base, k)
      expect(tree.features.list.some(f => f.kind === kind && f.count >= 2)).toBe(true)
      if (id === 35) {
        const pd = tree.branches[tree.names.indexOf('RD')]!
        const middle = pd.first + Math.floor(pd.count / 2)
        expect(tree.cross[2 * middle + 1]).toBeGreaterThan(0)
        expect(tree.points[POINT_STRIDE * middle + 4]).toBeGreaterThanOrEqual(1e8)
      }
    }
  })
})
