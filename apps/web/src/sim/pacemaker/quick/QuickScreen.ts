/**
 * クイック判定の 1 枚の絵(2026-12-21 オーナー決定: 波形・いまの設定・「設定を変える」と設定の画面を 2D で一体に描く)。
 * 上: 見どころの波形(先に録ったものを実時間の掃引で繰り返し流す)。
 * 下: 「いまの設定」のカード(見出しに「設定を変える」)。開くと、バーチャルペースメーカーの縦画面の「設定」(ParamsView)を
 * 広い画面ではカードの右に、狭い画面ではカードの下に出す。WebGL のコンテキストはこの 1 つだけ
 */
import { Container, Graphics, type Application, type Text } from 'pixi.js'
import type { Translate } from '../screen/actions'
import { ParamsView } from '../screen/paramsView'
import { StripView, type StripChannel } from '../screen/StripView'
import { LAYOUT, THEME } from '../screen/theme'
import { createPixiApp, fitResolution, type ScreenSize } from '../screen/viewportFit'
import { Button, makeLabel } from '../screen/widgets'
import type { SettingsChange, SimEvent, View } from '../types'
import { settingsRows } from './settingsRows'

export interface QuickScreenClip {
  samples: Float32Array
  events: SimEvent[]
  /** 1 刻みあたりの値の数 */
  channels: number
  /** 流し始める刻み(録った波形の中の位置) */
  fromTick: number
}

export interface QuickScreenStatus {
  busy: boolean
  failed: boolean
  /** 元の設定から変えているか */
  changed: boolean
}

export interface QuickScreenOptions {
  /** スマホの幅(波形の線・名前・マーカーを大きく見せる) */
  compact: boolean
  atrialLead: boolean
  view: View
  t: Translate
  program(change: SettingsChange): void
  reset(): void
  /** 「設定を変える」を開いた・閉じた */
  toggle(open: boolean): void
  /** 絵の高さが変わった(キャンバスの縦横比を合わせる) */
  onResize(size: ScreenSize): void
}

/** 1 回の描画で進める刻みの上限(タブを戻したときに一気に進めない) */
const _MAX_STEP = 400
const _MARKER = 68
/** 波形と下の段の間 */
const _GAP = 12
/** 下の段は、この幅(単位)の設定の画面が入るように縮める。文字の大きさはバーチャルペースメーカーの縦画面に合わせる */
const _PARAMS_WIDTH = 480
/** 1 単位を CSS の何 px に見せたいか(これより小さくはしない。狭い画面は設定の画面の幅で決まる) */
const _UNIT_CSS = 0.9
/** カードの右に設定の画面を置く、カードの最小の幅(単位) */
const _CARD_MIN = 420
const _PAD = 16
const _HEAD = 64
const _ROW = 28
const _STATUS = 52

export class QuickScreen {
  private readonly _app: Application
  private readonly _options: QuickScreenOptions
  private readonly _width: number
  private readonly _stripHeight: number
  private readonly _channels: StripChannel[]
  private _strip: StripView | null = null
  private _clip: QuickScreenClip
  /** 録った波形の中の、次に流す位置・画面の刻み(繰り返しても増え続ける) */
  private _pos = 0
  private _out = 0
  private _last = 0
  private _due = 0

  /** 下の段(単位で描き、幅に合わせて縮める) */
  private readonly _lower = new Container()
  private readonly _card = new Graphics()
  private readonly _title: Text
  private readonly _openButton: Button
  private readonly _closeButton: Button
  private readonly _rows = new Container()
  private readonly _resetButton: Button
  private readonly _statusText: Text
  private readonly _help: Text
  private _params: ParamsView | null = null
  private _paramsHeight = 0
  private _view: View
  private _status: QuickScreenStatus = { busy: false, failed: false, changed: false }
  private _open = false
  private _cssWidth = 0
  private _size: ScreenSize

  private constructor(app: Application, clip: QuickScreenClip, options: QuickScreenOptions) {
    this._app = app
    this._options = options
    this._clip = clip
    this._view = options.view
    const { t, compact, atrialLead } = options
    this._width = compact ? 640 : 1200
    const lane = compact ? 104 : 96
    this._stripHeight = (atrialLead ? 3 : 2) * lane + _MARKER
    this._size = { width: this._width, height: this._stripHeight }
    this._channels = [
      { index: 0, label: t('体表心電図'), color: THEME.ecg, scaleMv: 2 },
      ...(atrialLead
        ? [{ index: 1, label: t('心房 心内心電図'), color: THEME.egm, scaleMv: 6 }]
        : []),
      { index: 2, label: t('心室 心内心電図'), color: THEME.egm, scaleMv: 12 }
    ]

    this._title = makeLabel(t('いまの設定'), 17, THEME.text, true)
    this._openButton = new Button({
      width: 150,
      height: 44,
      text: t('設定を変える'),
      variant: 'primary',
      onRelease: () => this.setOpen(true)
    })
    this._closeButton = new Button({
      width: 110,
      height: 44,
      text: t('閉じる'),
      onRelease: () => this.setOpen(false)
    })
    this._resetButton = new Button({
      width: 170,
      height: 40,
      text: t('元の設定に戻す'),
      fontSize: 14,
      onRelease: () => options.reset()
    })
    this._statusText = makeLabel('', 14, THEME.accentText, true)
    this._statusText.anchor.set(0, 0.5)
    this._help = makeLabel(
      t('値を変えて「プログラム」で送ると、その設定で見どころを録り直して流します。'),
      14,
      THEME.dim
    )
    this._help.style.wordWrap = true
    this._help.style.breakWords = true
    this._lower.addChild(
      this._card,
      this._title,
      this._openButton,
      this._closeButton,
      this._rows,
      this._resetButton,
      this._statusText,
      this._help
    )
    this._lower.y = this._stripHeight + _GAP
    app.stage.addChild(this._lower)

    this._buildStrip()
    this._buildRows()
    this._layout()
    app.ticker.add(() => this._tick())
  }

