/**
 * 人工呼吸器マスターの PixiJS のキャンバスの配置(論理の px。docs/specs/ventilator-screen.md「配置」)。
 * キャンバスは 1 つで、上から 生体情報モニタ → 呼吸器の画面 → 操作パネル。
 * wide(PC): 呼吸器の波形は 3 段(気道内圧・流量・換気量)で、測定値は右に縦一列。操作パネルはいつも出す。
 * compact(スマホの縦向き): 波形は 2 段(気道内圧・流量)で、測定値は下に並べる。操作パネルは「操作」のタブのときだけ。
 * 高さを変えたら VentStage.vue のキャンバスの縦横比(aspect-[…])も直す
 */
import { VENT_THEME } from './ventTheme'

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
  box: Box
}

/** 操作パネルの中の区画 */
export interface PanelBoxes {
  /** 設定 / アラーム の切り替え */
  tabs: Box
  /** 受け付けなかった理由・未確定の数 */
  message: Box
  /** 選んだ項目の調整(値・スライダー・増減・確定) */
  adjust: Box
  /** ホールド・P0.1・消音・酸素 100 % */
  actions: Box
  /** 設定値の列(1 辺に並べる) */
  tiles: Box
  /** 設定値の列の最大の列数 */
  maxColumns: number
}

export interface VentLayout {
  kind: ScreenLayout
  width: number
  /** いつも描く部分の高さ(compact はモニターと呼吸器の画面。wide は操作パネルまで含めた全体) */
  topHeight: number
  /** 「操作」のタブのときだけ足す操作パネルの高さ(wide は 0) */
  panelHeight: number
  monitor: Box
  vent: Box
  /** 呼吸器の画面の上の段(モード・アラームの文・消音の残り) */
  header: Box
  lanes: LaneSpec[]
  /** 測定値(上)とホールドの結果(下)の欄、それぞれの列の数 */
  readouts: Box & { columns: number; holdColumns: number; mainShare: number }
  panel: Box
  panelBoxes: PanelBoxes
  /** 字の大きさ(compact はキャンバスを縮めて出すので大きめ) */
  font: { label: number; value: number; small: number; header: number }
}

/** 波形の名前と色(名前は多くの機種で通じる略号。色は独自) */
const _LANES: Array<Omit<LaneSpec, 'box'>> = [
  { channel: 0, label: 'Paw', unit: 'cmH2O', color: VENT_THEME.paw },
  { channel: 1, label: 'Flow', unit: 'L/min', color: VENT_THEME.flow },
  { channel: 2, label: 'Vol', unit: 'mL', color: VENT_THEME.volume }
]

function _lanes(count: number, x: number, y: number, width: number, height: number): LaneSpec[] {
  return _LANES.slice(0, count).map((lane, i) => ({
    ...lane,
    box: { x, y: y + i * height, width, height: height - 8 }
  }))
}

const _WIDE: VentLayout = {
  kind: 'wide',
  width: 1200,
  topHeight: 1164,
  panelHeight: 0,
  monitor: { x: 8, y: 8, width: 1184, height: 352 },
  vent: { x: 8, y: 368, width: 1184, height: 444 },
  header: { x: 8, y: 368, width: 1184, height: 46 },
  lanes: _lanes(3, 64, 424, 836, 126),
  readouts: {
    x: 916,
    y: 424,
    width: 264,
    height: 380,
    columns: 2,
    holdColumns: 2,
    mainShare: 0.58
  },
  panel: { x: 8, y: 820, width: 1184, height: 336 },
  panelBoxes: {
    tabs: { x: 20, y: 830, width: 300, height: 40 },
    message: { x: 336, y: 830, width: 844, height: 40 },
    adjust: { x: 20, y: 878, width: 740, height: 130 },
    actions: { x: 772, y: 878, width: 408, height: 130 },
    tiles: { x: 20, y: 1018, width: 1160, height: 130 },
    maxColumns: 8
  },
  font: { label: 16, value: 30, small: 14, header: 24 }
}

const _COMPACT: VentLayout = {
  kind: 'compact',
  width: 720,
  topHeight: 904,
  panelHeight: 624,
  monitor: { x: 8, y: 8, width: 704, height: 320 },
  vent: { x: 8, y: 336, width: 704, height: 560 },
  header: { x: 8, y: 336, width: 704, height: 52 },
  lanes: _lanes(2, 60, 396, 644, 126),
  readouts: { x: 16, y: 650, width: 688, height: 240, columns: 4, holdColumns: 3, mainShare: 0.5 },
  panel: { x: 8, y: 912, width: 704, height: 608 },
  panelBoxes: {
    tabs: { x: 20, y: 924, width: 680, height: 48 },
    message: { x: 20, y: 978, width: 680, height: 36 },
    adjust: { x: 20, y: 1018, width: 680, height: 182 },
    actions: { x: 20, y: 1208, width: 680, height: 60 },
    tiles: { x: 20, y: 1276, width: 680, height: 236 },
    maxColumns: 4
  },
  font: { label: 17, value: 30, small: 15, header: 24 }
}

export function ventLayout(layout: ScreenLayout): VentLayout {
  return layout === 'wide' ? _WIDE : _COMPACT
}

/** キャンバスの論理の高さ(compact は操作パネルを出すときだけ伸ばす) */
export function canvasHeight(layout: ScreenLayout, showPanel: boolean): number {
  const spec = ventLayout(layout)
  return spec.topHeight + (showPanel ? spec.panelHeight : 0)
}

/** 設定値の列の格子(列の数・行の数)。1 行に収まらなければ折り返す */
export function tileGrid(count: number, maxColumns: number): { columns: number; rows: number } {
  if (count <= 0) return { columns: 1, rows: 1 }
  const rows = Math.ceil(count / maxColumns)
  const columns = Math.ceil(count / rows)
  return { columns, rows }
}

/** 区画の枠の色(モニターと呼吸器は別の機械として描く) */
export const FRAME = {
  fill: VENT_THEME.screen,
  panelFill: VENT_THEME.card,
  border: VENT_THEME.border,
  monitorFill: 0x02040a
} as const
