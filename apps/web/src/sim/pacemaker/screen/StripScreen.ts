/**
 * バーチャルペースメーカーの縦画面の波形(2026-12-19 オーナー決定: 縦画面は波形を幅いっぱいに)。
 * プログラマの画面(PacemakerScreen)の波形とマーカー・本当に起きていることの札だけを、縦長の画面の幅に合わせた
 * 小さなキャンバスに描く。上の帯(心拍・速さ・一時停止・フリーズ・患者)は DOM(VirtualPacemaker.vue)
 */
import type { Application } from 'pixi.js'
import type { FrameMessage } from '../protocol'
import type { View } from '../types'
import type { Translate } from './actions'
import { intervalChamber } from './header'
import { truthLabels } from './stripMarks'
import { programmerChannels, StripView } from './StripView'
import { createPixiApp, fitResolution, type ScreenSize } from './viewportFit'

/** 論理の幅(スマホの幅で文字が読める大きさ。CSS で幅いっぱいに広げる) */
const _WIDTH = 480
/** 1 本の波形の高さ。マーカーと札の段は別 */
const _LANE_HEIGHT = 84
/** マーカーと札の段。札を心房と心室で 2 段に分けるので、プログラマ(68)より高い */
const _MARKER_LANE = 82

export class StripScreen {
  private readonly _app: Application
  private readonly _strips: StripView
  private readonly _channels: number
  readonly size: ScreenSize
  private _dirty = true

  private constructor(
    app: Application,
    size: ScreenSize,
    view: View,
    channels: number,
    t: Translate
  ) {
    this._app = app
    this.size = size
    this._channels = channels
    this._strips = new StripView(
      size.width,
      size.height,
      programmerChannels(view.has_a_lead, t),
      value => t('{value} /分', { value }),
      t('フリーズ中'),
      { markerLane: _MARKER_LANE, splitTruth: true }
    )
    this._strips.setTruth(truthLabels(t))
    app.stage.addChild(this._strips)
    app.ticker.add(() => {
      if (!this._dirty) return
      this._dirty = false
      this._strips.redraw()
    })
  }

  /** 波形の数に合わせた論理の大きさ */
  static sizeFor(hasALead: boolean): ScreenSize {
    return { width: _WIDTH, height: _MARKER_LANE + (hasALead ? 3 : 2) * _LANE_HEIGHT }
  }

  static async create(
    canvas: HTMLCanvasElement,
    view: View,
    channels: number,
    t: Translate
  ): Promise<StripScreen> {
    const size = StripScreen.sizeFor(view.has_a_lead)
    // 縦向きの波形は canvas(2D)で描く。WebGL のコンテキストは横向きのプログラマの 1 つだけにする
    const app = await createPixiApp(canvas, size, 'canvas')
    return new StripScreen(app, size, view, channels, t)
  }

  pushFrame(frame: FrameMessage): void {
    this._strips.push(frame.tick, frame.samples, this._channels, frame.events)
    this._strips.setIntervalChamber(intervalChamber(frame.view))
    this._dirty = true
  }

  /** いちばん新しい拍の間隔(ms) */
  get intervalMs(): number | null {
    return this._strips.intervalMs
  }

  get frozen(): boolean {
    return this._strips.frozen
  }

  toggleFreeze(): boolean {
    this._strips.setFrozen(!this._strips.frozen)
    this._dirty = true
    return this._strips.frozen
  }

  fitTo(cssWidth: number): void {
    fitResolution(this._app, cssWidth, this.size)
    this._dirty = true
  }

  /** 隠している間は描かない */
  setActive(active: boolean): void {
    if (active) this._app.ticker.start()
    else this._app.ticker.stop()
  }

  destroy(): void {
    this._app.destroy({ removeView: false }, { children: true })
  }
}
