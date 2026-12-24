/**
 * 人工呼吸器マスターの、項目ごとの点と星(docs/specs/gamification.md)。判定は judge.ts。
 * 時間の点は 2026-12-14 オーナー決定(時間内に終え、かつ目標をすべて満たした・課題はすべて答えたときだけ。制限時間は採点にだけ使う)。
 * 変えるときは VENT_POINTS と星の条件を直し、scoringVersion を上げる。
 * 上限は firestore.rules の maxPoints() と合わせる(単体テストが確かめる)
 */
import { MAX_DIFFICULTY_MULTIPLIER, type Difficulty } from '@/gamification/difficulty'
import type { MessageKey } from '@/i18n'
import {
  scoreItem,
  scoreResult,
  type ScoreItem,
  type ScoreResult,
  type SimGamification
} from '@/gamification/types'
import { updateVentCounters, VENT_BADGES } from './badges'
import { loadVentCases, VENT_CATEGORIES } from './caseCategories'
import type { VentJudgment } from './judge'
import { actionLabel, TARGET_SPECS } from './scoreLabels'

export interface VentScoreInput {
  judgment: VentJudgment
  /** 症例(課題)の難易度(点の倍率) */
  difficulty: Difficulty
}

/** 項目ごとの点(案) */
export const VENT_POINTS = {
  /** 症例の所見の 1 問 */
  finding: 10,
  /** 症例の rubric の目標の 1 つ */
  target: 10,
  /** 症例の行うべき操作の 1 つ(所見を答えるは所見の点に含めるので除く) */
  action: 10,
  /** 基礎の課題の問いの 1 つ */
  question: 10,
  /** 制限時間の中で終えた(症例は目標をすべて満たしたとき・課題はすべて答えたときだけ) */
  inTime: 10
} as const

/** 倍率の前の 1 回の点の上限。いまの症例では vt-002・004・005・006 の 100 */
export const VENT_MAX_BASE_POINTS = 100

/** 1 回の点の上限(firestore.rules の maxPoints() の ventilator)= 素点の上限 × 上級の倍率 */
export const VENT_MAX_POINTS = VENT_MAX_BASE_POINTS * MAX_DIFFICULTY_MULTIPLIER

const _FINDINGS = [
  ['location', '問 1 病態の場所'],
  ['problems', '問 2 問題点'],
  ['asynchrony', '問 3 非同調']
] as const satisfies readonly (readonly [string, MessageKey])[]

const _QUESTION_LABELS: readonly MessageKey[] = ['問 1', '問 2', '問 3', '問 4', '問 5', '問 6']

export const VENT_CASE_STAR_LABELS: [MessageKey, MessageKey, MessageKey] = [
  '所見の 3 問がすべて正解',
  '目標をすべて満たした',
  '行うべき操作をして時間内に終えた'
]
export const VENT_DRILL_STAR_LABELS: [MessageKey, MessageKey, MessageKey] = [
  '半分以上の問いに正解',
  'すべての問いに正解',
  'すべて正解して時間内に終えた'
]

/** 症例か課題かで、星の意味を変える */
export const ventStarLabels = (kind: VentJudgment['kind']) =>
  kind === 'drill' ? VENT_DRILL_STAR_LABELS : VENT_CASE_STAR_LABELS

function _timeItem(judgment: VentJudgment, earned: boolean): ScoreItem {
  return scoreItem({
    key: 'time.in_limit',
    group: 'time',
    label: '時間内に終える',
    max: VENT_POINTS.inTime,
    ok: judgment.time.ok === null ? null : judgment.time.ok && earned
  })
}

function _scoreCase(judgment: VentJudgment, difficulty: Difficulty): ScoreResult {
  const findings = judgment.findings
  const findingItems = _FINDINGS.map(([part, label]) =>
    scoreItem({
      key: `finding.${part}`,
      group: 'findings',
      label,
      max: VENT_POINTS.finding,
      ok: findings?.[part].ok ?? false
    })
  )
  const targetItems = judgment.targets.map(target =>
    scoreItem({
      key: `target.${target.name}`,
      group: 'goals',
      label: TARGET_SPECS[target.name]?.label ?? '目標',
      max: VENT_POINTS.target,
      ok: target.ok
    })
  )
  const actionItems = judgment.actions
    .filter(item => item.action !== 'answer_findings')
    .map(item =>
      scoreItem({
        key: `action.${item.action.replaceAll(':', '.')}`,
        group: 'actions',
        ...actionLabel(item.action),
        max: VENT_POINTS.action,
        ok: item.ok
      })
    )
  const time = _timeItem(judgment, judgment.targetsMet)
  return scoreResult(
    [...findingItems, ...targetItems, ...actionItems, time],
    [
      findingItems.every(item => item.ok === true),
      judgment.targetsMet,
      // 星は項目と別に見る(時間の星は、目標を外しても時間内なら取れる。時間の点は目標をすべて満たしたときだけ)
      judgment.actionsMet && judgment.time.ok !== false
    ],
    difficulty
  )
}

function _scoreDrill(judgment: VentJudgment, difficulty: Difficulty): ScoreResult {
  const items = judgment.questions.map(question =>
    scoreItem({
      key: `question.${question.index + 1}`,
      group: 'answers',
      label: _QUESTION_LABELS[question.index] ?? '問い',
      max: VENT_POINTS.question,
      ok: question.ok
    })
  )
  const correct = items.filter(item => item.ok === true).length
  const allCorrect = items.length > 0 && correct === items.length
  const time = _timeItem(
    judgment,
    judgment.questions.every(question => question.answered)
  )
  return scoreResult(
    [...items, time],
    [
      correct * 2 >= items.length && correct > 0,
      allCorrect,
      allCorrect && judgment.time.ok !== false
    ],
    difficulty
  )
}

const _ITEM_LABELS: Record<string, MessageKey> = {
  'finding.location': '問 1 病態の場所',
  'finding.problems': '問 2 問題点',
  'finding.asynchrony': '問 3 非同調',
  'time.in_limit': '時間内に終える'
}

/** 記録のページの「弱いところ」の名前(問いは課題ごとに中身が違うので 1 つにまとめる) */
function _itemLabel(key: string): MessageKey | null {
  if (_ITEM_LABELS[key]) return _ITEM_LABELS[key]
  if (key.startsWith('target.')) return TARGET_SPECS[key.slice(7)]?.label ?? null
  if (key.startsWith('question.')) return '基礎の課題の問い'
  if (key.startsWith('action.')) return '行うべき操作'
  return null
}

export const ventilatorGamification: SimGamification<VentScoreInput> = {
  sim: 'ventilator',
  label: '人工呼吸器マスター',
  // 2: 難易度の倍率をかけた(2026-12-16)
  scoringVersion: 2,
  starLabels: VENT_CASE_STAR_LABELS,
  hashtag: '人工呼吸器マスター',
  casePath: caseId => `/ventilator/${caseId}/`,
  itemLabel: _itemLabel,
  categories: VENT_CATEGORIES,
  cases: loadVentCases,
  badges: VENT_BADGES,
  updateCounters: updateVentCounters,
  score: ({ judgment, difficulty }) =>
    judgment.kind === 'drill' ? _scoreDrill(judgment, difficulty) : _scoreCase(judgment, difficulty)
}
