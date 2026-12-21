/**
 * バーチャルペースメーカプログラマの縦画面の「テスト」(2026-12-21 オーナー決定)。閾値テストと波高テストを、
 * 波形の下に縦の並べ方で出す(portraitTests.ts)。ParamsScreen と同じく canvas(2D)で描き、WebGL のコンテキストを増やさない
 */
import type { Application } from 'pixi.js'
import type { View } from '../types'
import type { Translate } from './actions'
import { PortraitTestsView, type PortraitTestActions } from './portraitTests'
import { createPixiApp, fitResolution, type ScreenSize } from './viewportFit'

/** 論理の幅(波形の StripScreen・設定の ParamsScreen と同じ) */
const _WIDTH = 480

export class TestScreen {
  private readonly _app: Application
  private readonly _tests: PortraitTestsView
  private readonly _onResize: (size: ScreenSize) => void
  private readonly _canvas: HTMLCanvasElement
  private readonly _onCancel = () => this._tests.releaseHold()
  private _size: ScreenSize
  private _cssWidth = 0

  private constructor(
    app: Application,
    canvas: HTMLCanvasElement,
    view: View,
    t: Translate,
    actions: PortraitTestActions,
    onResize: (size: ScreenSize) => void,
    onPage: () => void
  ) {
    this._app = app
    this._canvas = canvas
    this._onResize = onResize
    this._size = { width: _WIDTH, height: app.renderer.height }
    this._tests = new PortraitTestsView(
      view,
      t,
      actions,
      _WIDTH,
      height => this._resize(height),
      onPage
    )
    app.stage.addChild(this._tests)
    // 縦になぞってページを送ると、ブラウザは指の追いかけをやめる(pointercancel)。Pixi には離した出来事が来ないので、
    // 「押している間テスト」をここで離す(押したままテストが続かないように)
    canvas.addEventListener('pointercancel', this._onCancel)
  }

  static async create(
    canvas: HTMLCanvasElement,
    view: View,
    t: Translate,
    actions: PortraitTestActions,
    onResize: (size: ScreenSize) => void,
    /** 一覧と 1 画面を切り替えた */
    onPage: () => void = () => {}
  ): Promise<TestScreen> {
    const app = await createPixiApp(canvas, { width: _WIDTH, height: 600 }, 'canvas')
    // 縦に長いので、キャンバスの上を縦になぞってもページを送れるようにする(押す・離すは Pixi で受ける)
    app.renderer.events.autoPreventDefault = false
    canvas.style.touchAction = 'pan-y'
    return new TestScreen(app, canvas, view, t, actions, onResize, onPage)
  }

  get size(): ScreenSize {
    return this._size
  }

  private _resize(height: number): void {
    this._size = { width: _WIDTH, height }
    this._app.renderer.resize(_WIDTH, height)
    if (this._cssWidth > 0) fitResolution(this._app, this._cssWidth, this._size)
    this._onResize(this._size)
  }

  update(view: View): void {
    this._tests.update(view)
  }

  /** cssHeight は波形の下の空きの高さ(CSS の px)。中身が短くても、その高さまで広げる */
  fitTo(cssWidth: number, cssHeight = 0): void {
    this._cssWidth = cssWidth
    fitResolution(this._app, cssWidth, this._size)
    if (cssHeight > 0) this._tests.setAvailableHeight(Math.floor((cssHeight * _WIDTH) / cssWidth))
  }

  /** 隠している間は描かない */
  setActive(active: boolean): void {
    if (active) this._app.ticker.start()
    else this._app.ticker.stop()
  }

  destroy(): void {
    this._canvas.removeEventListener('pointercancel', this._onCancel)
    this._app.destroy({ removeView: false }, { children: true })
  }
}
