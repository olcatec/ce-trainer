/**
 * 1 回の結果を、症例の rubric と照らして項目ごとに判定する(純粋な関数。点は gamification.ts)。
 * 目標は RUBRIC_TARGETS の対応で指標と照らす(Rust の check_rubric と同じ)。所見と問いの正誤はコアの指標(correct_*)を使う。
 * 制限時間は「時間内に終えたか」の項目としてだけ扱う(終える時刻は自由。2026-12-14 オーナー決定)
 */
import { actionDone } from './actions'
import { parseFindings, parseQuestions, type FindingsResult, type QuestionResult } from './answers'
import {
  metricNumber,
  RUBRIC_TARGETS,
  targetMet,
  type TargetBound,
  type TargetValue,
  type VentRubric
} from './rubric'
import type { VentScenarioDoc } from './scenarioDoc'
import type { Metrics } from './types'

export type { FindingsResult, QuestionResult } from './answers'

export interface TargetResult {
  name: string
  /** 対応の表に無い目標は null(満たさない扱い) */
  path: string | null
  bound: TargetBound | null
  target: TargetValue
  actual: number | null
  ok: boolean
}

export interface ActionResult {
  /** rubric の書き方のまま(`inspect:cuff_pilot` など) */
  action: string
  ok: boolean
}

export interface TimeResult {
  /** 制限時間が無い症例は null */
  limitMs: number | null
  finishedMs: number | null
  /** 検査・機器の外の操作の結果待ちの合計(コアの wait_ms)。制限時間の判定では引く(2026-12-16 オーナー決定) */
  waitMs: number
  /** 制限時間と比べる時間(終えた時刻から結果待ちを引いたもの) */
  countedMs: number | null
  /** 制限時間が無ければ null(対象外) */
  ok: boolean | null
}

export interface VentJudgment {
  kind: VentScenarioDoc['kind']
  targets: TargetResult[]
  actions: ActionResult[]
  /** 症例だけ(基礎の課題は null) */
  findings: FindingsResult | null
  /** 基礎の課題だけ(症例は空) */
  questions: QuestionResult[]
  time: TimeResult
  /** 目標をすべて満たした(目標が無ければ true) */
  targetsMet: boolean
  /** 行うべき操作をすべてした(無ければ true) */
  actionsMet: boolean
}

/** rubric の目標を指標と照らす(シナリオに書いた順) */
export function judgeTargets(metrics: Metrics, rubric: VentRubric): TargetResult[] {
  return Object.entries(rubric.targets).map(([name, target]) => {
    const entry = RUBRIC_TARGETS.find(([key]) => key === name)
    if (!entry) return { name, path: null, bound: null, target, actual: null, ok: false }
    const [, path, bound] = entry
    const actual = metricNumber(metrics, path)
    return { name, path, bound, target, actual, ok: targetMet(bound, target, actual) }
  })
}

function _time(metrics: Metrics, rubric: VentRubric): TimeResult {
  const finishedMs = metricNumber(metrics, 'finished_tick')
  const waitMs = metricNumber(metrics, 'wait_ms') ?? 0
  const countedMs = finishedMs === null ? null : Math.max(0, finishedMs - waitMs)
  const limitMs = rubric.time_limit_ms
  if (limitMs === null) return { limitMs, finishedMs, waitMs, countedMs, ok: null }
  return {
    limitMs,
    finishedMs,
    waitMs,
    countedMs,
    ok: countedMs !== null && countedMs <= limitMs
  }
}

export function judge(
  metrics: Metrics,
  rubric: VentRubric,
  scenario: Pick<VentScenarioDoc, 'kind' | 'questions'>
): VentJudgment {
  const targets = judgeTargets(metrics, rubric)
  const actions = rubric.required_actions.map(action => ({
    action,
    ok: actionDone(metrics, action)
  }))
  return {
    kind: scenario.kind,
    targets,
    actions,
    findings: scenario.kind === 'case' ? parseFindings(metrics) : null,
    questions: scenario.kind === 'drill' ? parseQuestions(metrics, scenario.questions.length) : [],
    time: _time(metrics, rubric),
    targetsMet: targets.every(item => item.ok),
    actionsMet: actions.every(item => item.ok)
  }
}
