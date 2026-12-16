/**
 * 所見(症例)と問い(基礎の課題)の答えと正誤を、指標から読む。正誤はコアが終えた後に入れた値(correct_*)を使う
 * (docs/models/ventilator.md「所見」「基礎の課題と問い」)
 */
import type { QuestionKind } from './questionTypes'
import type { Metrics } from './types'

export interface FindingPart<T> {
  /** 答えなかったときは null */
  yours: T | null
  truth: T | null
  ok: boolean
}

export interface FindingsResult {
  answered: boolean
  location: FindingPart<string>
  problems: FindingPart<string[]>
  asynchrony: FindingPart<string[]>
}

export interface QuestionResult {
  index: number
  kind: QuestionKind | null
  answered: boolean
  /** 答えなかった問いは false */
  ok: boolean
  picked: string[]
  /** 計算: 選んだ値・正しい値(表示の刻みの整数。10^scale で割って出す) */
  pickedValue: number | null
  correctValue: number | null
  scale: number | null
  /** 読み取り・計算の正解の選択肢 */
  correctChoices: string[]
  /** 先に測定が要るで返した回数 */
  blockedAsks: number
}

const _record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const _str = (value: unknown) => (typeof value === 'string' ? value : null)
const _strs = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : null
const _num = (value: unknown) => (typeof value === 'number' ? value : null)

/** 症例の所見(metrics.findings) */
export function parseFindings(metrics: Metrics): FindingsResult {
  const findings = _record(metrics.findings)
  const answer = findings.answer == null ? null : _record(findings.answer)
  const truth = _record(findings.correct_findings)
  return {
    answered: answer !== null,
    location: {
      yours: answer ? _str(answer.location) : null,
      truth: _str(truth.location),
      ok: findings.location_correct === true
    },
    problems: {
      yours: answer ? _strs(answer.problems) : null,
      truth: _strs(truth.problems),
      ok: findings.problems_correct === true
    },
    asynchrony: {
      yours: answer ? _strs(answer.asynchrony) : null,
      truth: _strs(truth.asynchrony),
      ok: findings.asynchrony_correct === true
    }
  }
}

const _KINDS: readonly QuestionKind[] = ['calc', 'read', 'action']

/** 基礎の課題の問い(metrics.questions)。指標に無い問いは、答えなかった扱いで埋める */
export function parseQuestions(metrics: Metrics, count: number): QuestionResult[] {
  const list = Array.isArray(metrics.questions) ? metrics.questions.map(_record) : []
  const total = Math.max(count, list.length)
  return Array.from({ length: total }, (_, index) => {
    const raw = list.find(item => item.index === index) ?? {}
    const kind = _KINDS.find(item => item === raw.kind) ?? null
    return {
      index,
      kind,
      answered: _num(raw.answered_tick) !== null,
      ok: raw.correct === true,
      picked: _strs(raw.picked) ?? [],
      pickedValue: _num(raw.picked_value),
      correctValue: _num(raw.correct_value),
      scale: _num(raw.scale),
      correctChoices: _strs(raw.correct_choices) ?? [],
      blockedAsks: _num(raw.blocked_asks) ?? 0
    }
  })
}
