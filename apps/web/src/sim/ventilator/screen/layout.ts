/**
 * 人工呼吸器マスターの PixiJS のキャンバスの配置(論理の px。docs/specs/ventilator-screen.md「配置」)。
 * キャンバスは 1 つで、上から 生体情報モニタ → 呼吸器の画面 → 操作パネル。
 * wide(PC): 呼吸器の波形は 3 段(気道内圧・流量・換気量)で、測定値は右に縦一列。操作パネルはいつも出す。
 * compact(スマホの縦向き): 波形は 2 段(気道内圧・流量)で、測定値は右に縦一列。操作パネルは「操作」のタブのときだけ。
 * 「設定」「アラーム」の区画を開いている間(open)は、呼吸器の波形と測定値の区画を低くし、その分パネルを広く使う
 * (2026-12-14 オーナー指示。波形と重要な測定値は読める大きさのまま・右上の消音と酸素 100 % はいつも押せる)。
 * 閉じると(PC は「閉じる」・スマホは「操作」の区画か、ほかの下のタブ)元の大きさに戻す。
 * キャンバスの縦横比は canvasHeight から VentStage.vue が決める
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
  /** 区画のタブ(PC は「設定」「アラーム」の 2 つ・スマホは「設定」「アラーム」「操作」の 3 つ) */
  tabs: Box
  /** パネルを閉じるボタン(PC だけ。閉じると波形を元の大きさに戻す。スマホは「操作」の区画か下のタブで閉じる) */
  close: Box | null
  /** 受け付けなかった理由・未確定の数 */
  message: Box
  /** 選んだ項目の調整(値・スライダー・増減・確定) */
  adjust: Box
  /** ホールド・P0.1(PC はタブの右にいつも・スマホは「操作」の区画で)。横に 3 つ並べる */
  actions: Box
  /** 設定値の列 */
  tiles: Box
  /** アラームの上下限のバーの区画(alarmBarsView.ts。縦のバーを横に並べる) */
  bars: Box
  /** 設定値の列の最大の列数 */
  maxColumns: number
}

