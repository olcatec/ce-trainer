/**
 * 上下限の判定(純粋な関数)。コアにアラームが無いシミュレータは、これで外れた項目を知り、
 * 文と優先度を決めて MonitorFrame の alarms に入れる。数値の窓の反転にも使う。
 */
import type { MonitorFrame, MonitorLimits, MonitorNumericKey } from './types'

export interface MonitorLimitViolation {
  key: MonitorNumericKey
  /** 判定に使った値(abp・nibp は収縮期) */
  value: number
  /** 下限を下回ったか、上限を上回ったか */
  bound: 'low' | 'high'
  /** 外れた上下限の値 */
  limit: number
}

/** 判定に使う値。無ければ undefined(判定しない) */
export function limitValue(frame: MonitorFrame, key: MonitorNumericKey): number | undefined {
  switch (key) {
    case 'abp':
      return frame.abp?.sys
    case 'nibp':
      return frame.nibp?.sys
    default:
      return frame[key]
  }
}

/** 上下限を外れた項目の一覧(上下限の並びの順)。境の値ちょうどは外れていない扱い */
export function evaluateLimits(
  frame: MonitorFrame,
  limits: MonitorLimits | undefined
): MonitorLimitViolation[] {
  const out: MonitorLimitViolation[] = []
  if (!limits) return out
  for (const key of Object.keys(limits) as MonitorNumericKey[]) {
    const range = limits[key]
    const value = limitValue(frame, key)
    if (!range || value === undefined || !Number.isFinite(value)) continue
    if (range.low !== undefined && value < range.low) {
      out.push({ key, value, bound: 'low', limit: range.low })
    } else if (range.high !== undefined && value > range.high) {
      out.push({ key, value, bound: 'high', limit: range.high })
    }
  }
  return out
}
