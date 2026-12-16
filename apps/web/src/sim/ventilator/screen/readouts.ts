/**
 * 呼吸器の画面の測定値とホールドの結果(純粋な関数)。値はコアのもの(画面で計算しない)を、実機と同じ刻みにするだけ。
 * 圧は整数の cmH2O(基礎の課題の計算の正解と同じ刻み)。測定値のそばにアラームの上下限を小さく出す(複数社に共通の作法)。
 * 基礎の課題で計算の問いを出している間は、その量の呼吸器の計算値を隠す
 * (docs/specs/ventilator-screen.md「基礎の課題の問いと測定値の表示」)
 */
import type { View } from '../types'
import { cmH2O, litersPerMin } from './format'

export type ReadoutKey =
  | 'ppeak'
  | 'pmean'
  | 'peep'
  | 'vte'
  | 'mve'
  | 'ftot'
  | 'fio2'
  | 'flow'
  | 'pplat'
  | 'cstat'
  | 'rinsp'
  | 'peepi'
  | 'peeptot'
  | 'p01'

export interface Readout {
  key: ReadoutKey
  label: string
  unit: string
  /** 値(無ければ「--」・隠すときは「***」) */
  value: string
  /** アラームの上限・下限(無ければ空) */
  limits: string
  /** ホールドの「圧が安定しない」の印 */
  unstable: boolean
  /** 計算の問いを出している間で隠した */
  hidden: boolean
  /** 出さない(設定の吸気流量は量規定の矩形のときだけ) */
  absent: boolean
}

/**
 * 測定値の欄(波形の右に縦一列。上から並べる)。名前は多くの機種で通じる略号。
 * 臨床的に重要で、アラームの上下限を持つ値(気道内圧のピーク・PEEP・呼気の 1 回換気量・分時換気量・呼吸回数)を
 * 大きく、補う値(平均気道内圧・設定の吸気流量)を小さく下に出す(2026-12-14 オーナー指示)。
 * 並びは 圧(ピーク → PEEP)→ 量(VTe → MVe)→ 回数。多くの機種の測定値の欄と同じ順の考え方
 */
export const MAIN_READOUTS: ReadonlyArray<readonly [ReadoutKey, string, string]> = [
  ['ppeak', 'Ppeak', 'cmH2O'],
  ['peep', 'PEEP', 'cmH2O'],
  ['vte', 'VTe', 'mL'],
  ['mve', 'MVe', 'L/min'],
  ['ftot', 'fTotal', '/min'],
  ['fio2', 'FiO2', '%'],
  ['pmean', 'Pmean', 'cmH2O'],
  ['flow', 'Flow set', 'L/min']
]

/** 大きく出す測定値 */
export const BIG_READOUTS: ReadonlySet<ReadoutKey> = new Set([
  'ppeak',
  'peep',
  'vte',
  'mve',
  'ftot',
  'fio2'
])

/** ホールドの結果の欄 */
export const HOLD_READOUTS: ReadonlyArray<readonly [ReadoutKey, string, string]> = [
  ['pplat', 'Pplat', 'cmH2O'],
  ['cstat', 'Cstat', 'mL/cmH2O'],
  ['rinsp', 'Rinsp', 'cmH2O/(L/s)'],
  ['peepi', 'PEEPi', 'cmH2O'],
  ['peeptot', 'PEEPtot', 'cmH2O'],
  ['p01', 'P0.1', 'cmH2O']
]

/** 計算の問いの量 → 隠す測定値(呼吸器が測った量から自分で計算した値。手計算の正解と数 % 違うため) */
const _HIDE: Record<string, ReadoutKey[]> = {
  static_compliance: ['cstat'],
  circuit_compliance: ['cstat'],
  airway_resistance: ['rinsp'],
  time_constant: ['cstat', 'rinsp'],
  intrinsic_peep: ['peepi'],
  minute_ventilation: ['mve']
}

const _NONE = '--'
const _HIDDEN = '***'

/** 隠す測定値。計算の問いのうち、まだ答えていないもの(出す前・先に測定が要る・出している間)の量 */
export function hiddenReadouts(view: Pick<View, 'questions'>): Set<ReadoutKey> {
  const hidden = new Set<ReadoutKey>()
  for (const question of view.questions) {
    if (question['kind'] !== 'calc') continue
    const status = question['status'] as { state?: string } | undefined
    if (status?.state === 'answered') continue
    for (const key of _HIDE[String(question['quantity'])] ?? []) hidden.add(key)
  }
  return hidden
}

