import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '@/sim/cath/aortaCore'
import { loadCathCoreSync } from '@/sim/cath/core'
import { SEGMENT_LABELS, type LesionSpec } from '@/sim/cath/coronaryCore'
import { exploreAnatomy, exploreDoc, INITIAL_VIEW, newLesion } from '@/sim/cath/explore/state'
import { posedAorta } from '@/sim/cath/heartPose'
import { caseAorta, caseTree } from '@/sim/cath/quiz/caseDoc'
import { prepareArteries } from '@/sim/cath/spike/cineArteries'
import { aortaRootSpheres } from '@/sim/cath/spike/testAorta'
import { segmentRuns, type CineTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

function _build(seed: number, ...lesions: LesionSpec[]) {
  const doc = exploreDoc(seed, exploreAnatomy(seed, 'auto'), lesions, INITIAL_VIEW)
  const spec = caseTree(doc)
  const aorta = posedAorta(caseAorta(doc), doc.anatomy.heart)
  const model = new AortaModel(aorta)
  try {
    return prepareArteries(model.coronaryTree(spec), spec, aortaRootSpheres(aorta)).cine
  } finally {
    model.dispose()
  }
}

function _branches(cine: CineTree, label: string) {
  const result = new Map<number, Float32Array>()
  for (const { first, count } of cine.branches) {
    const origin = cine.terminalOrigins?.get(first)
    if (origin === undefined || SEGMENT_LABELS[cine.segments[origin]!] !== label) continue
    const points = cine.base.subarray(first * POINT_STRIDE, (first + count) * POINT_STRIDE)
    result.set(
      origin,
      points.filter((_, i) => i % POINT_STRIDE < 3)
    )
  }
  return result
}

describe('病変の追加と末梢枝の走行', () => {
  it.each([75, 99, 100])('走行16の #8 に %i％の狭窄を置いても離れた2本を保つ', severity => {
    const before = _branches(_build(16), '8')
    expect(before.size).toBe(2)
    const after = _build(16, {
      ...newLesion('8', 10),
      kind: severity === 100 ? 'acute_occlusion' : 'stenosis',
      severity_pct: severity,
      eccentricity_pct: 80
    })
    expect(_branches(after, '8')).toEqual(before)
    for (const [first, origin] of after.terminalOrigins!) {
      if (!before.has(origin)) continue
      const arrival = after.base[first * POINT_STRIDE + 4]!
      expect(arrival).toBe(after.base[origin * POINT_STRIDE + 4])
      expect(arrival >= 1e8).toBe(severity === 100)
    }
  })

  it('起始に病変を重ねた枝だけを外し、解除すると元の走行に戻る', () => {
    const plain = _build(16)
    const branches = _branches(plain, '8')
    const run = segmentRuns(plain).get(SEGMENT_LABELS.indexOf('8'))!
    for (const origin of branches.keys()) {
      const pct = (100 * run.indexOf(origin)) / (run.length - 1)
      const placed = _build(16, newLesion('8', pct))
      const kept = new Map(branches)
      kept.delete(origin)
      expect(_branches(placed, '8')).toEqual(kept)
      // 先に作った枝を外すと、残る枝の再分岐の点番号も詰め直される。
      for (const [first, parent] of placed.terminalOrigins!) {
        expect(parent).toBeLessThan(first)
        const a = first * POINT_STRIDE
        const b = parent * POINT_STRIDE
        expect(placed.base.slice(a, a + 3)).toEqual(placed.base.slice(b, b + 3))
      }
    }
    expect(_branches(_build(16), '8')).toEqual(branches)
  })

  it('解離が末端まで広がる場合は、その先に枝を足さない', () => {
    const tree = _build(16, { ...newLesion('8', 10), dissection: 'scad2b' })
    expect(_branches(tree, '8').size).toBe(0)
  })
})
