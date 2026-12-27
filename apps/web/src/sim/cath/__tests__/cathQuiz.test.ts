/** 心カテのクイズ: 答え合わせとコメント・点と星・見た方向の記録・角度の操作・C アームの模型の向き */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import type { Difficulty } from '@/gamification/difficulty'
import { MESSAGE_KEYS } from '@/i18n/keys'
import { dragAngles, joypadAngles, keyAngles } from '../quiz/angleControl'
import type { CathCaseDoc } from '../quiz/caseDoc'
import { lesionFindings } from '../quiz/findings'
import { cathGamification, CATH_POINTS } from '../quiz/gamification'
import { judgeCath, type CathAnswer } from '../quiz/judge'
import { ViewLog, type ViewSummary } from '../quiz/viewLog'
import { createCarmModel } from '../room/carmModel'
import { beamDirection } from '@/sim/shared/xray/carmCamera'

const doc = {
  id: 'ca-999',
  quiz: { segment: '7', accept: ['7'], severity: 99, severity_accept: [99] },
  lesions: [
    {
      segment: '7',
      kind: 'stenosis',
      position_pct: 30,
      severity_pct: 99,
      length_dmm: 100,
      eccentricity_pct: 50,
      morphology: 'ulcerated',
      thrombus: 3
    }
  ]
} as unknown as CathCaseDoc

const right: CathAnswer = { segment: '7', severity: 99, findings: ['thrombus', 'irregular'] }
const thorough: ViewSummary = {
  vessels: ['lca', 'rca'],
  views: {
    lca: [
      { lao: -30, cranial: 30 },
      { lao: 50, cranial: 30 }
    ],
    rca: []
  }
}
const score = (answer: CathAnswer | null, summary = thorough, difficulty: Difficulty = 1) =>
  cathGamification.score({ judgment: judgeCath(doc, answer, summary), difficulty })

describe('心カテクイック判定の採点(見方を外す)', () => {
  const quick = (answer: CathAnswer | null, summary = thorough, difficulty: Difficulty = 1) =>
    cathGamification.score({ judgment: judgeCath(doc, answer, summary), difficulty, quick: true })
  it('区域・狭窄度・所見の 3 項目だけ。すべて正しければ ★3 で、2 方向を見ていなくても満点', () => {
    const result = quick(right, { vessels: [], views: { lca: [], rca: [] } })
    expect(result.items.map(item => item.key)).toEqual([
      'finding.segment',
      'finding.severity',
      'finding.lesion'
    ])
    expect(result.stars).toBe(3)
    const max = CATH_POINTS.segment + CATH_POINTS.severity + CATH_POINTS.lesion
    expect(result.points).toBe(max)
    expect(quick(right, thorough, 3).points).toBe(max * 2)
  })
  it('答えなければ 0 点・星なし', () => {
    const result = quick(null)
    expect(result.points).toBe(0)
    expect(result.stars).toBe(0)
  })
})

describe('答え合わせ', () => {
  it('すべて正しく、左右を 2 方向以上で見れば満点の ★3(ルールの上限と同じ)', () => {
    const result = score(right)
    expect(result.stars).toBe(3)
    expect(result.points).toBe(Object.values(CATH_POINTS).reduce((a, b) => a + b, 0))
    const hardest = score(right, thorough, 3)
    expect(hardest.points).toBe(result.points * 2)
    const rules = readFileSync(
      new URL('../../../../../../firestore.rules', import.meta.url),
      'utf8'
    )
    expect(rules).toContain(`'cath': ${hardest.points}}`)
  })

  it('病変の所見は、病変の指定から決まる', () => {
    expect(lesionFindings(doc.lesions[0]!)).toEqual(['thrombus', 'irregular'])
  })

  it('区域・狭窄度・所見を間違えると、それぞれにコメントが付く', () => {
    const judgment = judgeCath(
      doc,
      { segment: '6', severity: 100, findings: ['thrombus', 'calcification'] },
      thorough
    )
    expect(judgment.lesions[0]!.segment.ok).toBe(false)
    expect(judgment.lesions[0]!.segment.comments.map(c => c.key)).toContain(
      '同じ冠動脈の、別の区域です。'
    )
    expect(judgment.lesions[0]!.severity.comments[0]?.key).toBe(
      '先が遅れて薄く染まるので、閉塞ではなく 99 % です。'
    )
    expect(judgment.lesions[0]!.findings.missed).toEqual(['irregular'])
    expect(judgment.lesions[0]!.findings.extra).toEqual(['calcification'])
    const keys = new Set<string>(MESSAGE_KEYS)
    for (const comment of [
      ...judgment.lesions[0]!.segment.comments,
      ...judgment.lesions[0]!.findings.comments
    ]) {
      expect(keys.has(comment.key)).toBe(true)
    }
  })

  it('別の冠動脈を答え、その冠動脈を造影していなければ、そう伝える', () => {
    const judgment = judgeCath(
      doc,
      { ...right, segment: '2' },
      {
        vessels: ['rca'],
        views: { lca: [], rca: [] }
      }
    )
    expect(judgment.lesions[0]!.segment.comments.map(c => c.key)).toEqual([
      '責任病変は{vessel}にあります。',
      'その冠動脈を造影していません。'
    ])
    expect(judgment.viewingComments).toHaveLength(2)
  })

  it('片側だけ・1 方向だけなら ★3 にならない。記録しなければ見方も含めて 0 点', () => {
    expect(score(right, { vessels: ['lca'], views: thorough.views }).starsMet).toEqual([
      true,
      true,
      false
    ])
    const skipped = score(null)
    expect(skipped.starsMet).toEqual([false, false, false])
    expect(skipped.points).toBe(0)
  })
})

