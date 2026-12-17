/**
 * 心カテマスターの、項目ごとの点と星(docs/specs/gamification.md)。
 * ペースメーカーと同じく項目ごと。速さは点に入れない(2026-12-12 オーナー決定。12-11 の速さの加点はやめた)。
 * 心カテクイック判定(quick)は、始めから病変の側を 2 方向で見せるので「見方」の 2 項目を外す(2026-12-17 オーナー決定)。
 * 点は区域・狭窄度・所見の 3 項目だけで、星の 3 つ目は「すべて正解」
 */
import type { Difficulty } from '@/gamification/difficulty'
import type { MessageKey } from '@/i18n'
import {
  scoreItem,
  scoreResult,
  type ScoreResult,
  type SimGamification
} from '@/gamification/types'
import { CATH_BADGES, updateCathCounters } from './badges'
import { CATH_CATEGORIES, loadCathCases } from './caseCategories'
import type { CathJudgment } from './judge'

export interface CathScoreInput {
  judgment: CathJudgment
  /** 症例の難易度(点の倍率) */
  difficulty: Difficulty
  /** 心カテクイック判定(見方の 2 項目を外す) */
  quick?: boolean
}

export const CATH_POINTS = {
  segment: 20,
  severity: 10,
  lesion: 10,
  bothSides: 10,
  twoViews: 10
} as const

const _LABELS = {
  'finding.segment': '責任病変の区域',
  'finding.severity': '狭窄度',
  'finding.lesion': '病変の所見',
  'view.both_sides': '左右の冠動脈を造影',
  'view.two_views': '病変を 2 方向以上で見る'
} as const satisfies Record<string, MessageKey>

function _score({ judgment, difficulty, quick = false }: CathScoreInput): ScoreResult {
  const findings = [
    scoreItem({
      key: 'finding.segment',
      group: 'findings',
      label: _LABELS['finding.segment'],
      max: CATH_POINTS.segment,
      ok: judgment.segment.ok
    }),
    scoreItem({
      key: 'finding.severity',
      group: 'findings',
      label: _LABELS['finding.severity'],
      max: CATH_POINTS.severity,
      ok: judgment.severity.ok
    }),
    scoreItem({
      key: 'finding.lesion',
      group: 'findings',
      label: _LABELS['finding.lesion'],
      max: CATH_POINTS.lesion,
      ok: judgment.findings.ok
    })
  ]
  if (quick) {
    const all = findings.every(item => item.ok === true)
    return scoreResult(
      findings,
      [judgment.segment.ok, judgment.severity.ok && judgment.findings.ok, all],
      difficulty
    )
  }
  const viewing = [
    scoreItem({
      key: 'view.both_sides',
      group: 'bonus',
      label: _LABELS['view.both_sides'],
      max: CATH_POINTS.bothSides,
      // 所見を記録しなかったときは、見方の点も入れない(結果の画面の「点になりません」と合わせる)
      ok: judgment.answered && judgment.bothSides
    }),
    scoreItem({
      key: 'view.two_views',
      group: 'bonus',
      label: _LABELS['view.two_views'],
      max: CATH_POINTS.twoViews,
      ok: judgment.answered && judgment.views >= 2
    })
  ]
  return scoreResult(
    [...findings, ...viewing],
    [
      judgment.segment.ok,
      judgment.severity.ok && judgment.findings.ok,
      viewing.every(item => item.ok === true)
    ],
    difficulty
  )
}

/** 心カテクイック判定の星の意味(結果の画面と共有の画像) */
export const CATH_QUICK_STAR_LABELS: [MessageKey, MessageKey, MessageKey] = [
  '責任病変の区域が正解',
  '狭窄度と病変の所見が正解',
  '区域・狭窄度・所見がすべて正解'
]

export const cathGamification: SimGamification<CathScoreInput> = {
  sim: 'cath',
  label: '心カテマスター',
  // 2: 難易度の倍率をかけた(2026-12-16)
  scoringVersion: 2,
  starLabels: ['責任病変の区域が正解', '狭窄度と病変の所見が正解', '左右を造影し 2 方向以上で見た'],
  hashtag: '心カテマスター',
  casePath: caseId => `/cath/${caseId}/`,
  itemLabel: key => (_LABELS as Record<string, MessageKey>)[key] ?? null,
  categories: CATH_CATEGORIES,
  cases: loadCathCases,
  badges: CATH_BADGES,
  updateCounters: updateCathCounters,
  score: _score
}
