/**
 * 画面の実寸(CSS の 1 px が何 mm か)。波形を実寸(25 mm/s なら 1 秒が 25 mm)で描くのに使う
 * (2026-12-20 オーナー決定: いつも実寸・自動の推定 + カードで合わせ直し)。
 *
 * ブラウザは画面の本当の大きさを教えないので、端末の種類と画面の大きさから推定する。
 * - iPhone: 画素の密度は倍率で決まる(@3x は 1 pt ≒ 0.166 mm、@2x は ≒ 0.156 mm)
 * - そのほかのスマホ: 画面の短い辺の幅を 67 mm とみなす(多くの機種が 64〜72 mm)
 * - タブレット: iPad mini は 0.156 mm、ほかの iPad は 0.192 mm、Android は 0.185 mm
 * - PC: Mac の Retina は 1 画素 ≒ 0.1 mm、ほかは CSS の 1 px ≒ 0.25 mm(表示の拡大率しだいでずれる)
 *
 * カード(キャッシュカード・運転免許証など。ISO/IEC 7810 ID-1 の 85.60 × 53.98 mm)に合わせた値は、
 * 端末の画素(物理の px)あたりの mm で覚える。ブラウザの拡大率を変えても、devicePixelRatio を掛ければ合う
 */

/** カードの大きさ(mm。ISO/IEC 7810 ID-1) */
export const CARD_MM = { long: 85.6, short: 53.98 } as const

/** 推定に使う画面の情報(window・navigator から読む。テストでは作って渡す) */
export interface ScreenInfo {
  /** 画面の短い辺(CSS の px) */
  shortCss: number
  devicePixelRatio: number
  /** 指で操作する端末(タッチが主) */
  coarse: boolean
  /** Apple の端末(iPhone・iPad・Mac) */
  apple: boolean
}

/** CSS の 1 px の実寸として受け付ける範囲(mm)。外れた値は使わない */
const _MIN_MM = 0.08
const _MAX_MM = 0.5
/** スマホの画面の短い辺の実寸とみなす幅(mm) */
const _PHONE_WIDTH_MM = 67

export const isPlausibleMmPerCssPx = (value: number): boolean =>
  Number.isFinite(value) && value >= _MIN_MM && value <= _MAX_MM

/** 端末の種類と画面の大きさから、CSS の 1 px の実寸(mm)を推定する */
export function estimateMmPerCssPx(info: ScreenInfo): number {
  const { shortCss, devicePixelRatio: dpr, coarse, apple } = info
  if (coarse && shortCss > 0 && shortCss < 600) {
    if (apple) return dpr >= 3 ? 0.166 : 0.156
    return _PHONE_WIDTH_MM / shortCss
  }
  if (coarse && shortCss >= 600) {
    if (apple) return shortCss < 768 ? 0.156 : 0.192
    return 0.185
  }
  if (apple && dpr >= 1.5) return 0.1 * dpr
  return 0.25
}

/** カードに合わせた値の保存先(端末の画素あたりの mm) */
export const SCREEN_SCALE_KEY = 'cet:mm-per-device-px'

/** 合わせた値を読む(CSS の 1 px の mm に直す)。無いか、範囲の外なら null */
export function loadCalibratedMmPerCssPx(
  storage: Pick<Storage, 'getItem'> | null,
  devicePixelRatio: number
): number | null {
  try {
    const raw = storage?.getItem(SCREEN_SCALE_KEY)
    if (!raw) return null
    const value = Number(raw) * devicePixelRatio
    return isPlausibleMmPerCssPx(value) ? value : null
  } catch {
    return null
  }
}

/** 合わせた値を覚える。null で消す(推定に戻す) */
export function saveCalibratedMmPerCssPx(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null,
  mmPerCssPx: number | null,
  devicePixelRatio: number
): void {
  try {
    if (mmPerCssPx === null || !isPlausibleMmPerCssPx(mmPerCssPx))
      storage?.removeItem(SCREEN_SCALE_KEY)
    else storage?.setItem(SCREEN_SCALE_KEY, String(mmPerCssPx / devicePixelRatio))
  } catch {
    // 保存できない端末でも、いまの画面には当てる
  }
}

/** いまの端末の画面の情報(ブラウザの中だけで呼ぶ) */
export function readScreenInfo(): ScreenInfo {
  const width = window.screen?.width ?? window.innerWidth
  const height = window.screen?.height ?? window.innerHeight
  const ua = navigator.userAgent
  const touch = navigator.maxTouchPoints > 0
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? touch
  // iPadOS の Safari は Mac と名のるので、タッチのある Mac を iPad とみなす
  const apple = /iPhone|iPad|iPod|Macintosh/.test(ua)
  return {
    shortCss: Math.min(width, height),
    devicePixelRatio: window.devicePixelRatio || 1,
    coarse: coarse || (apple && /Macintosh/.test(ua) && touch),
    apple
  }
}
