/**
 * 機器の画面の色と大きさ。特定の製品の配色・並びを写さない、独自の見た目。
 * 構成の考え方は docs/research/pacemaker-programmer-ui.md を参照。
 */
export const THEME = {
  bg: 0x070b14,
  card: 0x0f1626,
  cardRaised: 0x17213a,
  border: 0x223049,
  stripBg: 0x050912,
  gridMinor: 0x101a2c,
  gridMajor: 0x1b2942,
  /** 消去の帯(描いている位置の先を隠す) */
  eraseBand: 0x010308,
  /** 描いている位置の線 */
  sweepCursor: 0x64748b,
  text: 0xe6edf7,
  dim: 0x8b9bb4,
  faint: 0x55657f,
  ecg: 0x4ade80,
  egm: 0x7dd3fc,
  marker: 0xfbbf24,
  accent: 0x0d9488,
  accentDown: 0x0f766e,
  accentText: 0x5eead4,
  /** 一時設定・まだ送っていない変更 */
  warn: 0xf59e0b,
  danger: 0xdc2626,
  dangerDown: 0x991b1b,
  button: 0x1b2640,
  buttonDown: 0x2a3a5e,
  disabled: 0x131b2e
} as const

/** 欧文と記号(Ω など)は欧文のフォントを先に当てる。日本語の UI フォントの太字では、記号が別の字に化けることがある */
export const FONT =
  '"Segoe UI", "Helvetica Neue", Arial, "Hiragino Sans", "Yu Gothic UI", Meiryo, system-ui, sans-serif'

/** 画面の論理的な大きさ(キャンバスはこの比率のまま拡大・縮小する) */
export const SCREEN = { width: 1280, height: 760 } as const

export const LAYOUT = {
  pad: 12,
  header: 56,
  strip: { x: 12, y: 64, width: 1256, height: 340 },
  /** 恒久の設定の画面: 波形を 1 つにして、下を広く使う */
  compact: { stripHeight: 150, y: 226, height: 522 },
  /** ホーム: 波形は 3 つのまま少し低くし、下のカードを広く使う */
  home: { stripHeight: 250, y: 326, height: 422 },
  /** バーチャルペースメーカプログラマのホーム: 電池・トレンド・イベントを出さず、波形を高くする(2026-12-19 オーナー決定) */
  virtualHome: { stripHeight: 470, y: 546, height: 202 },
  /** 下の 3 枚のカード */
  cards: { y: 416, height: 332, left: 300, right: 288 },
  radius: 14,
  /** 波形に出す時間の幅(1 周) */
  windowMs: 6000,
  /** 消去の帯の幅に当たる時間 */
  eraseGapMs: 240
} as const

/** 緊急 VVI の設定(各社の値の範囲から独自に決めた値) */
export const EMERGENCY = {
  mode: 'VVI',
  lower_rate_bpm: 70,
  v_amplitude_cv: 750,
  v_pulse_width_us: 1000,
  rate_response: false
} as const
