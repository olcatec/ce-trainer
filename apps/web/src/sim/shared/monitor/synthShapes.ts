/**
 * 表示だけの波形の 1 拍の形(純粋な関数)。拍の始まりからの時間(ms)と拍の長さ(ms)から値を返す。
 * 生理のモデルではなく、見た目の形。拍の長さに合わせて、QT と収縮の時間を縮める(Bazett に近い √ の縮め方)
 */

function _gauss(t: number, center: number, sigma: number): number {
  const z = (t - center) / sigma
  return Math.exp(-0.5 * z * z)
}

/** 拍の長さによる時間の縮め方(1 秒の拍で 1) */
export function beatScale(periodMs: number): number {
  return Math.min(1.3, Math.max(0.5, Math.sqrt(periodMs / 1000)))
}

/** 拍の始まりから R 波の頂点までの時間(ms) */
export function rPeakMs(periodMs: number): number {
  return 170 * beatScale(periodMs)
}

/** 心電図(II 誘導の形。mV)。P → QRS → T。`rAmp` は R 波の高さ */
export function ecgShape(tMs: number, periodMs: number, rAmp = 1): number {
  const k = beatScale(periodMs)
  const r = rPeakMs(periodMs)
  return (
    0.14 * _gauss(tMs, 70 * k, 18 * k) -
    0.12 * rAmp * _gauss(tMs, r - 22, 7) +
    rAmp * _gauss(tMs, r, 8) -
    0.26 * rAmp * _gauss(tMs, r + 22, 8) +
    0.3 * _gauss(tMs, r + 260 * k, 45 * k)
  )
}

/**
 * 圧の波の形(0〜1)。立ち上がりの始まりで 0、頂点で 1、次の立ち上がりの直前で 0 に戻る。
 * `tMs` は立ち上がりの始まりからの時間。`notch` は重複切痕の深さ(脈波は浅く)
 */
export function pressureShape(
  tMs: number,
  periodMs: number,
  riseMs: number,
  notch: number
): number {
  const k = beatScale(periodMs)
  const rise = Math.min(riseMs * k, periodMs * 0.4)
  if (tMs <= 0) return 0
  if (tMs < rise) return 0.5 - 0.5 * Math.cos((Math.PI * tMs) / rise)
  const tau = periodMs * 0.38
  const tail = Math.exp(-(periodMs - rise) / tau)
  const decay = (Math.exp(-(tMs - rise) / tau) - tail) / (1 - tail)
  const notchAt = rise + 190 * k
  const bump =
    -notch * _gauss(tMs, notchAt, 14 * k) + notch * 0.7 * _gauss(tMs, notchAt + 40 * k, 30 * k)
  // 切痕のふくらみが頂点を超えない・終わりで 0 に戻るように
  return Math.min(1, Math.max(0, decay + bump * Math.min(1, (periodMs - tMs) / (80 * k))))
}

/** R 波から圧の立ち上がりまでの時間(ms)。動脈圧と脈波 */
export const PULSE_DELAY_MS = { abp: 140, pleth: 230 } as const
