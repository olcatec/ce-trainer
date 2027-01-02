import type { Application } from 'pixi.js'
import type { Translate } from '@/i18n'
import { createPixiApp, fitResolution } from '@/sim/pacemaker/screen/viewportFit'
import { syncBatchShader } from '@/sim/ventilator/screen/batchShader'
import { ventLayout, type ScreenLayout } from '@/sim/ventilator/screen/layout'
import type { PanelModel } from '@/sim/ventilator/screen/panelModel'
import { PanelView } from '@/sim/ventilator/screen/panelView'
import { blockPixiWebgl } from '@/sim/ventilator/screen/pixiWebglGuard'
import type { ActualBreaths } from '@/sim/ventilator/screen/settingsDiagramView'
import { allowVerticalPan } from '@/sim/ventilator/screen/touchScroll'

function _layout(width: number) {
  const kind: ScreenLayout = width < 620 ? 'compact' : 'wide'
  const spec = ventLayout(kind, true)
  const top = spec.panelBoxes.message.y - 12
  const height = spec.panel.y + spec.panel.height - top
  // 画面下の操作パネルを切り出す。マスターのホールド・閉じるの行だけを詰める。
  return {
    spec: { ...spec, panel: { ...spec.panel, y: top, height } },
    size: { width: spec.width, height: height + 8 }
  }
}

/** マスターと同じ波形図・設定タイル・調整欄を独立したキャンバスに載せる。 */
export class SettingsCanvas {
  private _off: () => void
  private _kind?: ScreenLayout
  private _view?: PanelView
  private _actual: ActualBreaths = {}

  private constructor(
    private readonly _app: Application,
    private readonly _model: PanelModel,
    private readonly _t: Translate
  ) {
    this._off = allowVerticalPan(_app.canvas)
  }

  static async create(canvas: HTMLCanvasElement, model: PanelModel, t: Translate) {
    blockPixiWebgl()
    const app = await createPixiApp(canvas, _layout(canvas.clientWidth).size, 'canvas')
    syncBatchShader(app)
    app.ticker.maxFPS = 25
    return new SettingsCanvas(app, model, t)
  }

  fit(width: number): void {
    if (!width) return
    const { spec, size } = _layout(width)
    if (this._kind !== spec.kind) {
      this._view?.destroy({ children: true })
      this._kind = spec.kind
      this._app.renderer.resize(size.width, size.height)
      const view = new PanelView(spec, this._model, this._t, true)
      view.y = 4 - spec.panel.y
      view.setActual(this._actual)
      this._app.stage.addChild(view)
      this._view = view
    }
    fitResolution(this._app, width, size)
  }

  setActual(actual: ActualBreaths): void {
    this._actual = actual
    this._view?.setActual(actual)
  }

  destroy(): void {
    this._off()
    this._app.destroy({ removeView: false }, { children: true })
  }
}
