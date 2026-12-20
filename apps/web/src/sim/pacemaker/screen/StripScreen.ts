/**
 * バーチャルペースメーカーの縦画面の波形(2026-12-19 オーナー決定: 縦画面は波形を幅いっぱいに)。
 * プログラマの画面(PacemakerScreen)の波形とマーカー・本当に起きていることの札だけを、縦長の画面の幅に合わせた
 * 小さなキャンバスに描く。上に帯(モード・心拍・患者・速さ・一時停止・フリーズ・全画面)、下に「設定 / 心臓 /
 * 心臓の状態」のタブを同じキャンバスに描く(2026-12-20 オーナー決定)
 */
import type { Application } from 'pixi.js'
import type { FrameMessage } from '../protocol'
import type { View } from '../types'
import type { Translate } from './actions'
import { intervalChamber } from './header'
import { truthLabels } from './stripMarks'
import { PORTRAIT_BAR_HEIGHT, PortraitBar, type PortraitBarActions } from './portraitBar'
import { windowForPaperSpeed } from './speeds'
import { programmerChannels, StripView } from './StripView'
import { Tabs } from './tabs'
import { createPixiApp, fitResolution, type ScreenSize } from './viewportFit'

/** 論理の幅(スマホの幅で文字が読める大きさ。CSS で幅いっぱいに広げる) */
const _WIDTH = 480
/** 1 本の波形の高さ。マーカーと札の段は別 */
const _LANE_HEIGHT = 84
/** マーカーと札の段。札を心房と心室で 2 段に分けるので、プログラマ(68)より高い */
const _MARKER_LANE = 82
/** 波形の下のタブの段 */
const _TAB_LANE = 56
const _TAB_HEIGHT = 42

/** 縦画面で波形の下に出すもの */
export type PortraitPane = 'device' | 'heart' | 'panel'
export const PORTRAIT_PANES: readonly PortraitPane[] = ['device', 'heart', 'panel']

export interface StripScreenActions extends PortraitBarActions {
  selectPane(pane: PortraitPane): void
}

/** 波形の高さ(心房リードが無ければ 2 本) */
const _stripHeight = (hasALead: boolean) => _MARKER_LANE + (hasALead ? 3 : 2) * _LANE_HEIGHT

export class StripScreen {
  private readonly _app: Application
  private readonly _strips: StripView
  private readonly _channels: number
  private readonly _bar: PortraitBar
  private readonly _tabs: Tabs
  readonly size: ScreenSize
  private _dirty = true

  private constructor(
    app: Application,
    size: ScreenSize,
    view: View,
    channels: number,
    t: Translate,
    actions: StripScreenActions
  ) {
    this._app = app
    this.size = size
    this._channels = channels
    this._bar = new PortraitBar(size.width, t, actions)
    this._bar.setView(view)
    this._bar.setInterval(null)
    this._strips = new StripView(
      size.width,
      _stripHeight(view.has_a_lead),
      programmerChannels(view.has_a_lead, t),
      value => t('{value} /分', { value }),
      t('フリーズ中'),
      { markerLane: _MARKER_LANE, splitTruth: true, avoidOverlap: true }
    )
    this._strips.setTruth(truthLabels(t))
    this._strips.y = PORTRAIT_BAR_HEIGHT
    const tabWidth = (size.width - 16) / PORTRAIT_PANES.length
    this._tabs = new Tabs(
      [t('設定'), t('心臓'), t('心臓の状態')],
      tabWidth,
      index => {
        const pane = PORTRAIT_PANES[index]
        if (pane) actions.selectPane(pane)
      },
      { height: _TAB_HEIGHT, fontSize: 15, border: true }
    )
    this._tabs.position.set(8, size.height - _TAB_LANE + (_TAB_LANE - _TAB_HEIGHT) / 2)
    app.stage.addChild(this._bar, this._strips, this._tabs)
    app.ticker.add(() => {
      if (!this._dirty) return
      this._dirty = false
      this._strips.redraw()
    })
  }

  /** 帯・波形・タブを積んだ論理の大きさ(波形の数で変わる) */
  static sizeFor(hasALead: boolean): ScreenSize {
    return { width: _WIDTH, height: PORTRAIT_BAR_HEIGHT + _stripHeight(hasALead) + _TAB_LANE }
  }

  static async create(
    canvas: HTMLCanvasElement,
    view: View,
    channels: number,
    t: Translate,
    actions: StripScreenActions
  ): Promise<StripScreen> {
    const size = StripScreen.sizeFor(view.has_a_lead)
    // 縦向きの波形は canvas(2D)で描く。WebGL のコンテキストは横向きのプログラマの 1 つだけにする
    const app = await createPixiApp(canvas, size, 'canvas')
    return new StripScreen(app, size, view, channels, t, actions)
  }

  pushFrame(frame: FrameMessage): void {
    this._strips.push(frame.tick, frame.samples, this._channels, frame.events)
    this._strips.setIntervalChamber(intervalChamber(frame.view))
    this._bar.setView(frame.view)
    this._bar.setInterval(this._strips.intervalMs)
    this._dirty = true
  }

  /** 機器の値が変わったとき(フレームの合間) */
  setView(view: View): void {
    this._bar.setView(view)
  }

  syncSpeed(value: number): void {
    this._bar.syncSpeed(value)
  }

  /** ペーパースピード(mm/s)を波形に当て、帯のドロップダウンに映す */
  setPaperSpeed(mmPerSecond: number): void {
    this._strips.setWindow(windowForPaperSpeed(mmPerSecond))
    this._bar.syncPaperSpeed(mmPerSecond)
    this._dirty = true
  }

  setFullscreen(active: boolean): void {
    this._bar.setFullscreen(active)
  }

  /** 波形の下で出しているもの(外の見えないボタンで替えたときに合わせる) */
  setPane(pane: PortraitPane): void {
    this._tabs.select(PORTRAIT_PANES.indexOf(pane))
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
    this._bar.setFrozen(this._strips.frozen)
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
