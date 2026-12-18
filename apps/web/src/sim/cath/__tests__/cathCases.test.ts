/**
 * 心カテの症例(scenarios/cath/*.yaml): 答えと病変が合っているか・分類にあるか・コアが冠動脈の木を作れるか
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Vector3 } from 'three'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../aortaCore'
import { loadCathCoreSync } from '../core'
import { posedAorta } from '../heartPose'
import { CATH_CATEGORY_BY_CASE } from '../quiz/caseCategories'
import {
  caseAorta,
  caseTree,
  parseCathCase,
  responsibleLesion,
  type CathCaseDoc
} from '../quiz/caseDoc'
import { coronaryOf, injectedSide } from '../quiz/findings'
import {
  buildVesselGeometry,
  lesionPoint,
  pointCoronaries,
  RADIAL,
  segmentLabelPoints
} from '../review/vesselTubes'
import { segmentRuns, vesselSpheres } from '../spike/coronaryLayer'
import { createHeartShape } from '../spike/heartShape'
import { aortaRootSpheres } from '../spike/testAorta'
import { treeFromCore } from '../spike/testTree'
import { allowedDominances, caseVariant, pickVariant, VARIANT_COUNT } from '../quiz/variants'
import { applyExtremes, EXTREME_EVERY } from '../quiz/variantExtremes'
import { bestViews } from '../quiz/bestViews'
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
  it('30 本以上あり、すべて分類にある', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30)
    for (const doc of cases) expect(CATH_CATEGORY_BY_CASE[doc.id], doc.id).toBeDefined()
  })

  it.each(cases.map(doc => [doc.id, doc] as const))('%s: 答えが責任病変と合う', (_, doc) => {
    expect(doc.start.vessel).toBe('lca')
    if (!doc.quiz) {
      expect(doc.lesions).toHaveLength(0)
      return
    }
    const lesion = responsibleLesion(doc)!
    expect(doc.quiz.severity).toBe(lesion.severity_pct)
    expect(doc.quiz.severity_accept).toContain(doc.quiz.severity)
    expect(doc.quiz.accept).toContain(doc.quiz.segment)
    // 診断に区域の番号が入っている(YAML の「 #」はコメントになるので、引用符が要る)
    expect(doc.debrief.diagnosis).toContain(`#${doc.quiz.segment}`)
    // 解説のよく見える角度に、病変の側の造影が入っている(CTO では反対側もあってよい)
    for (const l of doc.lesions)
      expect(doc.debrief.views.some(view => view.vessel === injectedSide(l.segment))).toBe(true)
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
        for (const lesion of doc.lesions) {
          const point = lesionPoint(tree, lesion)!
          // 印は責任病変の区域の点で、その区域の一番太い所より細い(狭窄の芯)
          expect(SEGMENT_LABELS[tree.segments[point.index]!]).toBe(lesion.segment)
          const run = segmentRuns(tree).get(tree.segments[point.index]!)!
          const widest = Math.max(...run.map(i => tree.points[i * POINT_STRIDE + 3]!))
          expect(point.radius).toBeLessThan(widest * 0.75)
          // 点の冠動脈の色分けは、区域の番号と合う
          expect(pointCoronaries(tree)[point.index]).toBe(coronaryOf(lesion.segment))
          expect(segmentLabelPoints(tree).map(mark => mark.label)).toContain(lesion.segment)
        }
        // 管は、2 点以上の枝の点ごとに RADIAL 個の頂点
        const expected = tree.branches.filter(b => b.count >= 2).reduce((n, b) => n + b.count, 0)
        const geometry = buildVesselGeometry(tree)
        expect(geometry.getAttribute('position').count).toBe(expected * RADIAL)
        // 深度と光沢に使う管の表面が外向きか、最初の三角形と頂点法線で確かめる
        const index = geometry.getIndex()!
        const vertex = (i: number) =>
          new Vector3().fromBufferAttribute(geometry.getAttribute('position'), index.getX(i))
        const normal = new Vector3().fromBufferAttribute(
          geometry.getAttribute('normal'),
          index.getX(0)
        )
        const face = vertex(1)
          .sub(vertex(0))
          .cross(vertex(2).sub(vertex(0)))
        expect(face.dot(normal)).toBeGreaterThan(0)
        geometry.dispose()
      } finally {
        aorta.dispose()
      }
    }
  )

  it.each(cases.map(doc => [doc.id, doc] as const))(
    '%s: 冠動脈の走行のパターンは、どれも木が作れ、病変が同じ区域にあり、心臓の影に収まり、形が違う',
    (_, doc) => {
      const tips = new Set<string>()
      for (let k = 0; k < VARIANT_COUNT; k++) {
        const variant = caseVariant(doc, k)
        // 答え・病変・優位の型は変えない
        expect(variant.quiz).toEqual(doc.quiz)
        expect(variant.lesions).toEqual(doc.lesions)
        // 優位の型は、症例に要る区域がどの型にもあるときだけ変わる
        expect(allowedDominances(doc), `${doc.id} #${k}`).toContain(variant.anatomy.dominance)
        const spec = posedAorta(caseAorta(variant), variant.anatomy.heart)
        const aorta = new AortaModel(spec)
        try {
          const tree = aorta.coronaryTree(caseTree(variant))
          for (const lesion of variant.lesions) {
            expect(segmentLabelPoints(tree).some(mark => mark.label === lesion.segment)).toBe(true)
            const point = lesionPoint(tree, lesion)!
            expect(SEGMENT_LABELS[tree.segments[point.index]!], `${doc.id} #${k}`).toBe(
              lesion.segment
            )
          }
          const contain = [...vesselSpheres(treeFromCore(tree)), ...aortaRootSpheres(spec)]
          const shape = createHeartShape(tree.heart.frame, tree.heart.girthMm, contain)
          const outside = contain.filter(sphere => !shape.contains(sphere.center, sphere.radius))
          expect(outside, `${doc.id} #${k}`).toHaveLength(0)
          // パターンの形で選んだよく見える角度: 病変の側の造影で、病変がほとんど短縮しない
          for (const lesion of variant.lesions) {
            const views = bestViews(tree, lesion)
            expect(views.length, `${doc.id} #${k}`).toBeGreaterThanOrEqual(1)
            expect(views[0]!.foreshortening, `${doc.id} #${k}`).toBeGreaterThanOrEqual(0.7)
            expect(views[0]!.vessel).toBe(injectedSide(lesion.segment))
          }
          const lad = tree.branches[tree.names.indexOf('LAD')]!
          const at = (lad.first + lad.count - 1) * POINT_STRIDE
          tips.add([0, 1, 2].map(i => tree.points[at + i]!.toFixed(0)).join(','))
        } finally {
          aorta.dispose()
        }
      }
      // パターンごとに形が違う(前下行枝の先の位置が、ほぼすべて違う)
      expect(tips.size).toBeGreaterThanOrEqual(VARIANT_COUNT - 1)
    }
  )

  it('始めるときのパターンは、範囲の中で、前回と同じものを避ける', () => {
    expect(caseVariant(cases[0]!, 0)).toBe(cases[0])
    for (let previous = 0; previous < VARIANT_COUNT; previous++) {
      for (const r of [0, 0.3, 0.99]) {
        const k = pickVariant(previous, () => r)
        expect(k).not.toBe(previous)
        expect(k).toBeGreaterThanOrEqual(0)
        expect(k).toBeLessThan(VARIANT_COUNT)
      }
    }
  })

  it('30 パターンのうち 6 つは、やや極端な特徴を 2 つ重ねる', () => {
    const doc = cases[0]!
    let extreme = 0
    for (let k = 0; k < VARIANT_COUNT; k++) {
      const anatomy = structuredClone(doc.anatomy)
      const ids = applyExtremes(k, anatomy, {}, () => (k * 0.137) % 1)
      if (k % EXTREME_EVERY === EXTREME_EVERY - 1) {
        extreme++
        expect(new Set(ids).size, `#${k}`).toBe(2)
      } else expect(ids).toHaveLength(0)
    }
    expect(extreme).toBe(6)
  })
})