describe('見た方向の記録', () => {
  it('1.5 秒以上止めた方向を数え、20 度より近い方向は同じとみなす', () => {
    const log = new ViewLog()
    log.record('lca', { lao: -30, cranial: -25 }, 0)
    log.record('lca', { lao: -30, cranial: -25 }, 1000)
    expect(log.summary().views.lca).toHaveLength(0)
    log.record('lca', { lao: -30, cranial: -25 }, 1600)
    log.record('lca', { lao: -20, cranial: -25 }, 2000)
    log.record('lca', { lao: -20, cranial: -25 }, 4000)
    log.record('lca', { lao: 50, cranial: 30 }, 4100)
    log.record('lca', { lao: 50, cranial: 30 }, 6000)
    log.record('rca', { lao: 45, cranial: 0 }, 6100)
    // 右をすぐ戻した(1.5 秒より短い)だけでは、右を造影したことにならない
    expect(log.summary().vessels).toEqual(['lca'])
    log.record('rca', { lao: 45, cranial: 0 }, 7700)
    const summary = log.summary()
    expect(summary.views.lca).toEqual([
      { lao: -30, cranial: -25 },
      { lao: 50, cranial: 30 }
    ])
    expect(summary.vessels).toEqual(['lca', 'rca'])
    expect(summary.views.rca).toEqual([{ lao: 45, cranial: 0 }])
  })
})

describe('角度の操作', () => {
  it('ドラッグ・矢印キー・ジョイパッドで動き、可動域で止まる', () => {
    expect(dragAngles({ lao: 0, cranial: 0 }, 100, -100)).toEqual({ lao: 35, cranial: 35 })
    expect(dragAngles({ lao: 80, cranial: 40 }, 100, -100)).toEqual({ lao: 90, cranial: 45 })
    expect(keyAngles({ lao: 0, cranial: 0 }, 'ArrowLeft', true)).toEqual({ lao: -5, cranial: 0 })
    expect(keyAngles({ lao: 0, cranial: 0 }, 'Enter', false)).toBeNull()
    const moved = joypadAngles({ lao: 0, cranial: 0 }, 1, -0.5, 0.5)
    expect(moved.lao).toBeCloseTo(20)
    expect(moved.cranial).toBeCloseTo(-5)
  })
})

describe('C アームの模型', () => {
  it.each([
    { lao: 0, cranial: 0 },
    { lao: 45, cranial: 0 },
    { lao: -45, cranial: 0 },
    { lao: 90, cranial: 0 },
    { lao: -90, cranial: 0 },
    { lao: -30, cranial: 30 },
    { lao: 50, cranial: -30 }
  ])('検出器の向きが透視の角度と同じ(%o)', angles => {
    const carm = createCarmModel()
    carm.setAngles(angles)
    const { source, detector } = carm.beam()
    // 仰向けの患者の左は、頭側(+Z)と胸側(+Y)の外積。管球は検出器と反対側。
    const left = new Vector3(0, 0, 1).cross(new Vector3(0, 1, 0))
    if (angles.lao !== 0) {
      expect(detector.dot(left) * angles.lao).toBeGreaterThan(0)
      expect(source.dot(left) * angles.lao).toBeLessThan(0)
    }
    const direction = detector.sub(source).normalize()
    const expected = beamDirection(angles).multiply(new Vector3(-1, -1, 1))
    expect(direction.distanceTo(expected)).toBeLessThan(1e-6)
    carm.dispose()
  })
})
