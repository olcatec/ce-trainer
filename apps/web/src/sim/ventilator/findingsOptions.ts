/**
 * 症例の所見の 3 問の選択肢(docs/models/ventilator.md「所見」。id はコアとスキーマの列挙と同じ)と、
 * 基礎の課題の「先に測定が要る」の文言
 */
import type { MessageKey } from '@/i18n'
import type { QuestionNeed } from './questionTypes'

/** 所見の答え(コアの answer_findings の中身) */
export interface FindingsAnswer {
  location: string
  problems: string[]
  asynchrony: string[]
}

interface Option {
  id: string
  label: MessageKey
}

/** 問 1: いちばんの問題はどこにあるか(1 つ) */
export const LOCATION_OPTIONS: readonly Option[] = [
  { id: 'lung', label: '肺' },
  { id: 'airway', label: '気道' },
  { id: 'tube_circuit', label: 'チューブと回路' },
  { id: 'pleura', label: '胸腔' },
  { id: 'settings', label: '人工呼吸器の設定' },
  { id: 'effort', label: '患者の吸気努力' },
  { id: 'supply', label: '電源・ガスの供給' }
]

/** 問 2: 何が起きていたか(1〜2 個) */
export const PROBLEM_OPTIONS: readonly Option[] = [
  { id: 'excessive_vt', label: '1 回換気量が大きすぎる' },
  { id: 'derecruitment', label: 'PEEP が足りず肺がつぶれる' },
  { id: 'auto_peep', label: '内因性 PEEP' },
  { id: 'bronchospasm', label: '気管支攣縮' },
  { id: 'secretions', label: '痰による狭窄' },
  { id: 'mainstem_intubation', label: '片肺挿管' },
  { id: 'tension_pneumothorax', label: '緊張性気胸' },
  { id: 'cuff_leak', label: 'カフ漏れ' },
  { id: 'circuit_leak', label: '回路のリーク' },
  { id: 'circuit_water', label: '回路の水' },
  { id: 'hme_filter_clog', label: '人工鼻・フィルターの目詰まり' },
  { id: 'hypoventilation', label: '換気が足りない' },
  { id: 'hyperventilation', label: '換気が多すぎる' },
  { id: 'hypoxemia', label: '酸素化が足りない' },
  { id: 'over_support', label: 'サポートが多すぎる' },
  { id: 'under_support', label: 'サポートが足りない' },
  { id: 'ready_to_wean', label: '離脱できる' },
  { id: 'not_ready_to_wean', label: '離脱できない' },
  { id: 'mask_leak', label: 'マスクのリーク' },
  { id: 'misconnection', label: '回路の誤接続' },
  { id: 'power_failure', label: '停電(電源断)' },
  { id: 'gas_supply_failure', label: '酸素の供給の途絶' },
  { id: 'none', label: '異常なし' }
]

/** 問 2 で選べる数の上限 */
export const MAX_PROBLEMS = 2

/** 問 3: 同調の問題(あるものを全部。「なし」はほかと一緒に選べない) */
export const ASYNCHRONY_OPTIONS: readonly Option[] = [
  { id: 'none', label: 'なし' },
  { id: 'ineffective_effort', label: '無効な吸気努力' },
  { id: 'double_trigger', label: 'ダブルトリガー' },
  { id: 'auto_trigger', label: 'オートトリガー' },
  { id: 'early_cycle', label: '終了が早い' },
  { id: 'late_cycle', label: '終了が遅い' },
  { id: 'flow_starvation', label: '吸気流量の不足' }
]

/** id の名前(知らない id はそのまま出す) */
export function optionLabel(
  options: readonly Option[],
  id: string,
  t: (key: MessageKey) => string
): string {
  const option = options.find(item => item.id === id)
  return option ? t(option.label) : id
}

/** 計算の問いを出すのに足りない測定の名前 */
export const NEED_LABELS: Record<QuestionNeed, MessageKey> = {
  breath: '換気の値(呼吸が 1 回終わるまで待つ)',
  insp_hold: '吸気ホールドでプラトー圧',
  exp_hold: '呼気ホールドで総 PEEP',
  square_flow: '矩形の量規定換気の吸気流量(VCV で流量の形を矩形に)',
  blood_gas: '血液ガス',
  leak_test: 'Y ピースをふさいだ吸気ホールド(リークテスト)',
  valid_values: '計算できる値(プラトー圧が総 PEEP より高くなるように測り直す)'
}
