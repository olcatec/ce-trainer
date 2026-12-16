/** 数値の窓の文(純粋な関数)。無い値は「--」 */
import type { MonitorFrame, MonitorNumericKey } from './types'

export interface TileText {
  /** 大きく出す値 */
  main: string
  /** 値の下に小さく出す文(動脈圧の平均・NIBP の測った時刻) */
  sub: string
}

const _NONE = '--'

function _round(value: number | undefined, digits = 0): string {
  if (value === undefined || !Number.isFinite(value)) return _NONE
  return value.toFixed(digits)
}

/** シミュレーションの時計(ms)を時:分:秒に */
export function formatClock(ms: number, seconds = true): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600) % 100
  const m = Math.floor(total / 60) % 60
  const s = total % 60
  const pad = (n: number): string => String(n).padStart(2, '0')
  return seconds ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}`
}

export function tileText(frame: MonitorFrame, key: MonitorNumericKey): TileText {
  switch (key) {
    case 'abp':
    case 'nibp': {
      const p = frame[key]
      if (!p) return { main: `${_NONE}/${_NONE}`, sub: `(${_NONE})` }
      const main = `${_round(p.sys)}/${_round(p.dia)}`
      const mean = `(${_round(p.mean)})`
      return key === 'nibp' && frame.nibp
        ? { main, sub: `${mean} ${formatClock(frame.nibp.measuredAtMs, false)}` }
        : { main, sub: mean }
    }
    case 'temp':
      return { main: _round(frame.temp, 1), sub: '' }
    default:
      return { main: _round(frame[key]), sub: '' }
  }
}

/** 上下限の小さな表示(上限・下限。無い側は「--」) */
export function limitText(
  range: { low?: number; high?: number } | undefined,
  key: MonitorNumericKey
): [string, string] {
  const digits = key === 'temp' ? 1 : 0
  return [_round(range?.high, digits), _round(range?.low, digits)]
}