  static async create(
    canvas: HTMLCanvasElement,
    clip: QuickScreenClip,
    options: QuickScreenOptions
  ): Promise<QuickScreen> {
    const width = options.compact ? 640 : 1200
    const app = await createPixiApp(canvas, { width, height: 400 })
    // 縦に長くなるので、キャンバスの上を縦になぞってもページを送れるようにする(押す・離すは Pixi で受ける)
    app.renderer.events.autoPreventDefault = false
    canvas.style.touchAction = 'pan-y'
    return new QuickScreen(app, clip, options)
  }

  get size(): ScreenSize {
    return this._size
  }

  /** 設定を変えて録り直した見どころ(元に戻したときも)。流し直す */
  setClip(clip: QuickScreenClip): void {
    this._clip = clip
    this._buildStrip()
  }

  /** いまの設定(変えた設定を重ねたもの) */
  setView(view: View): void {
    this._view = view
    this._buildRows()
    this._params?.update(view)
    this._layout()
  }

  setStatus(status: QuickScreenStatus): void {
    this._status = status
    this._layout()
  }

  fitTo(cssWidth: number): void {
    if (cssWidth <= 0) return
    const changed = Math.abs(cssWidth - this._cssWidth) >= 1
    this._cssWidth = cssWidth
    if (changed) this._layout()
    else fitResolution(this._app, cssWidth, this._size)
  }

  destroy(): void {
    this._app.destroy({ removeView: false }, { children: true })
  }

  /** 「設定を変える」を開く・閉じる(絵の中のボタンと、見えない HTML のボタンから) */
  setOpen(open: boolean): void {
    if (this._open === open) return
    this._open = open
    if (open && !this._params) {
      this._params = new ParamsView(
        this._view,
        this._options.t,
        { program: change => this._options.program(change) },
        null,
        {
          width: _PARAMS_WIDTH,
          onResize: height => {
            this._paramsHeight = height
            if (this._params) this._layout()
          }
        }
      )
      this._lower.addChild(this._params)
    }
    this._options.toggle(open)
    this._layout()
  }

  private _buildStrip(): void {
    if (this._strip) {
      this._app.stage.removeChild(this._strip)
      this._strip.destroy({ children: true })
    }
    const t = this._options.t
    const strip = new StripView(
      this._width,
      this._stripHeight,
      this._channels,
      (value: number) => t('{value} /分', { value }),
      t('フリーズ中')
    )
    strip.setConnected(true)
    strip.setIntervalChamber('v')
    this._app.stage.addChildAt(strip, 0)
    this._strip = strip
    this._pos = this._clip.fromTick
    this._out = 0
    this._due = 0
    // 開いたらすぐ見えるように、1 画面分(消去の帯を除く)をまとめて描く
    this._feed(LAYOUT.windowMs - LAYOUT.eraseGapMs * 2)
    strip.redraw()
    this._last = performance.now()
  }

  private _total(): number {
    return Math.floor(this._clip.samples.length / this._clip.channels)
  }

  /** 録った波形の [_pos, _pos + count) を画面に足す。終わりまで行ったら流し始めに戻る */
  private _feed(count: number): void {
    const strip = this._strip
    if (!strip) return
    const clip = this._clip
    let left = count
    while (left > 0) {
      const end = Math.min(this._total(), this._pos + left)
      const n = end - this._pos
      if (n <= 0) {
        if (this._pos === clip.fromTick) return
        this._pos = clip.fromTick
        continue
      }
      const offset = this._out - this._pos
      const from = this._pos
      const events = clip.events
        .filter(event => event.tick >= from && event.tick < end)
        .map(event => ({ ...event, tick: event.tick + offset }))
      strip.push(
        this._out + n,
        clip.samples.subarray(from * clip.channels, end * clip.channels),
        clip.channels,
        events
      )
      this._out += n
      this._pos = end
      left -= n
      if (this._pos >= this._total()) this._pos = clip.fromTick
    }
  }

