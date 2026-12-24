import { t } from '@/i18n'
import { formatRemaining, gasItems, signedMinutes, sortByTime } from '@/sim/ventilator/exam'
import type { BloodGasRecord, View, XraySummary } from '@/sim/ventilator/types'
import type { DeviceDisplay } from '@/sim/ventilator/bedside/deviceDisplay'

/**
 * 電子カルテの一覧は公開済みの検査記録だけを使う。撮影時の写真を記録番号で引く。
 * 採血・撮影の結果待ちの間は、その欄に「採血・分析中」「撮影中」と残り時間・進み具合を出し、
 * プレイ中に届いた最新の結果は橙で囲んで「新しい結果」を付ける(次の結果まで。2026-12-16 オーナー決定: 3D の変化は電子カルテの画面だけ)
 */
export class ChartDisplay {
  private _gas: BloodGasRecord | undefined
  private _record: XraySummary | undefined
  private _url: string | undefined
  private _image: HTMLImageElement | null = null
  private _failed = false
  private _key = ''
  /** 結果待ちの残り(ms)と、待ちの長さ(進み具合の棒)。待っていなければ null */
  private _gasWait: _Wait | null = null
  private _xrayWait: _Wait | null = null

  constructor(private readonly _display: DeviceDisplay) {
    this._draw()
  }

  sync(view: View | null, images: Record<number, string>, failed: boolean): void {
    const gas = sortByTime(view?.blood_gases ?? []).at(-1)
    const record = sortByTime(view?.chest_xrays ?? []).at(-1)
    const url = record && images[record.index]
    const now = performance.now()
    this._gasWait = _wait(view, view?.abg_done_tick ?? null, this._gasWait, now)
    this._xrayWait = _wait(view, view?.xray_done_tick ?? null, this._xrayWait, now)
    // 待ちの間は 1 秒ごと(シミュレーションの時計)に描き直す
    const key = JSON.stringify([
      gas,
      record,
      failed,
      this._gasWait && Math.round(_progress(this._gasWait, now) * 40),
      this._xrayWait && Math.round(_progress(this._xrayWait, now) * 40)
    ])
    if (key === this._key && url === this._url) return
    this._key = key
    this._record = record
    this._gas = gas
    this._failed = failed
    if (url !== this._url) {
      this.dispose()
      this._url = url
      if (url) {
        const image = new Image()
        this._image = image
        image.onload = () => this._draw()
        image.onerror = () => {
          this._failed = true
          this._draw()
        }
        image.src = url
      }
    }
    this._draw()
  }

  private _draw(): void {
    const ctx = this._display.context
    const text = (
      value: string,
      x: number,
      y: number,
      size: number,
      color: string,
      weight = 600
    ) => {
      ctx.font = weight + ' ' + size + 'px system-ui, sans-serif'
      ctx.fillStyle = color
      ctx.fillText(value, x, y)
    }
    ctx.fillStyle = '#eaf1f4'
    ctx.fillRect(0, 0, 1200, 720)
    ctx.fillStyle = '#163747'
    ctx.fillRect(0, 0, 1200, 80)
    ctx.fillStyle = '#53ddd0'
    ctx.fillRect(32, 35, 32, 9)
    ctx.fillRect(44, 23, 9, 33)
    text(t('電子カルテ'), 86, 54, 37, '#ffffff')
    text(t('検査結果'), 1015, 53, 31, '#b3e4e4')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(24, 104, 568, 590)
    ctx.fillRect(608, 104, 568, 590)
    const label = (x: number, title: string, record?: XraySummary | BloodGasRecord) => {
      text(title, x, 155, 32, '#143746')
      if (record) text(t('{min} 分', { min: signedMinutes(record) }), x + 372, 154, 28, '#336378')
      else text(t('まだ記録がありません。'), x + 65, 421, 29, '#537181')
    }
    label(50, t('レントゲン'), this._record)
    label(636, t('血液ガス'), this._gas)
    if (this._record) {
      if (this._record.tick !== null) _fresh(ctx, 32, text)
      if (this._image?.naturalWidth) {
        ctx.fillStyle = '#111a20'
        ctx.fillRect(44, 178, 528, 494)
        ctx.drawImage(this._image, 61, 178, 494, 494)
      } else {
        text(
          this._failed ? t('この端末では画像を作れませんでした。') : t('画像を作っています…'),
          55,
          420,
          24,
          '#537181'
        )
      }
    }
    if (this._gas) {
      if (this._gas.tick !== null) _fresh(ctx, 616, text)
      gasItems(this._gas).forEach((item, i) => {
        const y = 225 + i * 70
        ctx.fillStyle = i % 2 === 0 ? '#f0f6f8' : '#ffffff'
        ctx.fillRect(624, y - 44, 536, 65)
        text(item.name, 640, y, 32, '#1c3d4e')
        const color = item.flag === 'high' ? '#c73247' : item.flag === 'low' ? '#0267a5' : '#142e3d'
        ctx.textAlign = 'right'
        text(item.text, 930, y, 36, color, 700)
        ctx.textAlign = 'left'
        text(item.unit, 950, y, 24, '#506b7d', 400)
        if (item.flag) text(t(item.flag === 'high' ? '高' : '低'), 1104, y, 29, color)
      })
    }
    const now = performance.now()
    if (this._xrayWait) _waiting(ctx, 24, t('撮影中'), this._xrayWait, now, text)
    if (this._gasWait) _waiting(ctx, 608, t('採血・分析中'), this._gasWait, now, text)
    this._display.update()
  }

