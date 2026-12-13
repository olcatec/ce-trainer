/**
 * 人工呼吸器マスターのシナリオのうち、画面が使う部分。ビルドで検査済みの JSON を読む。
 * 題・解説(debrief)は終えた後の結果でだけ見せる。プレイ中の画面には出さない(AGENTS.md)
 */

export type ScenarioKind = 'case' | 'drill'

export interface VentScenarioDoc {
  id: string
  /** case は症例(所見 3 問)、drill は基礎の課題(問いに答える) */
  kind: ScenarioKind
  /** 終えた後だけ見せる */
  diagnosis: string
  /** 制限時間(ms)。採点だけに使い、終える時刻は自由(2026-12-14 オーナー決定) */
  timeLimitMs: number | null
  /** 基礎の課題の問いの数(症例は 0) */
  questionCount: number
  /** 始めの設定のモード */
  mode: string
}

function _record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** 形を確かめて読む。kind・debrief.diagnosis が無ければ例外 */
export function parseVentScenarioDoc(json: string): VentScenarioDoc {
  const doc = _record(JSON.parse(json) as unknown)
  const kind = doc.kind
  if (kind !== 'case' && kind !== 'drill') throw new Error('シナリオの kind が違います')
  const diagnosis = _record(doc.debrief).diagnosis
  if (typeof diagnosis !== 'string') throw new Error('シナリオの debrief がありません')
  const limit = _record(doc.rubric).time_limit_ms
  const mode = _record(_record(doc.machine).settings).mode
  return {
    id: typeof doc.id === 'string' ? doc.id : '',
    kind,
    diagnosis,
    timeLimitMs: typeof limit === 'number' ? limit : null,
    questionCount: Array.isArray(doc.questions) ? doc.questions.length : 0,
    mode: typeof mode === 'string' ? mode : 'VCV'
  }
}
