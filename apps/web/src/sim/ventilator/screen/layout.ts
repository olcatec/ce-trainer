/**
 * 人工呼吸器マスターの PixiJS のキャンバスの配置(論理の px。docs/specs/ventilator-screen.md「配置」)。
 * キャンバスは 1 つで、上から 生体情報モニタ → 呼吸器の画面 → 操作パネル。
 * wide(PC): 呼吸器の波形は 3 段(気道内圧・流量・換気量)で、測定値は右に縦一列。操作パネルはいつも出す。
 * compact(スマホの縦向き): 波形は 2 段(気道内圧・流量)で、測定値は下に並べる。操作パネルは「操作」のタブのときだけ
 */
import { THEME } from '@/sim/pacemaker/screen/theme'

export type ScreenLayout = 'wide' | 'compact'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** 呼吸器の波形の 1 段(take_samples のチャンネル 0〜2) */
export interface LaneSpec {
  channel: 0 | 1 | 2
  label: string
  unit: string
  color: number
  low: number
  high: number
  box: Box
}

export interface VentLayout {
  width: number
  /** いつも描く部分の高さ(compact はモニターと呼吸器の画面。wide は操作パネルまで含めた全体) */
  topHeight: number
  /** 「操作」のタブのときだけ足す操作パネルの高さ(wide は 0) */
  panelHeight: number
  monitor: Box
  vent: Box
  /** 呼吸器の画面の上の段(モード・アラームの文) */
  header: Box
  lanes: LaneSpec[]
  /** 測定値の欄と、その列の数 */
  numerics: Box & { columns: number }
  panel: Box
}

/** 波形の色と目盛りの範囲(骨組みの仮。手順 3 で呼吸器の画面の作法から決め直す) */
const _LANES: Array<Omit<LaneSpec, 'box'>> = [
  { channel: 0, label: 'Paw', unit: 'cmH2O', color: 0xfbbf24, low: -5, high: 40 },
  { channel: 1, label: 'Flow', unit: 'L/min', color: 0x5eead4, low: -90, high: 90 },
  { channel: 2, label: 'Vol', unit: 'mL', color: 0xc4b5fd, low: -50, high: 800 }
]

function _lanes(count: number, x: number, y: number, width: number, height: number): LaneSpec[] {
  return _LANES.slice(0, count).map((lane, i) => ({
    ...lane,
    box: { x, y: y + i * height, width, height: height - 6 }
  }))
}

const _WIDE: VentLayout = {
  width: 1200,
  topHeight: 1104,
  panelHeight: 0,
  monitor: { x: 8, y: 8, width: 1184, height: 352 },
  vent: { x: 8, y: 368, width: 1184, height: 420 },
  header: { x: 8, y: 368, width: 1184, height: 40 },
  lanes: _lanes(3, 20, 414, 880, 122),
  numerics: { x: 916, y: 414, width: 264, height: 366, columns: 1 },
  panel: { x: 8, y: 796, width: 1184, height: 300 }
}

const _COMPACT: VentLayout = {
  width: 720,
  topHeight: 760,
  panelHeight: 600,
  monitor: { x: 8, y: 8, width: 704, height: 320 },
  vent: { x: 8, y: 336, width: 704, height: 416 },
  header: { x: 8, y: 336, width: 704, height: 40 },
  lanes: _lanes(2, 16, 380, 688, 122),
  numerics: { x: 16, y: 626, width: 688, height: 120, columns: 4 },
  panel: { x: 8, y: 768, width: 704, height: 584 }
}

export function ventLayout(layout: ScreenLayout): VentLayout {
  return layout === 'wide' ? _WIDE : _COMPACT
}

/** キャンバスの論理の高さ(compact は操作パネルを出すときだけ伸ばす) */
export function canvasHeight(layout: ScreenLayout, showPanel: boolean): number {
  const spec = ventLayout(layout)
  return spec.topHeight + (showPanel ? spec.panelHeight : 0)
}

/** 区画の枠の色(モニターと呼吸器は別の機械として描く) */
export const FRAME = { fill: THEME.card, border: THEME.border, monitorFill: 0x02040a } as const
