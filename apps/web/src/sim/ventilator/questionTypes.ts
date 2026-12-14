/** 基礎の課題の問いと、終えた後の胸部の状態の形(コアの `QuestionView`・`ChestView`。docs/models/ventilator.md) */

/** 計算の問いを出すのに足りない測定(コアの `Need`) */
export type QuestionNeed =
  'breath' | 'insp_hold' | 'exp_hold' | 'square_flow' | 'blood_gas' | 'leak_test' | 'valid_values'

export type QuestionKind = 'calc' | 'read' | 'action'

/** 問いの状態(コアの `Status`) */
export type QuestionStatus =
  | { state: 'not_asked' | 'asked' | 'answered' }
  | { state: 'needs_measurement'; needs: QuestionNeed[] }

/** 選択肢。読み取りは text、計算は value(表示の刻みの整数。10^scale で割って出す) */
export interface QuestionChoice {
  id: string
  text?: string
  value?: number
}

/** 画面に出す問い(コアの `QuestionView`。正誤・正しい値は入らない) */
export interface QuestionView {
  index: number
  kind: QuestionKind
  text: string
  quantity?: string
  scale?: number
  unit?: string
  /** 読み取りで、正解が複数(全部選ぶ) */
  multiple: boolean
  status: QuestionStatus
  choices: QuestionChoice[]
  asked_tick: number | null
  answered_tick: number | null
  picked: string[]
}

/** 終えた後の胸部の状態(コアの `ChestView`。`chest_view()`。終えた後だけ読める) */
export interface ChestView {
  tube: { depth_mm: number; tip_to_carina_mm: number; right_mainstem: boolean } | null
  zones: {
    side: 'left' | 'right' | null
    aeration_permil: number
    aerated_permil: number
    ventilated: boolean
    hyperinflated: boolean
    pneumothorax_ml: number
  }[]
  pleural_rise_ccm: number[]
  opacity: 'none' | 'diffuse_bilateral' | 'perihilar'
  shunt_permil: number
  nppv: boolean
}
