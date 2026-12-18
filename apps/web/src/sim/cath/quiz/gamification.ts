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
  'finding.normal': '病変の有無',
  'view.bilateral_views': '左右をそれぞれ 2 方向以上で確認',
  'finding.segment': '責任病変の区域',
  'finding.severity': '狭窄度',
  'finding.lesion': '病変の所見',
  'view.both_sides': '左右の冠動脈を造影',
  'view.two_views': '病変を 2 方向以上で見る'
} as const satisfies Record<string, MessageKey>

function _score({ judgment, difficulty, quick = false }: CathScoreInput): ScoreResult {
  const { lesions, answeredNone, extra } = judgment
  const count = lesions.length
  const exact = extra.length === 0
  const segmentsOk = count ? exact && lesions.every(l => l.segment.ok) : answeredNone
  const detailOk = count
    ? exact && lesions.every(l => l.severity.ok && l.findings.ok)
    : answeredNone
  const findings = lesions.flatMap((lesion, index) => {
    const part = (points: number) =>
      Math.floor((points * (index + 1)) / count) - Math.floor((points * index) / count)
    const prefix =
      count > 1 ? (['病変 1', '病変 2', '病変 3', '病変 4'] as const)[index] : undefined
    const row = (name: 'segment' | 'severity' | 'lesion', ok: boolean) =>
      scoreItem({
        key: 'finding.' + name + (index ? '.' + (index + 1) : ''),
        group: 'findings',
        label: _LABELS[`finding.${name}`],
        ...(prefix ? { prefix } : {}),
        max: part(CATH_POINTS[name]),
        ok: ok && exact
      })
    return [
      row('segment', lesion.segment.ok),
      row('severity', lesion.severity.ok),
      row('lesion', lesion.findings.ok)
    ]
  })
  if (!count)
    findings.push(
      scoreItem({
        key: 'finding.normal',
        group: 'findings',
        label: _LABELS['finding.normal'],
        max: CATH_POINTS.segment + CATH_POINTS.severity + CATH_POINTS.lesion,
        ok: answeredNone
      })
    )
  if (quick)
    return scoreResult(findings, [segmentsOk, detailOk, segmentsOk && detailOk], difficulty)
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
      key: judgment.requireBothViews ? 'view.bilateral_views' : 'view.two_views',
      group: 'bonus',
      label: judgment.requireBothViews
        ? _LABELS['view.bilateral_views']
        : _LABELS['view.two_views'],
      max: CATH_POINTS.twoViews,
      ok: judgment.answered && judgment.views >= 2
    })
  ]
  return scoreResult(
    [...findings, ...viewing],
    [segmentsOk, detailOk, viewing.every(item => item.ok === true)],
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
  // 4: TIMI 血栓グレード 5 の完全閉塞では、血栓の選択を任意にする。
  scoringVersion: 4,
  starLabels: ['責任病変の区域が正解', '狭窄度と病変の所見が正解', '左右を造影し 2 方向以上で見た'],
  hashtag: '心カテマスター',
  casePath: caseId => `/cath/${caseId}/`,
  itemLabel: key => (_LABELS as Record<string, MessageKey>)[key.replace(/\.[2-4]$/, '')] ?? null,
  categories: CATH_CATEGORIES,
  cases: loadCathCases,
  badges: CATH_BADGES,
  updateCounters: updateCathCounters,
  score: _score
}