export interface VentLayout {
  kind: ScreenLayout
  /** 「設定」「アラーム」の区画を開いた配置(波形と測定値を低くし、パネルを広くする) */
  open: boolean
  /** 生体情報モニタを出すか(スマホで区画を開いている間は出さない。2026-12-15 オーナー指示) */
  showMonitor: boolean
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
  /**
   * ループ(P-V・F-V)の区画。PC は波形の右にいつも出す(2026-12-15 オーナー指示)。
   * スマホは null(「波形 / ループ」の切り替えで、波形の場所に出す)
   */
  loops: Box | null
  /** 測定値の欄(波形の右に縦一列。PC もスマホも。2026-12-14 オーナー指示) */
  readouts: Box
  /**
   * 測定値の欄の書き方。stacked: 重要な値を 2 行(名前と上下限 / 値)で大きく+補う値を小さく。
   * inline: 開いた配置で欄が低いとき。重要な値だけを 1 行(左に名前と上下限・右に値)で出す
   */
  readoutStyle: 'stacked' | 'inline'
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

const _MONITOR_WIDE: Box = { x: 8, y: 8, width: 1184, height: 408 }
const _HEADER_WIDE: Box = { x: 8, y: 424, width: 1184, height: 48 }
const _FONT_WIDE = { label: 18, value: 30, small: 16, header: 24 }

/**
 * 呼吸器の画面を dy だけ高くする(波形の段に均等に配り、測定値の欄を伸ばし、下のパネルを下げる)。
 * 閉じた配置で、測定値の大きな値が 6 行(FiO2 を足した。2026-12-15)でも重ならないように使う
 */
function _taller(spec: VentLayout, dy: number): VentLayout {
  const b = spec.panelBoxes
  const laneGrow = dy / spec.lanes.length
  const down = (box: Box): Box => ({ ...box, y: box.y + dy })
  return {
    ...spec,
    topHeight: spec.topHeight + dy,
    vent: { ...spec.vent, height: spec.vent.height + dy },
    lanes: spec.lanes.map((lane, i) => ({
      ...lane,
      box: { ...lane.box, y: lane.box.y + i * laneGrow, height: lane.box.height + laneGrow }
    })),
    readouts: { ...spec.readouts, height: spec.readouts.height + dy },
    loops: spec.loops && { ...spec.loops, height: spec.loops.height + dy },
    panel: down(spec.panel),
    panelBoxes: {
      tabs: down(b.tabs),
      close: b.close && down(b.close),
      message: down(b.message),
      adjust: down(b.adjust),
      actions: down(b.actions),
      tiles: down(b.tiles),
      bars: down(b.bars),
      maxColumns: b.maxColumns
    }
  }
}

/** PC の閉じた配置: 波形は元の大きさ。パネルは閉じる・ホールド・P0.1・酸素 100 % の 1 行だけ */
const _WIDE: VentLayout = _taller(
  {
    kind: 'wide',
    open: false,
    showMonitor: true,
    width: 1200,
    topHeight: 972,
    panelHeight: 0,
    monitor: _MONITOR_WIDE,
    vent: { x: 8, y: 424, width: 1184, height: 444 },
    header: _HEADER_WIDE,
    lanes: _lanes(3, 64, 482, 456, 128),
    loops: { x: 536, y: 482, width: 304, height: 376 },
    readouts: { x: 856, y: 480, width: 328, height: 384 },
    readoutStyle: 'stacked',
    // ホールドの結果の窓は波形の上だけ(ループは見えたまま)
    holdPopup: { x: 64, y: 616, width: 448, height: 240 },
    panel: { x: 8, y: 876, width: 1184, height: 88 },
    panelBoxes: {
      tabs: { x: 20, y: 888, width: 380, height: 64 },
      close: { x: 412, y: 888, width: 150, height: 64 },
      message: { x: 20, y: 888, width: 1160, height: 0 },
      adjust: { x: 20, y: 888, width: 1160, height: 0 },
      actions: { x: 620, y: 888, width: 560, height: 64 },
      tiles: { x: 20, y: 888, width: 1160, height: 0 },
      bars: { x: 20, y: 888, width: 1160, height: 0 },
      maxColumns: 12
    },
    font: { ..._FONT_WIDE, big: 44 }
  },
  96
)

/** PC の開いた配置: 波形は 3 段のまま 1 段 84 に・測定値は 1 行ずつ。パネルに調整の区画とバー(2 列)・設定値の列 */
const _WIDE_OPEN: VentLayout = {
  kind: 'wide',
  open: true,
  showMonitor: true,
  width: 1200,
  topHeight: 1458,
  panelHeight: 0,
  monitor: _MONITOR_WIDE,
  vent: { x: 8, y: 424, width: 1184, height: 316 },
  header: _HEADER_WIDE,
  lanes: _lanes(3, 64, 480, 400, 84),
  loops: { x: 480, y: 480, width: 360, height: 244 },
  readouts: { x: 856, y: 478, width: 328, height: 256 },
  readoutStyle: 'inline',
  holdPopup: { x: 64, y: 484, width: 400, height: 244 },
  panel: { x: 8, y: 748, width: 1184, height: 702 },
  panelBoxes: {
    tabs: { x: 20, y: 760, width: 380, height: 64 },
    close: { x: 412, y: 760, width: 150, height: 64 },
    message: { x: 20, y: 830, width: 1160, height: 32 },
    adjust: { x: 20, y: 866, width: 1160, height: 130 },
    actions: { x: 620, y: 760, width: 560, height: 64 },
    // 設定の絵(圧と流量の模式の曲線+札の 3 段)が入る高さ(2026-12-15)
    tiles: { x: 20, y: 1008, width: 1160, height: 430 },
    bars: { x: 20, y: 1008, width: 1160, height: 430 },
    maxColumns: 12
  },
  font: { ..._FONT_WIDE, big: 38 }
}

const _MONITOR_COMPACT: Box = { x: 8, y: 8, width: 704, height: 320 }
const _HEADER_COMPACT: Box = { x: 8, y: 336, width: 704, height: 52 }
const _FONT_COMPACT = { label: 17, value: 30, small: 15, header: 24 }

/**
 * スマホの閉じた配置: 波形は元の大きさ。パネル(「操作」のタブのときだけ)はホールド・P0.1・酸素 100 % の 1 行
 * (区画のタブは上の段のボタンへ移したので、その行を詰めた。2026-12-15)
 */
const _COMPACT: VentLayout = _taller(
  {
    kind: 'compact',
    open: false,
    showMonitor: true,
    width: 720,
    topHeight: 712,
    panelHeight: 160,
    monitor: _MONITOR_COMPACT,
    vent: { x: 8, y: 336, width: 704, height: 368 },
    header: _HEADER_COMPACT,
    lanes: _lanes(2, 56, 396, 440, 152),
    loops: null,
    readouts: { x: 508, y: 394, width: 196, height: 304 },
    readoutStyle: 'stacked',
    holdPopup: { x: 56, y: 468, width: 440, height: 228 },
    panel: { x: 8, y: 720, width: 704, height: 144 },
    panelBoxes: {
      tabs: { x: 20, y: 732, width: 680, height: 0 },
      close: null,
      message: { x: 20, y: 732, width: 680, height: 0 },
      adjust: { x: 20, y: 732, width: 680, height: 0 },
      actions: { x: 20, y: 732, width: 680, height: 120 },
      tiles: { x: 20, y: 732, width: 680, height: 0 },
      bars: { x: 20, y: 732, width: 680, height: 0 },
      maxColumns: 4
    },
    font: { ..._FONT_COMPACT, big: 34 }
  },
  88
)

/**
 * スマホの開いた配置: 波形は 2 段のまま 1 段 100 に・測定値は 1 行ずつ。パネルに調整の区画と縦のバー(4 本を 1 段)・設定値の列。
 * 生体情報モニタは出さず、その分すべてを上に詰める(_withoutMonitor。2026-12-15 オーナー指示)
 */
const _COMPACT_OPEN_WITH_MONITOR: VentLayout = {
  kind: 'compact',
  open: true,
  showMonitor: true,
  width: 720,
  topHeight: 608,
  panelHeight: 976,
  monitor: _MONITOR_COMPACT,
  vent: { x: 8, y: 336, width: 704, height: 264 },
  header: _HEADER_COMPACT,
  lanes: _lanes(2, 56, 394, 440, 100),
  loops: null,
  readouts: { x: 508, y: 392, width: 196, height: 204 },
  readoutStyle: 'inline',
  holdPopup: { x: 56, y: 396, width: 440, height: 196 },
  panel: { x: 8, y: 608, width: 704, height: 968 },
  panelBoxes: {
    tabs: { x: 20, y: 620, width: 680, height: 48 },
    close: null,
    message: { x: 20, y: 674, width: 680, height: 34 },
    adjust: { x: 20, y: 712, width: 680, height: 182 },
    actions: { x: 20, y: 712, width: 680, height: 120 },
    // 設定はグループの見出しと枠の分も入れて、小さいタイルの高さを指で押せる 84 に保つ(2026-12-15)
    tiles: { x: 20, y: 904, width: 680, height: 660 },
    bars: { x: 20, y: 904, width: 680, height: 660 },
    maxColumns: 4
  },
  font: { ..._FONT_COMPACT, big: 30 }
}

function _up(box: Box, dy: number): Box {
  return { ...box, y: box.y - dy }
}

/**
 * 生体情報モニタを出さず、その下の区画をモニタの高さ(と間)だけ上に詰めた配置。
 * 空いた分のうち grow だけ呼吸器の画面(波形と測定値の欄)を高くする(測定値に FiO2 を足して 6 行にしたため。2026-12-15)
 */
function _withoutMonitor(spec: VentLayout, grow: number): VentLayout {
  const dy = spec.vent.y - spec.monitor.y
  const b = spec.panelBoxes
  const below = dy - grow
  const laneGrow = grow / spec.lanes.length
  return {
    ...spec,
    showMonitor: false,
    topHeight: spec.topHeight - below,
    monitor: { ...spec.monitor, height: 0 },
    vent: { ..._up(spec.vent, dy), height: spec.vent.height + grow },
    header: _up(spec.header, dy),
    lanes: spec.lanes.map((lane, i) => ({
      ...lane,
      box: {
        ...lane.box,
        y: lane.box.y - dy + i * laneGrow,
        height: lane.box.height + laneGrow
      }
    })),
    readouts: { ..._up(spec.readouts, dy), height: spec.readouts.height + grow },
    holdPopup: _up(spec.holdPopup, dy),
    panel: _up(spec.panel, below),
    panelBoxes: {
      tabs: _up(b.tabs, below),
      close: b.close && _up(b.close, below),
      message: _up(b.message, below),
      adjust: _up(b.adjust, below),
      actions: _up(b.actions, below),
      tiles: _up(b.tiles, below),
      bars: _up(b.bars, below),
      maxColumns: b.maxColumns
    }
  }
}

const _COMPACT_OPEN = _withoutMonitor(_COMPACT_OPEN_WITH_MONITOR, 48)

/**
 * 指で押す的の最小の大きさ(論理の px)。キャンバスは CSS で縮んで出る(スマホの 390 px で約 0.53 倍、
 * PC の 1024 px で約 0.56 倍)ので、どちらも 44 CSS px 以上になる大きさ。見た目より小さいボタンは、当たりの範囲だけ広げる(parts.ts の widenHitArea)
 */
export const MIN_TOUCH: Record<ScreenLayout, number> = { wide: 80, compact: 84 }

/** 配置(open は「設定」「アラーム」の区画を開いている間) */
export function ventLayout(layout: ScreenLayout, open = false): VentLayout {
  if (layout === 'wide') return open ? _WIDE_OPEN : _WIDE
  return open ? _COMPACT_OPEN : _COMPACT
}

/** キャンバスの論理の高さ(compact は操作パネルを出すときだけ伸ばす。open は区画を開いている間) */
export function canvasHeight(layout: ScreenLayout, showPanel: boolean, open = false): number {
  const spec = ventLayout(layout, open && (layout === 'wide' || showPanel))
  return spec.topHeight + (showPanel ? spec.panelHeight : 0)
}

/** 区画の枠の色(モニターと呼吸器は別の機械として描く) */
export const FRAME = {
  fill: VENT_THEME.screen,
  panelFill: VENT_THEME.card,
  border: VENT_THEME.border,
  monitorFill: 0x02040a
} as const