  private _tick(): void {
    const now = performance.now()
    this._due += Math.min(now - this._last, _MAX_STEP)
    this._last = now
    const ticks = Math.floor(this._due)
    if (ticks <= 0) return
    this._due -= ticks
    this._feed(ticks)
    this._strip?.redraw()
  }

  /** いまの設定の行(ラベルと値)。並べ方は _layout で決める */
  private _buildRows(): void {
    for (const child of this._rows.removeChildren()) child.destroy()
    for (const row of settingsRows(this._view, this._options.t)) {
      const label = makeLabel(row.label, 14, THEME.dim)
      const value = makeLabel(row.value, 15, THEME.text, true)
      this._rows.addChild(label, value)
    }
  }

  /** 下の段の縮め方(1 単位あたりの論理の px)と、使える幅(単位) */
  private _scale(): { scale: number; units: number } {
    const perLogical = this._cssWidth > 0 ? this._cssWidth / this._width : 0.6
    const scale = Math.min(_UNIT_CSS / perLogical, this._width / _PARAMS_WIDTH)
    return { scale, units: this._width / scale }
  }

  /** 行を何組ずつ並べるかを幅から決め、並べて高さ(単位)を返す */
  private _layoutRows(width: number, top: number): number {
    const items = this._rows.children as Text[]
    const pairs = items.length / 2
    let labelWidth = 0
    let valueWidth = 0
    for (let index = 0; index < items.length; index += 2) {
      labelWidth = Math.max(labelWidth, items[index]!.width)
      valueWidth = Math.max(valueWidth, items[index + 1]!.width)
    }
    const pairWidth = labelWidth + 14 + valueWidth + 28
    const columns = Math.max(1, Math.min(3, Math.floor((width - _PAD * 2 + 28) / pairWidth)))
    const columnWidth = (width - _PAD * 2) / columns
    for (let index = 0; index < pairs; index++) {
      const x = _PAD + (index % columns) * columnWidth
      const y = top + Math.floor(index / columns) * _ROW
      items[index * 2]!.position.set(x, y + 1)
      items[index * 2 + 1]!.position.set(x + labelWidth + 14, y)
    }
    return Math.ceil(pairs / columns) * _ROW
  }

  private _layout(): void {
    const { scale, units } = this._scale()
    const side = this._open && units >= _CARD_MIN + _PAD + _PARAMS_WIDTH
    const cardWidth = side ? units - _PARAMS_WIDTH - _PAD : units
    this._lower.scale.set(scale)

    // 見出し: いまの設定 と 設定を変える / 閉じる
    this._title.position.set(_PAD, (_HEAD - this._title.height) / 2)
    const toggle = this._open ? this._closeButton : this._openButton
    this._openButton.visible = !this._open
    this._closeButton.visible = this._open
    toggle.position.set(cardWidth - _PAD - toggle.width, (_HEAD - 44) / 2)

    let y = _HEAD + this._layoutRows(cardWidth, _HEAD)

    // 元に戻す・録り直しの様子
    const { busy, failed, changed } = this._status
    const showStatus = this._open || busy || failed || changed
    this._resetButton.visible = showStatus
    this._statusText.visible = showStatus
    if (showStatus) {
      y += 8
      this._resetButton.position.set(_PAD, y + (_STATUS - 40) / 2 - 6)
      this._resetButton.setEnabled(changed && !busy)
      const t = this._options.t
      this._statusText.text = busy
        ? t('録り直しています…')
        : failed
          ? t('この設定では録り直せませんでした。')
          : changed
            ? t('変えた設定で流しています')
            : ''
      this._statusText.style.fill = failed ? THEME.danger : busy ? THEME.dim : THEME.accentText
      this._statusText.position.set(_PAD + 170 + 12, y + _STATUS / 2 - 6)
      y += _STATUS - 12
    }
    this._help.visible = this._open
    if (this._open) {
      y += 8
      this._help.style.wordWrapWidth = cardWidth - _PAD * 2
      this._help.position.set(_PAD, y)
      y += this._help.height
    }
    const cardHeight = y + _PAD
    this._card
      .clear()
      .roundRect(0, 0, cardWidth, cardHeight, LAYOUT.radius)
      .fill(THEME.card)
      .stroke({ width: 1, color: THEME.border })

    // 設定の画面: 広ければカードの右、狭ければカードの下(真ん中に寄せる)
    let lowerHeight = cardHeight
    if (this._params) {
      this._params.visible = this._open
      if (this._open) {
        if (side) {
          this._params.position.set(cardWidth + _PAD, 0)
          lowerHeight = Math.max(cardHeight, this._paramsHeight)
        } else {
          this._params.position.set((units - _PARAMS_WIDTH) / 2, cardHeight + _GAP)
          lowerHeight = cardHeight + _GAP + this._paramsHeight
        }
      }
    }

    const height = Math.ceil(this._stripHeight + _GAP + lowerHeight * scale)
    if (height !== this._size.height) {
      this._size = { width: this._width, height }
      this._app.renderer.resize(this._width, height)
      this._options.onResize(this._size)
    }
    if (this._cssWidth > 0) fitResolution(this._app, this._cssWidth, this._size)
  }
}
