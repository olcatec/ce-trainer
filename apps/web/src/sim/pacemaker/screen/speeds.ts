/**
 * バーチャルペースメーカーの速さとペーパースピード(2026-12-20 オーナー指示)。
 * 速さは 1/4・1/2・1・2 倍。ペーパースピードは心電計・モニターで一般的な 6.25・12.5・25・50 mm/s に、
 * 細かく見るための 100 mm/s を足す。25 mm/s のとき、波形の幅は 6 秒(LAYOUT.windowMs)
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

/** いちばん遅いペーパースピードの幅(波形をためておく長さ) */
export const MAX_WINDOW_MS = windowForPaperSpeed(6.25)
