/** 心カテクイック判定の始めの 2 方向: どの症例 × パターンでも 2 つ・離れている・病変の側の冠動脈 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCathCoreSync } from '../core'
import { parseCathCase, responsibleLesion, type CathCaseDoc } from '../quiz/caseDoc'
import { quickPairs, QUICK_APART_DEG, quickViews, VESSEL_PAIRS } from '../quiz/caseViews'
import { injectedSide } from '../quiz/findings'
import { caseVariant, VARIANT_COUNT } from '../quiz/variants'
import { clampAngles } from '../quiz/angleControl'
import { mergeViewSummaries, ViewLog } from '../quiz/viewLog'

const DIR = fileURLToPath(new URL('../../../../../../scenarios/cath/', import.meta.url))
const cases: CathCaseDoc[] = readdirSync(DIR)
  .filter(file => file.endsWith('.yaml'))
  .map(file => parseCathCase(JSON.stringify(parse(readFileSync(DIR + file, 'utf8')))))

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

describe('quickViews', () => {
  it.each(cases.map(doc => [doc.id, doc] as const))(
    '%s: 全走行で左右とも30度以上離れた2方向',
    async (_, doc) => {
      for (let k = 0; k < VARIANT_COUNT; k++) {
        const pairs = await quickPairs(caseVariant(doc, k))
        for (const side of ['lca', 'rca'] as const) {
          const [a, b] = pairs[side]
          expect(a.vessel).toBe(side)
          expect(b.vessel).toBe(side)
          const apart =
            Math.abs(a.lao - b.lao) >= QUICK_APART_DEG ||
            Math.abs(a.cranial - b.cranial) >= QUICK_APART_DEG
          expect(apart, `${doc.id} #${k}`).toBe(true)
          for (const view of [a, b])
            expect(clampAngles(view)).toEqual({ lao: view.lao, cranial: view.cranial })
        }
      }
    }
  )

  it('よく見える角度が無くても、病変の側の定番の 2 方向', () => {
    const doc = cases[0]!
    const side = injectedSide(responsibleLesion(doc)!.segment)
    const [a, b] = quickViews(doc, [])
    expect([a.lao, a.cranial]).toEqual([VESSEL_PAIRS[side][0].lao, VESSEL_PAIRS[side][0].cranial])
    expect(a.vessel).toBe(side)
    expect(b.vessel).toBe(side)
  })
})

describe('mergeViewSummaries', () => {
  it('2 つの画面の見た方向を合わせ、近い方向は 1 つに数える', () => {
    const a = new ViewLog()
    const b = new ViewLog()
    a.record('lca', { lao: -30, cranial: -25 }, 0)
    a.record('lca', { lao: -30, cranial: -25 }, 2000)
    b.record('lca', { lao: 50, cranial: 30 }, 0)
    b.record('lca', { lao: 50, cranial: 30 }, 2000)
    b.record('lca', { lao: -25, cranial: -20 }, 2100)
    b.record('lca', { lao: -25, cranial: -20 }, 4000)
    const merged = mergeViewSummaries(a.summary(), b.summary())
    expect(merged.vessels).toEqual(['lca'])
    expect(merged.views.lca).toHaveLength(2)
  })
})
