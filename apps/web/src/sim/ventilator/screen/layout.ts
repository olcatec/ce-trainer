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
  /** 設定 / アラーム / 操作 の切り替え(スマホだけ。PC は 3 つを 1 つの区画にまとめるので無い) */
  tabs: Box | null
  /** 受け付けなかった理由・未確定の数 */
  message: Box
  /** 選んだ項目の調整(値・スライダー・増減・確定) */
  adjust: Box
  /** ホールド・P0.1(PC はいつも・スマホは「操作」のタブで調整の区画の場所に) */
  actions: Box
  /** 設定値の列(1 辺に並べる。スマホは設定とアラームのタブで切り替えて使う) */
  tiles: Box
  /** アラームの上下限の列(PC だけ。スマホは tiles を使う) */
  alarmTiles: Box | null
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
  /** 呼吸器の画面の上の段(モード・アラームの文・右上に消音と酸素 100 % のボタン) */
  header: Box
  lanes: LaneSpec[]
  /** 測定値の欄(波形の右に縦一列。PC もスマホも。2026-12-14 オーナー指示) */
  readouts: Box
  /** ホールドの結果の窓(測った直後だけ出す。波形の上に重ねる) */
  holdPopup: Box
  panel: Box
  panelBoxes: PanelBoxes
  /** 字の大きさ(compact はキャンバスを縮めて出すので大きめ)。big は臨床的に重要な測定値 */
  font: { label: number; value: number; small: number; header: number; big: number }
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
  topHeight: 1304,
  panelHeight: 0,
  monitor: { x: 8, y: 8, width: 1184, height: 408 },
  vent: { x: 8, y: 424, width: 1184, height: 444 },
  header: { x: 8, y: 424, width: 1184, height: 48 },
  lanes: _lanes(3, 64, 482, 776, 128),
  readouts: { x: 856, y: 480, width: 328, height: 384 },
  holdPopup: { x: 360, y: 616, width: 480, height: 240 },
  panel: { x: 8, y: 876, width: 1184, height: 420 },
  panelBoxes: {
    tabs: null,
    message: { x: 20, y: 884, width: 1160, height: 36 },
    adjust: { x: 20, y: 924, width: 800, height: 130 },
    actions: { x: 836, y: 924, width: 344, height: 130 },
    tiles: { x: 20, y: 1082, width: 1160, height: 96 },
    alarmTiles: { x: 20, y: 1204, width: 1160, height: 84 },
    maxColumns: 12
  },
  font: { label: 18, value: 30, small: 16, header: 24, big: 44 }
}

const _COMPACT: VentLayout = {
  kind: 'compact',
  width: 720,
  topHeight: 712,
  panelHeight: 624,
  monitor: { x: 8, y: 8, width: 704, height: 320 },
  vent: { x: 8, y: 336, width: 704, height: 368 },
  header: { x: 8, y: 336, width: 704, height: 52 },
  lanes: _lanes(2, 56, 396, 440, 152),
  readouts: { x: 508, y: 394, width: 196, height: 304 },
  holdPopup: { x: 56, y: 468, width: 440, height: 228 },
  panel: { x: 8, y: 720, width: 704, height: 608 },
  panelBoxes: {
    tabs: { x: 20, y: 732, width: 680, height: 48 },
    message: { x: 20, y: 786, width: 680, height: 36 },
    adjust: { x: 20, y: 826, width: 680, height: 182 },
    actions: { x: 20, y: 826, width: 680, height: 120 },
    tiles: { x: 20, y: 1018, width: 680, height: 300 },
    alarmTiles: null,
    maxColumns: 4
  },
  font: { label: 17, value: 30, small: 15, header: 24, big: 34 }
}

/**
 * 指で押す的の最小の大きさ(論理の px)。キャンバスは CSS で縮んで出る(スマホの 390 px で約 0.53 倍、
 * PC の 1024 px で約 0.56 倍)ので、どちらも 44 CSS px 以上になる大きさ。見た目より小さいボタンは、当たりの範囲だけ広げる(parts.ts の widenHitArea)
 */
export const MIN_TOUCH: Record<ScreenLayout, number> = { wide: 80, compact: 84 }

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
