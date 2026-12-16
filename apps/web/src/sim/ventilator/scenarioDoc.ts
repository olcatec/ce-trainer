/**
 * 人工呼吸器マスターのシナリオのうち、画面が使う部分。ビルドで検査済みの JSON を読む。
 * 題・解説(debrief)は終えた後の結果でだけ見せる。プレイ中の画面には出さない(AGENTS.md)
 */
import { parseRubric, type VentRubric } from './rubric'

export type ScenarioKind = 'case' | 'drill'

/** 基礎の課題の問い(シナリオに書いた文と選択肢。計算の問いの選択肢はコアが作るので無い) */
export interface VentQuestionDoc {
  type: 'calc' | 'read' | 'action'
  text: string
  choices: { id: string; text: string }[]
}

/** 終えた後の解説 */
export interface VentDebrief {
  explanation: string
  examNote: string
  references: { title: string; url: string }[]
}

/**
 * 患者の情報(2026-12-15 オーナー指示: 開始前の画面とプレイ中の患者の札に出す。体重は身長・実体重・予測体重を全部)。
 * 年齢・実体重・経過は画面に出すだけで、シミュレーションには使わない。テスト肺(基礎の課題の一部)は null
 */
export interface VentPatientDoc {
  sex: 'male' | 'female'
  heightCm: number
  ageYears: number | null
  weightKg: number | null
  /** 予測体重(kg・小数 1 桁)。コアの pbw_g と同じ式 */
  pbwKg: number
  course: string
}

/** 予測体重(kg): 男 50.0 + 0.91 ×(身長 − 152.4)・女 45.5 + 0.91 ×(身長 − 152.4)。コアの Patient::pbw_g と同じ */
export function predictedBodyWeightKg(sex: 'male' | 'female', heightCm: number): number {
  const kg = (sex === 'male' ? 50 : 45.5) + 0.91 * (heightCm - 152.4)
  return Math.round(Math.max(0, kg) * 10) / 10
}

function _patient(raw: Record<string, unknown>): VentPatientDoc | null {
  const sex = raw.sex
  const height = raw.height_cm
  if ((sex !== 'male' && sex !== 'female') || typeof height !== 'number') return null
  const num = (value: unknown) => (typeof value === 'number' ? value : null)
  return {
    sex,
    heightCm: height,
    ageYears: num(raw.age_years),
    weightKg: num(raw.weight_kg),
    pbwKg: predictedBodyWeightKg(sex, height),
    course: typeof raw.course === 'string' ? raw.course : ''
  }
}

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
  rubric: VentRubric
  questions: VentQuestionDoc[]
  debrief: VentDebrief
  patient: VentPatientDoc | null
  /** 症例の正解の病態の場所(所見の問 1。プレイ中は時間が経ったときの画面のヒントにだけ使う。基礎の課題は null) */
  problemLocation: string | null
}

function _record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const _text = (value: unknown) => (typeof value === 'string' ? value : '')
const _list = (value: unknown) => (Array.isArray(value) ? value.map(_record) : [])

function _question(raw: Record<string, unknown>): VentQuestionDoc {
  const type = raw.type === 'calc' || raw.type === 'action' ? raw.type : 'read'
  return {
    type,
    text: _text(raw.text),
    choices: _list(raw.choices).map(choice => ({ id: _text(choice.id), text: _text(choice.text) }))
  }
}

function _debrief(raw: Record<string, unknown>): VentDebrief {
  return {
    explanation: _text(raw.explanation),
    examNote: _text(raw.exam_note),
    references: _list(raw.references)
      .map(item => ({ title: _text(item.title), url: _text(item.url) }))
      .filter(item => item.url.startsWith('https://'))
  }
}

/** 形を確かめて読む。kind・debrief.diagnosis が無ければ例外 */
export function parseVentScenarioDoc(json: string): VentScenarioDoc {
  const doc = _record(JSON.parse(json) as unknown)
  const kind = doc.kind
  if (kind !== 'case' && kind !== 'drill') throw new Error('シナリオの kind が違います')
  const debrief = _record(doc.debrief)
  if (typeof debrief.diagnosis !== 'string') throw new Error('シナリオの debrief がありません')
  const rubric = parseRubric(doc.rubric)
  const mode = _record(_record(doc.machine).settings).mode
  const questions = _list(doc.questions).map(_question)
  return {
    id: _text(doc.id),
    kind,
    diagnosis: debrief.diagnosis,
    timeLimitMs: rubric.time_limit_ms,
    questionCount: questions.length,
    mode: typeof mode === 'string' ? mode : 'VCV',
    rubric,
    questions,
    debrief: _debrief(debrief),
    patient: _patient(_record(doc.patient)),
    problemLocation:
      typeof _record(debrief.findings).location === 'string'
        ? (_record(debrief.findings).location as string)
        : null
  }
}
