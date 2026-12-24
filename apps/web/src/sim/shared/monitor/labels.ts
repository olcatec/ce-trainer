/** 段と数値の窓のラベル・単位(文言のキー)と、段の縦の幅の決め方 */
import type { MonitorFrame, MonitorNumericKey, MonitorTextKey, MonitorTraceKind } from './types'

export const TRACE_LABEL: Record<MonitorTraceKind, MonitorTextKey> = {
  ecg: 'II',
  abp: 'ART',
  pleth: 'PLETH',
  co2: 'CO2',
  resp: 'RESP'
}

export const NUMERIC_LABEL: Record<MonitorNumericKey, [MonitorTextKey, MonitorTextKey]> = {
  hr: ['HR', 'bpm'],
  abp: ['ART', 'mmHg'],
  spo2: ['SpO2', '%'],
  etco2: ['EtCO2', 'mmHg'],
  rr: ['RR', '/min'],
  nibp: ['NIBP', 'mmHg'],
  temp: ['TEMP', '℃']
}

/** 段の縦の幅(下・上)と、左上に出す目盛りの文 */
export interface TraceRange {
  min: number
  max: number
  scale: string
}

function _step(value: number, steps: readonly number[]): number {
  return steps.find(step => step >= value) ?? steps[steps.length - 1] ?? value
}

/** いまの数値に合う縦の幅。動脈圧とカプノグラムは値に合わせて目盛りを切り替える */
export function traceRange(kind: MonitorTraceKind, frame: MonitorFrame | null): TraceRange {
  switch (kind) {
    case 'ecg':
      return { min: -0.5, max: 1.3, scale: '' }
    case 'pleth':
      return { min: 0, max: 1.05, scale: '' }
    case 'abp': {
      const top = _step((frame?.abp?.sys ?? 120) + 15, [100, 150, 200, 250, 300])
      return { min: 0, max: top, scale: `0-${top}` }
    }
    case 'co2': {
      const top = _step((frame?.etco2 ?? 35) + 5, [50, 75, 100])
      return { min: 0, max: top, scale: `0-${top}` }
    }
    case 'resp':
      return { min: -1, max: 1, scale: '' }
  }
}
