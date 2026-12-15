import { t } from '@/i18n'
import { gasItems, signedMinutes, sortByTime } from '@/sim/ventilator/exam'
import type { BloodGasRecord, View, XraySummary } from '@/sim/ventilator/types'
import type { DeviceDisplay } from '@/sim/ventilator/bedside/deviceDisplay'

/** 電子カルテの一覧は公開済みの検査記録だけを使う。撮影時の写真を記録番号で引く。 */
export class ChartDisplay {
  private _gas: BloodGasRecord | undefined
  private _record: XraySummary | undefined
  private _url: string | undefined
  private _image: HTMLImageElement | null = null
  private _failed = false
  private _key = ''

  constructor(private readonly _display: DeviceDisplay) {
    this._draw()
  }

  sync(view: View | null, images: Record<number, string>, failed: boolean): void {
    const gas = sortByTime(view?.blood_gases ?? []).at(-1)
    const record = sortByTime(view?.chest_xrays ?? []).at(-1)
    const url = record && images[record.index]
    const key = JSON.stringify([gas, record, failed])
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
