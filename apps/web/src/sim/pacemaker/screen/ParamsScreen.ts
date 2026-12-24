/**
 * バーチャルペースメーカプログラマの縦画面の「設定」(2026-12-19 オーナー決定: プログラマの画面そのものを縦向きに組み直す・
 * 項目はプログラマと同じ全部・「プログラム」で送る)。プログラマの設定の画面(ParamsView)を縦の並べ方で描く。
 * 動かない画面なので、WebGL ではなく canvas(2D)で描く(波形の WebGL のコンテキストを増やさない)。
 * 分類の一覧と、選んだ分類だけの 1 画面を切り替え、1 画面は波形の下の空きいっぱいに広げる(2026-12-20 オーナー決定)
 */
import type { Application } from 'pixi.js'
import type { View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { ParamsView } from './paramsView'
import { createPixiApp, fitResolution, type ScreenSize } from './viewportFit'

/** 論理の幅(波形の StripScreen と同じ。CSS で幅いっぱいに広げる) */
const _WIDTH = 480

export class ParamsScreen {
  private readonly _app: Application
  private readonly _params: ParamsView
  private readonly _onResize: (size: ScreenSize) => void
  private _size: ScreenSize
  private _cssWidth = 0

  private constructor(
    app: Application,
    view: View,
    t: Translate,
    actions: Pick<ScreenActions, 'program'>,
    onResize: (size: ScreenSize) => void
  ) {
    this._app = app
    this._onResize = onResize
    this._size = { width: _WIDTH, height: app.renderer.height }
    this._params = new ParamsView(view, t, actions, null, {
      width: _WIDTH,
      onResize: height => this._resize(height)
    })
    app.stage.addChild(this._params)
  }

  static async create(
    canvas: HTMLCanvasElement,
    view: View,
    t: Translate,
    actions: Pick<ScreenActions, 'program'>,
    onResize: (size: ScreenSize) => void
  ): Promise<ParamsScreen> {
    // 高さは一覧と 1 画面を切り替えたとき・空きが変わったときに決め直す(ParamsView の onResize)
    const app = await createPixiApp(canvas, { width: _WIDTH, height: 600 }, 'canvas')
    // 縦に長いので、キャンバスの上を縦になぞってもページを送れるようにする(押す・離すは Pixi で受ける)
    app.renderer.events.autoPreventDefault = false
    canvas.style.touchAction = 'pan-y'
    return new ParamsScreen(app, view, t, actions, onResize)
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

  /** 機器の値が変わったら、まだ送っていない変更はそのままに、ほかの項目を合わせる */
  update(view: View): void {
    this._params.update(view)
  }

  /** cssHeight は波形の下の空きの高さ(CSS の px)。1 画面をその高さまで広げる */
  fitTo(cssWidth: number, cssHeight = 0): void {
    this._cssWidth = cssWidth
    fitResolution(this._app, cssWidth, this._size)
    if (cssHeight > 0) this._params.setAvailableHeight(Math.floor((cssHeight * _WIDTH) / cssWidth))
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