function _int(value: number | null | undefined, divisor = 1): string {
  return value === null || value === undefined ? _NONE : String(Math.round(value / divisor))
}

function _range(
  high: number | undefined,
  low: number | undefined,
  divisor: number,
  digits = 0
): string {
  const text = (value: number | undefined, off: boolean) =>
    value === undefined ? '' : off && value === 0 ? '-' : (value / divisor).toFixed(digits)
  const top = text(high, false)
  const bottom = text(low, true)
  if (!top && !bottom) return ''
  return `${top || '-'} / ${bottom || '-'}`
}

function _values(view: View): Record<ReadoutKey, string> {
  const b = view.last_breath
  const m = view.measured as Record<string, number | null | undefined> | undefined
  const mve = view.trend?.minute_volume_mlpm
  return {
    ppeak: cmH2O(b?.peak_ccm),
    pmean: cmH2O(b?.mean_ccm),
    peep: cmH2O(b?.peep_ccm),
    vte: _int(b?.vte_ml),
    mve: litersPerMin(mve),
    ftot: _int(view.trend?.rate_total_bpm),
    // 送っている酸素濃度: 酸素 100 % の間は 100、ほかは設定(コアの effective_fio2 と同じ。回路外れでも呼吸器が送るのは設定の濃度)
    // 送っている酸素濃度(コアの値。酸素の配管が外れれば 21・酸素 100 % の間は 100)
    fio2: _int(
      typeof view.fio2_delivered_pct === 'number'
        ? view.fio2_delivered_pct
        : view.o2_boost_left_ms !== null
          ? 100
          : view.settings.fio2_pct
    ),
    flow: _int(view.settings_flow_lpm),
    pplat: cmH2O(m?.['pplat_ccm']),
    cstat: _int(m?.['cstat_ulpc'], 1000),
    rinsp: _int(m?.['rinsp_cres'], 100),
    peepi: cmH2O(m?.['intrinsic_peep_ccm']),
    peeptot: cmH2O(m?.['total_peep_ccm']),
    p01: cmH2O(m?.['p01_ccm'])
  }
}

function _limits(view: View): Partial<Record<ReadoutKey, string>> {
  const l = view.alarm_limits
  return {
    ppeak: _range(l['paw_high_ccm'], l['paw_low_ccm'], 100),
    vte: _range(l['vt_high_ml'], l['vt_low_ml'], 1),
    mve: _range(l['mv_high_mlpm'], l['mv_low_mlpm'], 1000, 1),
    ftot: _range(l['rate_high_bpm'], undefined, 1)
  }
}

/** 測定値とホールドの結果を、欄の並びで返す */
export function ventReadouts(view: View): { main: Readout[]; hold: Readout[] } {
  const values = _values(view)
  const limits = _limits(view)
  const hidden = hiddenReadouts(view)
  const m = view.measured as Record<string, boolean | null | undefined> | undefined
  const insp = m?.['insp_hold_unstable'] === true
  const exp = m?.['exp_hold_unstable'] === true
  const unstable: Partial<Record<ReadoutKey, boolean>> = {
    pplat: insp,
    cstat: insp,
    rinsp: insp,
    peepi: exp,
    peeptot: exp
  }
  // PRVC は「設定流量」の行に、調整圧(PEEP からの高さ。実機の多くが出す)を出す
  const regulated = typeof view.regulated_ccm === 'number' ? view.regulated_ccm : null
  const make = ([key, baseLabel, baseUnit]: readonly [ReadoutKey, string, string]): Readout => {
    const prvcRow = key === 'flow' && regulated !== null
    const label = prvcRow ? 'Pinsp' : baseLabel
    const unit = prvcRow ? 'cmH2O' : baseUnit
    const isHidden = hidden.has(key)
    return {
      key,
      label,
      unit,
      value: isHidden ? _HIDDEN : prvcRow ? cmH2O(regulated) : values[key],
      limits: limits[key] ?? '',
      unstable: !isHidden && values[key] !== _NONE && unstable[key] === true,
      hidden: isHidden,
      absent: key === 'flow' && view.settings_flow_lpm === null && regulated === null
    }
  }
  return { main: MAIN_READOUTS.map(make), hold: HOLD_READOUTS.map(make) }
}
