/**
 * バーチャルペースメーカプログラマの速さとペーパースピード(2026-12-20 オーナー指示)。
 * 速さは 1/4・1/2・1・2 倍。ペーパースピードは心電計・モニターで一般的な 6.25・12.5・25・50 mm/s に、
 * 細かく見るための 100 mm/s を足す。バーチャルペースメーカプログラマは実寸(windowForPhysical)、実寸にしないときは
 * 25 mm/s で波形の幅が 6 秒(LAYOUT.windowMs)
 */
import type { DropdownOption } from './dropdown'
import { LAYOUT } from './theme'

export const VIRTUAL_SPEEDS: readonly DropdownOption<number>[] = [
  { value: 0.25, label: '×1/4' },
  { value: 0.5, label: '×1/2' },
  { value: 1, label: '×1' },
  { value: 2, label: '×2' }
]

/** 基準のペーパースピード(mm/s) */
export const BASE_PAPER_SPEED = 25

export const PAPER_SPEEDS: readonly DropdownOption<number>[] = [6.25, 12.5, 25, 50, 100].map(
  value => ({ value, label: `${value} mm/s` })
)

/** ペーパースピードのときの、波形の幅に当たる時間(ms) */
export function windowForPaperSpeed(mmPerSecond: number): number {
  return Math.round((LAYOUT.windowMs * BASE_PAPER_SPEED) / mmPerSecond)
}

/**
 * 実寸のときの、波形の幅に当たる時間(ms)。`widthPx` は波形の幅、`pxPerMm` は 1 mm に当たる px
 * (どちらも同じ論理の px。2026-12-20 オーナー決定: いつも実寸)
 */
export function windowForPhysical(widthPx: number, pxPerMm: number, mmPerSecond: number): number {
  return Math.round((widthPx / pxPerMm / mmPerSecond) * 1000)
}

/** 体表心電図の感度(mm/mV)。実寸のときに使う(2026-12-20 オーナー決定: 心電計の 1/2 感度) */
export const ECG_MM_PER_MV = 5
/** 体表心電図のレーンが低くて 5 mm/mV では QRS が収まらないときの感度(心電計の 1/4 感度) */
export const ECG_MM_PER_MV_LOW = 2.5
/** 収まるかを見る振れ(mV)。ふだんの QRS とペーシングの QRS(約 1.2 mV)が入れば足りる */
export const ECG_FIT_MV = 1.2

/**
 * 波形をためておく長さ(ms)。実寸では、PC の広い画面を 6.25 mm/s にすると 50 秒ほどになるので、
 * それが入る長さにする(これより長い幅は、この長さで切る)
 */
export const MAX_WINDOW_MS = 60000