  dispose(): void {
    if (this._image) {
      this._image.onload = null
      this._image.onerror = null
      this._image = null
    }
  }
}

type _Text = (
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight?: number
) => void

/**
 * 結果待ち。早送りで一瞬で終わっても見えるように、待ちが始まってから _MIN_SHOW_MS の間は出し続け、
 * 進み具合の棒は実時間でも満ちていく(結果の数値は検査のパネルにはすぐ出る。3D の画面の見せ方だけ)
 */
interface _Wait {
  left: number
  total: number
  startedAt: number
}
const _MIN_SHOW_MS = 1600

function _wait(
  view: View | null,
  doneTick: number | null,
  previous: _Wait | null,
  now: number
): _Wait | null {
  if (view && doneTick !== null) {
    const left = Math.max(0, doneTick - view.tick)
    return {
      left,
      total: Math.max(previous?.total ?? 0, left, 1),
      startedAt: previous?.startedAt ?? now
    }
  }
  // 結果が出た後も、出し始めてから短ければ、棒を満たしながら残す
  if (previous && now - previous.startedAt < _MIN_SHOW_MS) return { ...previous, left: 0 }
  return null
}

/** 進み具合(0〜1)。シミュレーションの時計と実時間の遅い方 */
function _progress(wait: _Wait, now: number): number {
  const sim = 1 - wait.left / wait.total
  const real = Math.min(1, (now - wait.startedAt) / _MIN_SHOW_MS)
  return Math.min(sim, real)
}

/** プレイ中に届いた最新の結果: 欄を橙で囲み、題の横に「新しい結果」 */
function _fresh(ctx: CanvasRenderingContext2D, x: number, text: _Text): void {
  ctx.strokeStyle = '#f08a24'
  ctx.lineWidth = 8
  ctx.strokeRect(x - 4, 100, 576, 598)
  ctx.fillStyle = '#f08a24'
  ctx.fillRect(x + 188, 122, 168, 44)
  text(t('新しい結果'), x + 200, 155, 27, '#ffffff', 700)
}

/** 結果待ち: 欄に薄い幕を掛け、何をしているかと残り時間・進み具合の棒を出す */
function _waiting(
  ctx: CanvasRenderingContext2D,
  x: number,
  label: string,
  wait: _Wait,
  now: number,
  text: _Text
): void {
  const progress = _progress(wait, now)
  ctx.fillStyle = 'rgba(22, 55, 71, 0.86)'
  ctx.fillRect(x, 104, 568, 590)
  text(label, x + 60, 360, 46, '#ffffff', 700)
  text(
    t('結果まで {left}', { left: formatRemaining(wait.total * (1 - progress)) }),
    x + 60,
    430,
    36,
    '#b3e4e4'
  )
  ctx.fillStyle = '#2f5a6c'
  ctx.fillRect(x + 60, 470, 448, 22)
  ctx.fillStyle = '#53ddd0'
  ctx.fillRect(x + 60, 470, 448 * progress, 22)
}
