/**
 * 「バーチャル冠動脈」: 種からの走行・優位の型・病変の外し/戻し・リンクの往復・押した位置に病変ができるか
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../../aortaCore'
import type { CoronaryTree } from '../../coronaryCore'
import { loadCathCoreSync } from '../../core'
import { posedAorta } from '../../heartPose'
import type { LesionSpec } from '../../lesionSpec'
import { caseAorta, caseTree, type CathCaseDoc } from '../../quiz/caseDoc'
import { lesionPoint, segmentPositions } from '../../review/vesselTubes'
import { decodeState, encodeState, sanitizeLesion } from '../shareUrl'
import {
  exploreAnatomy,
  exploreDoc,
  fitLesions,
  MAX_LESIONS,
  newLesion,
  presentSegments,
  type ExploreState
} from '../state'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

const VIEW = { angles: { lao: -30, cranial: -25 }, vessel: 'lca' } as const

function build(doc: CathCaseDoc): CoronaryTree {
  const model = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
  try {
    return model.coronaryTree(caseTree(doc))
  } finally {
    model.dispose()
  }
}

function treeOf(seed: number, lesions: LesionSpec[] = [], dominance = 'auto' as const) {
  return build(exploreDoc(seed, exploreAnatomy(seed, dominance), lesions, VIEW))
}

describe('種からの走行', () => {
  it('同じ種・選び方なら同じ形、種が違えば違う形', () => {
    expect(exploreAnatomy(123, 'auto')).toEqual(exploreAnatomy(123, 'auto'))
    expect(exploreAnatomy(123, 'auto')).not.toEqual(exploreAnatomy(124, 'auto'))
  })

  it('優位の型を固定すると、どの種でもその型。自動なら 3 つとも出る', () => {
    const drawn = new Set<string>()
    for (let seed = 1; seed <= 200; seed++) {
      expect(exploreAnatomy(seed, 'left').anatomy.dominance).toBe('left')
      expect(exploreAnatomy(seed, 'balanced').anatomy.dominance).toBe('balanced')
      drawn.add(exploreAnatomy(seed, 'auto').anatomy.dominance)
    }
    expect([...drawn].sort()).toEqual(['balanced', 'left', 'right'])
  })

  it('短い後下行枝を LAD の回り込みで補い、右優位で後側壁枝が0〜3本に分かれる', () => {
    const counts = new Set<number>()
    let short = 0
    for (let seed = 1; seed <= 300; seed++) {
      const { anatomy } = exploreAnatomy(seed, 'auto')
      if (anatomy.pd_reach_pct! <= 32) {
        short++
        expect(anatomy.lad_reach_pct).toBeGreaterThanOrEqual(84)
      }
      if (anatomy.dominance === 'right') counts.add(anatomy.posterolaterals!)
    }
    expect(short).toBeGreaterThan(0)
    expect([...counts].sort()).toEqual([0, 1, 2, 3])
  })

  it('どの種でもコアが木を作れる', () => {
    for (const seed of [1, 4, 9, 77, 500, 999_999]) {
      const tree = treeOf(seed)
      expect(tree.points.length).toBeGreaterThan(0)
      expect(presentSegments(tree.segments).has('6')).toBe(true)
    }
  })
})

describe('病変を走行に合わせる', () => {
  it('いまの走行に無い区域の病変は外し、ある走行に戻すと戻る', () => {
    const pd = newLesion('4PD', 50)
    const lad = newLesion('7', 40)
    const right = presentSegments(treeOf(10, [], 'right' as never).segments)
    const left = presentSegments(
      build(exploreDoc(10, exploreAnatomy(10, 'left'), [], VIEW)).segments
    )
    expect(right.has('4PD')).toBe(true)
    expect(left.has('4PD')).toBe(false)
    const onLeft = fitLesions([pd, lad], left, 'left')
    expect(onLeft.suspended).toEqual([0])
    expect(onLeft.activeIndex).toEqual([1])
    const onRight = fitLesions([pd, lad], right, 'right')
    expect(onRight.suspended).toEqual([])
    expect(onRight.active).toHaveLength(2)
  })

  it('CTO の側副血行路は、優位の型に合わせて道を引き直す', () => {
    const cto: LesionSpec = {
      ...newLesion('6', 30),
      severity_pct: 100,
      kind: 'cto',
      cto: {
        stump: 'blunt',
        calcification: 'mild',
        bend_gt45: false,
        bridging: 0,
        collaterals: [{ kind: 'septal', donor: '4PD', recipient: '7', werner_cc: 1, rentrop: 3 }]
      }
    }
    const left = presentSegments(
      build(exploreDoc(10, exploreAnatomy(10, 'left'), [], VIEW)).segments
    )
    const fitted = fitLesions([cto], left, 'left')
    // 左優位では後下行枝は #15(回旋枝から)
    expect(fitted.active[0]!.cto!.collaterals[0]!.donor).toBe('15')
    expect(fitted.active[0]!.cto!.collaterals[0]!.werner_cc).toBe(1)
  })
})

describe('押した位置に病変ができる', () => {
  it.each([
    ['6', 0.3],
    ['7', 0.5],
    ['13', 0.7],
    ['2', 0.4]
  ] as const)('#%s', (segment, fraction) => {
    const seed = 2026
    const plain = treeOf(seed)
    const points = segmentPositions(plain).filter(p => p.segment === segment)
    const picked = points[Math.floor(points.length * fraction)]!
    const lesion: LesionSpec = { ...newLesion(segment, picked.positionPct), severity_pct: 90 }
    const tree = treeOf(seed, [lesion])
    const core = lesionPoint(tree, lesion)!
    // 狭窄の芯(一番細い所)が、押した点のすぐ近く(区域の点の 1 % の丸めと、芯の探し方のゆとり)
    expect(Math.abs(core.index - picked.index)).toBeLessThanOrEqual(
      Math.max(2, Math.ceil(points.length / 100) + 1)
    )
    expect(core.radius).toBeLessThan(plain.points[picked.index * 5 + 3]! * 0.5)
  })
})

describe('リンク', () => {
  const state: ExploreState = {
    seed: 4321,
    dominance: 'left',
    lesions: [
      { ...newLesion('7', 33), severity_pct: 90, morphology: 'ulcerated', thrombus: 2 },
      {
        ...newLesion('11', 60),
        severity_pct: 100,
        kind: 'cto',
        cto: {
          stump: 'tapered',
          calcification: 'severe',
          bend_gt45: true,
          bridging: 2,
          collaterals: [
            { kind: 'epicardial', donor: '4AV', recipient: '13', werner_cc: 2, rentrop: 2 }
          ]
        }
      }
    ],
    angles: { lao: 45, cranial: -30 },
    vessel: 'rca',
    dual: true
  }

  it('往復で同じ状態に戻る', () => {
    const code = encodeState(state)
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeState(`#${code}`, 1)).toEqual(sanitizeAll(state))
  })

  it('壊れた値は読まないか、範囲に収める', () => {
    expect(decodeState('', 1)).toBeNull()
    expect(decodeState('#%%%', 1)).toBeNull()
    expect(decodeState('#' + btoa('not json'), 1)).toBeNull()
    const wild = {
      v: 99,
      s: -5,
      d: 'x',
      a: [500, -500],
      c: 'q',
      extra: 'ignored',
      l: [
        { segment: '99', severity_pct: 90 },
        { segment: '7', severity_pct: 33 },
        {
          segment: '7',
          severity_pct: 99,
          position_pct: 250,
          length_dmm: 1e9,
          thrombus: 9,
          morphology: 'zzz'
        },
        ...Array.from({ length: 10 }, () => ({ segment: '6', severity_pct: 50 }))
      ]
    }
    const read = decodeState('#' + btoa(JSON.stringify(wild)), 77)!
    expect(read.seed).toBe(1)
    expect(read.dominance).toBe('auto')
    expect(read.angles).toEqual({ lao: 90, cranial: -45 })
    expect(read.vessel).toBe('lca')
    // 区域・狭窄度の読めない 2 つは捨て、同じ区域(#6 を 10 個)は最初の 1 つだけ
    expect(read.lesions.map(lesion => lesion.segment)).toEqual(['7', '6'])
    expect(read.lesions.length).toBeLessThanOrEqual(MAX_LESIONS)
    expect(read.lesions[0]).toMatchObject({ segment: '7', position_pct: 100, length_dmm: 400 })
    // 閉塞の血栓(5)は、調整の画面と同じく 100 % の急性の閉塞にする
    expect(read.lesions[0]).toMatchObject({
      thrombus: 5,
      severity_pct: 100,
      kind: 'acute_occlusion'
    })
    expect(read.lesions[0]!.morphology).toBeUndefined()
  })

  it('優位の型に継承した名前(__proto__・toString など)を入れても自動にする', () => {
    for (const d of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const read = decodeState('#' + btoa(JSON.stringify({ v: 1, s: 3, d, l: [] })), 1)!
      expect(read.dominance, d).toBe('auto')
    }
  })
})

/** 読んだときに足される既定の値をそろえる */
function sanitizeAll(state: ExploreState): ExploreState {
  return { ...state, lesions: state.lesions.map(l => sanitizeLesion(l)!) }
}
