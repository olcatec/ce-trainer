/**
 * 「冠動脈を作って学ぶ」の病変の種類: どの区域・優位の型でも作れて、種類を見分けられ、ランダムの値が幅の中で、
 * コアに渡しても木が壊れない
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../../aortaCore'
import type { Dominance } from '../../coronaryCore'
import { loadCathCoreSync } from '../../core'
import { posedAorta } from '../../heartPose'
import { caseAorta, caseTree } from '../../quiz/caseDoc'
import { SEGMENT_GROUPS } from '../../quiz/findings'
import { buildLesion, LESION_PRESETS, presetOf } from '../lesionCatalog'
import { exploreAnatomy, exploreDoc, fitLesions, presentSegments, setLesion } from '../state'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

const SEGMENTS = SEGMENT_GROUPS.flatMap(group => group.segments)
const DOMINANCES: Dominance[] = ['right', 'balanced', 'left']

/** 決まった並びの乱数(テストを毎回同じにする) */
function sequence(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 16807) % 2147483647
    return x / 2147483647
  }
}

describe('病変の種類', () => {
  it('id は重ならない', () => {
    const ids = LESION_PRESETS.map(preset => preset.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('どの区域・優位の型でも作れ、作った病変から種類が分かる。ランダムの値は幅の中', () => {
    const random = sequence(7)
    for (const preset of LESION_PRESETS)
      for (const segment of SEGMENTS)
        for (const dominance of DOMINANCES) {
          const lesion = buildLesion(preset, segment, dominance, random)
          expect(lesion.segment).toBe(segment)
          expect(presetOf(lesion)?.id).toBe(preset.id)
          expect(lesion.position_pct).toBeGreaterThanOrEqual(20)
          expect(lesion.position_pct).toBeLessThanOrEqual(80)
          expect(lesion.length_dmm).toBeGreaterThanOrEqual(preset.length[0])
          expect(lesion.length_dmm).toBeLessThanOrEqual(preset.length[1])
          expect(lesion.eccentricity_pct).toBeLessThanOrEqual(preset.eccentricity)
          if (preset.core.cto?.collaterals.length)
            expect(lesion.cto?.collaterals[0]?.donor).toMatch(/^\d/)
        }
  })

  it('1 つの区域に 1 つ(同じ区域は置き換える)', () => {
    const lesions = [buildLesion(LESION_PRESETS[0]!, '7', 'right')]
    const at = setLesion(lesions, buildLesion(LESION_PRESETS.at(-1)!, '7', 'right'))
    expect(at).toBe(0)
    expect(lesions).toHaveLength(1)
    expect(lesions[0]!.kind).toBe('cto')
    expect(setLesion(lesions, buildLesion(LESION_PRESETS[0]!, '1', 'right'))).toBe(1)
  })

  it('全部の区域に置いても、種類ごとにコアの木が壊れない', () => {
    const random = sequence(11)
    for (const dominance of DOMINANCES) {
      const anatomy = exploreAnatomy(4242, dominance)
      LESION_PRESETS.forEach((preset, n) => {
        // 種類ごとに、全部の区域へその種類を置く(1 区域 1 つ)
        const lesions = SEGMENTS.map(segment => buildLesion(preset, segment, dominance, random))
        const plain = exploreDoc(n, anatomy, [], { angles: { lao: 0, cranial: 0 }, vessel: 'lca' })
        const model = new AortaModel(posedAorta(caseAorta(plain), plain.anatomy.heart))
        try {
          const present = presentSegments(model.coronaryTree(caseTree(plain)).segments)
          const { active } = fitLesions(lesions, present, dominance)
          const doc = exploreDoc(n, anatomy, active, {
            angles: { lao: 0, cranial: 0 },
            vessel: 'lca'
          })
          const tree = model.coronaryTree(caseTree(doc))
          expect(tree.points.length).toBeGreaterThan(0)
          expect(tree.points.every(Number.isFinite), `${preset.id} ${dominance}`).toBe(true)
        } finally {
          model.dispose()
        }
      })
    }
  }, 120_000)
})
