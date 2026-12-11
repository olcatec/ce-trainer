/**
 * 解説の推移のグラフ: リードの自動測定の推移(古い順)を、目安の範囲と照らして印を付ける。
 * 目安の値と出典は docs/models/pacemaker.md の「解説の図」(慢性期の経静脈の双極リード)
 */
import type { LeadTrend } from './scenarioDoc'
import type { Chamber } from './types'

export interface TrendRange {
  min?: number
  max?: number
}

/**
 * 目安。閾値は V(0.4 ms)、波高は mV、抵抗は Ω。
 * - 抵抗 200〜2000 Ω: Boston Scientific のペースメーカーのリファレンス ガイドの日々の測定の上下限・INGEVITY+ の植込みの値
 * - 波高 P 2.0 mV・R 5.0 mV 以上: 植込みのときの推奨(INGEVITY+)。これより低いと植込み後に下がって感知不全になりうる(ALTRUA の手引き)
 * - 閾値 心房 1.5 V・心室 1.0 V 以下: 植込みのときの推奨(INGEVITY+。0.5 ms の値)
 */
export const LEAD_RANGES = {
  threshold: { a: { max: 1.5 }, v: { max: 1.0 } },
  sensing: { a: { min: 2 }, v: { min: 5 } },
  impedance: { a: { min: 200, max: 2000 }, v: { min: 200, max: 2000 } }
} as const satisfies Record<string, Record<Chamber, TrendRange>>

/**
 * 前の回からこれ以上変わったら「急な変化」。
 * - 抵抗 30 %: 推移の急な相対的な変化は範囲の外より特異的(2017 HRS の合意文書)・30 % 以上の低下(Sharif ら 1998)
 * - 閾値 1 V: 日々の揺れは +1 V まで許す(Peng ら 2019)ので、それを超える上がり
 */
export const IMPEDANCE_CHANGE_RATIO = 0.3
export const THRESHOLD_RISE_V = 1

export type TrendKind = 'threshold' | 'sensing' | 'impedance'

export interface FlaggedValue {
  value: number
  flag?: 'above' | 'below' | 'jump_up' | 'jump_down'
}

const _outside = (value: number, range: TrendRange): FlaggedValue['flag'] =>
  range.max !== undefined && value > range.max
    ? 'above'
    : range.min !== undefined && value < range.min
      ? 'below'
      : undefined

/** 推移の値(グラフの単位)に印を付ける。範囲の外を先に、範囲の中でも急な変化には印 */
export function flagTrend(kind: TrendKind, chamber: Chamber, values: number[]): FlaggedValue[] {
  const range: TrendRange = LEAD_RANGES[kind][chamber]
  return values.map((value, index) => {
    const outside = _outside(value, range)
    if (outside) return { value, flag: outside }
    const previous = values[index - 1]
    if (previous === undefined || previous <= 0) return { value }
    if (kind === 'impedance' && Math.abs(value - previous) / previous > IMPEDANCE_CHANGE_RATIO)
      return { value, flag: value > previous ? 'jump_up' : 'jump_down' }
    if (kind === 'threshold' && value - previous > THRESHOLD_RISE_V)
      return { value, flag: 'jump_up' }
    return { value }
  })
}

/** シナリオの推移を、グラフの単位にする(閾値 V・波高 mV・抵抗 Ω) */
export function trendValues(trend: LeadTrend, kind: TrendKind): number[] {
  if (kind === 'threshold') return trend.threshold_cv.map(cv => cv / 100)
  if (kind === 'sensing') return trend.sensing_uv.map(uv => uv / 1000)
  return trend.impedance_ohm
}
