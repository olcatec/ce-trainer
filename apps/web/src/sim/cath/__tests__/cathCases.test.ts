/**
 * 心カテの症例(scenarios/cath/*.yaml): 答えと病変が合っているか・分類にあるか・コアが冠動脈の木を作れるか
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../aortaCore'
import { loadCathCoreSync } from '../core'
import { posedAorta } from '../heartPose'
import { CATH_CATEGORY_BY_CASE } from '../quiz/caseCategories'
import { caseTree, parseCathCase, responsibleLesion, type CathCaseDoc } from '../quiz/caseDoc'
import { coronaryOf, injectedSide } from '../quiz/findings'
import {
  buildVesselGeometry,
  lesionPoint,
  pointCoronaries,
  RADIAL,
  segmentLabelPoints
} from '../review/vesselTubes'
import { segmentRuns } from '../spike/coronaryLayer'
import { POINT_STRIDE } from '../xray/vesselLayer'
import { SEGMENT_LABELS } from '../coronaryCore'
import { TEST_AORTA } from '../spike/testAorta'

const DIR = fileURLToPath(new URL('../../../../../../scenarios/cath/', import.meta.url))
const cases: CathCaseDoc[] = readdirSync(DIR)
  .filter(file => file.endsWith('.yaml'))
  .map(file => parseCathCase(JSON.stringify(parse(readFileSync(DIR + file, 'utf8')))))

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

describe('心カテの症例', () => {
  it('8 本以上あり、すべて分類にある', () => {
    expect(cases.length).toBeGreaterThanOrEqual(8)
    for (const doc of cases) expect(CATH_CATEGORY_BY_CASE[doc.id], doc.id).toBeDefined()
  })

  it.each(cases.map(doc => [doc.id, doc] as const))('%s: 答えが責任病変と合う', (_, doc) => {
    const lesion = responsibleLesion(doc)!
    expect(doc.quiz.severity).toBe(lesion.severity_pct)
    expect(doc.quiz.severity_accept).toContain(doc.quiz.severity)
    expect(doc.quiz.accept).toContain(doc.quiz.segment)
    // 診断に区域の番号が入っている(YAML の「 #」はコメントになるので、引用符が要る)
    expect(doc.debrief.diagnosis).toContain(`#${doc.quiz.segment}`)
    // 始めは左冠動脈(病変の側から始めると、答えの手がかりになる)
    expect(doc.start.vessel).toBe('lca')
    // 解説のよく見える角度に、病変の側の造影が入っている(CTO では反対側もあってよい)
    expect(doc.debrief.views.some(view => view.vessel === injectedSide(doc.quiz.segment))).toBe(
      true
    )
  })

  it.each(cases.map(doc => [doc.id, doc] as const))('%s: コアが冠動脈の木を作れる', (_, doc) => {
    const aorta = new AortaModel(posedAorta(TEST_AORTA, doc.anatomy.heart))
    try {
      const tree = aorta.coronaryTree(caseTree(doc))
      expect(tree.points.length).toBeGreaterThan(0)
      expect(tree.wall.segments).toHaveLength(17)
    } finally {
      aorta.dispose()
    }
  })

  it.each(cases.map(doc => [doc.id, doc] as const))(
    '%s: 結果の 3D に責任病変の印と管を作れる',
    (_, doc) => {
      const aorta = new AortaModel(posedAorta(TEST_AORTA, doc.anatomy.heart))
      try {
        const tree = aorta.coronaryTree(caseTree(doc))
        const lesion = responsibleLesion(doc)!
        const point = lesionPoint(tree, lesion)!
        // 印は責任病変の区域の点で、その区域の一番太い所より細い(狭窄の芯)
        expect(SEGMENT_LABELS[tree.segments[point.index]!]).toBe(lesion.segment)
        const run = segmentRuns(tree).get(tree.segments[point.index]!)!
        const widest = Math.max(...run.map(i => tree.points[i * POINT_STRIDE + 3]!))
        expect(point.radius).toBeLessThan(widest * 0.75)
        // 点の冠動脈の色分けは、区域の番号と合う
        expect(pointCoronaries(tree)[point.index]).toBe(coronaryOf(lesion.segment))
        // 管は、2 点以上の枝の点ごとに RADIAL 個の頂点
        const expected = tree.branches.filter(b => b.count >= 2).reduce((n, b) => n + b.count, 0)
        const geometry = buildVesselGeometry(tree)
        expect(geometry.getAttribute('position').count).toBe(expected * RADIAL)
        expect(segmentLabelPoints(tree).map(mark => mark.label)).toContain(lesion.segment)
        geometry.dispose()
      } finally {
        aorta.dispose()
      }
    }
  )
})
