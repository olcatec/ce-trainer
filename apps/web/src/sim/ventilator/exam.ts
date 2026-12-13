/**
 * 検査のパネル(components/ventilator/VentExamPanel.vue)が使う、表示のための計算。
 * 血液ガスの記録(コアの view.blood_gases)の時刻の表し方・正常範囲の判定・その時の設定の並べ方・トレンドの点の位置。
 * 値はコアの整数の単位(名前の末尾)のまま受け取る(docs/models/ventilator.md「検査の記録」)。
 */
import type { BloodGasRecord, RecordSettings, VentMode } from './types'

/** 時刻の符号つきの分(「−20」「+3」)。症例の前の結果は負、プレイ中の結果は 0 からの +。マイナスは U+2212 */
export function signedMinutes(record: { at_min: number; source: string }): string {
  if (record.source === 'history' || record.at_min < 0) return `−${Math.abs(record.at_min)}`
  return `+${record.at_min}`
}

/** 結果が出るまでの残り(シミュレーションの時計)を「1:45」の形で。切り上げの秒 */
export function formatRemaining(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** P/F 比(mmHg)。コアの records::pf_ratio と同じ丸め(PaO2 ÷ 酸素濃度。酸素濃度は 1 % 以上) */
export function pfRatio(pao2_dmmhg: number, fio2_pct: number): number {
  return Math.round((pao2_dmmhg * 10) / Math.max(1, fio2_pct))
}

export type GasItemId = 'ph' | 'paco2' | 'pao2' | 'hco3' | 'be' | 'sao2' | 'pf'
export type RangeFlag = 'high' | 'low' | null

export interface GasItem {
  id: GasItemId
  /** 表に出す名前(略語。訳さない) */
  name: string
  unit: string
  /** 表示の単位の値 */
  value: number
  /** 表示の文字列(桁をそろえる) */
  text: string
  flag: RangeFlag
}

interface ItemSpec {
  id: GasItemId
  name: string
  unit: string
  digits: number
  read: (record: BloodGasRecord) => number
  /** 正常範囲(表示の単位)。片側だけのものもある */
  min?: number
  max?: number
}

/**
 * 正常範囲(成人の動脈血。教科書の一般的な値)。SaO2 は下限だけ、P/F 比は 300 未満を「低」
 * (酸素化の障害の目安。ARDS の基準の境目)にする
 */
const ITEMS: readonly ItemSpec[] = [
  { id: 'ph', name: 'pH', unit: '', digits: 2, read: r => r.ph_milli / 1000, min: 7.35, max: 7.45 },
  {
    id: 'paco2',
    name: 'PaCO2',
    unit: 'mmHg',
    digits: 1,
    read: r => r.paco2_dmmhg / 10,
    min: 35,
    max: 45
  },
  {
    id: 'pao2',
    name: 'PaO2',
    unit: 'mmHg',
    digits: 1,
    read: r => r.pao2_dmmhg / 10,
    min: 80,
    max: 100
  },
  {
    id: 'hco3',
    name: 'HCO3⁻',
    unit: 'mmol/L',
    digits: 1,
    read: r => r.hco3_dmmol / 10,
    min: 22,
    max: 26
  },
  { id: 'be', name: 'BE', unit: 'mmol/L', digits: 1, read: r => r.be_dmmol / 10, min: -2, max: 2 },
  { id: 'sao2', name: 'SaO2', unit: '%', digits: 1, read: r => r.sao2_permil / 10, min: 95 },
  { id: 'pf', name: 'P/F', unit: 'mmHg', digits: 0, read: r => r.pf_ratio, min: 300 }
]

/** 正常範囲の判定(境目の値は正常) */
export function rangeFlag(value: number, range: { min?: number; max?: number }): RangeFlag {
  if (range.min !== undefined && value < range.min) return 'low'
  if (range.max !== undefined && value > range.max) return 'high'
  return null
}

/** 正常範囲の表示(「7.35–7.45」「95 以上」の値の部分。「以上」は画面で t を通す) */
export function rangeText(id: GasItemId): { min?: string; max?: string } {
  const spec = ITEMS.find(item => item.id === id)
  if (!spec) return {}
  const show = (value: number | undefined) =>
    value === undefined ? undefined : _fixed(value, spec.id === 'ph' ? 2 : 0)
  return { min: show(spec.min), max: show(spec.max) }
}

function _fixed(value: number, digits: number): string {
  // マイナスは U+2212(表の桁を読みやすく)
  const text = value.toFixed(digits)
  return text.startsWith('-') ? `−${text.slice(1)}` : text
}

/** 1 件の血液ガスの、表に出す項目(pH・PaCO2・PaO2・HCO3・BE・SaO2・P/F 比の順) */
export function gasItems(record: BloodGasRecord): GasItem[] {
  return ITEMS.map(spec => {
    const value = spec.read(record)
    const digits = spec.id === 'ph' ? 3 : spec.digits
    return {
      id: spec.id,
      name: spec.name,
      unit: spec.unit,
      value,
      text: _fixed(value, digits),
      flag: rangeFlag(value, spec)
    }
  })
}

/** モードの表示名(コアのモードの名前から) */
export function modeLabel(mode: VentMode): string {
  switch (mode) {
    case 'SIMV_VC':
      return 'SIMV(VC)'
    case 'SIMV_PC':
      return 'SIMV(PC)'
    default:
      return mode
  }
}

export type SettingId =
  'vt' | 'pinsp' | 'ps' | 'rate' | 'peep' | 'aprv_high' | 'aprv_low' | 'ipap' | 'epap'

/** その時の主な設定(コアが記録に入れた項目だけ。圧は整数の cmH2O) */
export function settingParts(settings: RecordSettings): { id: SettingId; value: number }[] {
  const cm = (ccm: number) => Math.round(ccm / 100)
  const parts: { id: SettingId; value: number | null | undefined }[] = [
    { id: 'vt', value: settings.vt_ml },
    { id: 'pinsp', value: settings.pinsp_ccm == null ? null : cm(settings.pinsp_ccm) },
    { id: 'ps', value: settings.ps_ccm == null ? null : cm(settings.ps_ccm) },
    { id: 'rate', value: settings.rate_bpm },
    { id: 'peep', value: settings.peep_ccm == null ? null : cm(settings.peep_ccm) },
    { id: 'aprv_high', value: settings.aprv_high_ccm == null ? null : cm(settings.aprv_high_ccm) },
    { id: 'aprv_low', value: settings.aprv_low_ccm == null ? null : cm(settings.aprv_low_ccm) },
    { id: 'ipap', value: settings.ipap_ccm == null ? null : cm(settings.ipap_ccm) },
    { id: 'epap', value: settings.epap_ccm == null ? null : cm(settings.epap_ccm) }
  ]
  return parts.filter((part): part is { id: SettingId; value: number } => part.value != null)
}

/** 時刻の順に並べた写し(同じ分なら採った刻みの順。コアも時刻の順で返すが、画面でも崩さない) */
export function sortByTime<T extends { at_min: number; tick: number | null }>(records: T[]): T[] {
  return records
    .map((record, index) => ({ record, index }))
    .sort(
      (a, b) =>
        a.record.at_min - b.record.at_min ||
        (a.record.tick ?? -1) - (b.record.tick ?? -1) ||
        a.index - b.index
    )
    .map(item => item.record)
}

/**
 * トレンドのグラフの横の位置(0〜1)。時刻に比例させると、前日の結果と直前の結果で点が重なるので、
 * 時刻の比例と等間隔を半分ずつ混ぜる(順番は崩れず、隣との間は等間隔の半分より狭くならない)。
 * minutes は時刻の順に並んでいること
 */
export function trendXs(minutes: readonly number[]): number[] {
  const n = minutes.length
  if (n === 0) return []
  if (n === 1) return [0.5]
  const first = minutes[0] ?? 0
  const span = (minutes[n - 1] ?? 0) - first
  return minutes.map((minute, index) => {
    const even = index / (n - 1)
    const byTime = span > 0 ? (minute - first) / span : even
    return (even + byTime) / 2
  })
}

/**
 * 横軸の時刻の文字を出す点(重なるものは出さない)。最新を必ず出し、新しい方から、
 * 前に出した文字と minGap(0〜1 の幅)以上離れたものだけを出す
 */
export function labelVisible(xs: readonly number[], minGap: number): boolean[] {
  const shown = xs.map(() => false)
  let lastShown = Number.POSITIVE_INFINITY
  for (let index = xs.length - 1; index >= 0; index--) {
    const x = xs[index] ?? 0
    if (lastShown - x >= minGap) {
      shown[index] = true
      lastShown = x
    }
  }
  return shown
}

/** トレンドのグラフの縦の範囲(値と正常範囲が入り、上下に少し余白。幅は minSpan 以上) */
export function trendDomain(
  values: readonly number[],
  range: { min?: number; max?: number },
  minSpan: number
): { lo: number; hi: number } {
  const all = [...values, range.min, range.max].filter((v): v is number => v !== undefined)
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2
    lo = mid - minSpan / 2
    hi = mid + minSpan / 2
  }
  const margin = (hi - lo) * 0.1
  return { lo: lo - margin, hi: hi + margin }
}

/** グラフに描く項目と正常範囲(表示の単位) */
export const TREND_ITEMS: readonly {
  id: 'paco2' | 'pao2' | 'ph'
  name: string
  unit: string
  digits: number
  min: number
  max: number
  minSpan: number
  read: (record: BloodGasRecord) => number
}[] = [
  {
    id: 'paco2',
    name: 'PaCO2',
    unit: 'mmHg',
    digits: 0,
    min: 35,
    max: 45,
    minSpan: 20,
    read: r => r.paco2_dmmhg / 10
  },
  {
    id: 'pao2',
    name: 'PaO2',
    unit: 'mmHg',
    digits: 0,
    min: 80,
    max: 100,
    minSpan: 40,
    read: r => r.pao2_dmmhg / 10
  },
  {
    id: 'ph',
    name: 'pH',
    unit: '',
    digits: 2,
    min: 7.35,
    max: 7.45,
    minSpan: 0.15,
    read: r => r.ph_milli / 1000
  }
]
