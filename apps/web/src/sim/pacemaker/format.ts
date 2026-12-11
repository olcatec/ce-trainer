/** 整数の単位を、画面に出す文字列にする */

/** 0.01 V → "0.75 V" */
export function formatVolts(cv: number): string {
  return `${(cv / 100).toFixed(2)} V`
}

/** 1 µs → "0.40 ms" */
export function formatPulseWidth(us: number): string {
  return `${(us / 1000).toFixed(2)} ms`
}

/** 閾値は必ずパルス幅と並べる(パルス幅で閾値の電圧が変わるため)。"0.75 V / 0.40 ms" */
export function formatThreshold(cv: number, pulseWidthUs: number): string {
  return `${formatVolts(cv)} / ${formatPulseWidth(pulseWidthUs)}`
}

/** 1 µV → "2.0 mV" */
export function formatMillivolts(uv: number): string {
  // 1 mV 未満(心房の感度など)は 0.05 mV 刻みが見えるように 2 桁
  return `${(uv / 1000).toFixed(uv < 1000 && uv % 100 !== 0 ? 2 : 1)} mV`
}

/** 1 ms → "2.5 秒" */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} 秒`
}

/** 刻み(1 ms)→ "1:05" */
export function formatClock(tick: number): string {
  const seconds = Math.floor(tick / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** 範囲の中へ収める */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
