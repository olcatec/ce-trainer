/**
 * 描画の試作の PixiJS の画面(1 つのキャンバス)。掃引の波形 7 本(モニター 4・呼吸器 3)と数値を毎フレーム描く。
 * 波形は仮の式(fakeSignals.ts)から、いまの時刻に合わせてその場で描く(前の周を消去の帯の先に残す)。
 * 使うのは Graphics の線(moveTo・lineTo・stroke)・角の丸い四角(roundRect・fill・stroke)と Text だけで、
 * どれも PixiJS 8 の canvas(2D)の描画で描ける(方式 E)。1 フレームの描画(renderer.render)の時間を onRender に渡す
 */
import type { Text } from 'pixi.js'
import {
  Container,
  DefaultBatcher,
  Graphics,
  type Application,
  type CanvasRenderer,
  type WebGLRenderer
} from 'pixi.js'
import { t } from '@/i18n'
import { THEME } from '@/sim/pacemaker/screen/theme'
import { createPixiApp, fitResolution, type ScreenSize } from '@/sim/pacemaker/screen/viewportFit'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { numericsAt, signalAt, type SpikeNumerics } from './fakeSignals'
import {
  makeSpikeFrames,
  makeSpikePanel,
  spikeLanes,
  SPIKE_PANEL_HEIGHT,
  SPIKE_TOP_HEIGHT,
  SPIKE_WIDTH,
  VENT_BOX,
  type SpikeLane
} from './spikeLayout'

/** 1 周の時間(秒)・1 周の点の数・消去の帯の幅(1 周の割合) */
const _WINDOW_S = 6
const _SAMPLES = 360
const _GAP = 0.04

type NumericKey = keyof SpikeNumerics

/**
 * pixi.js 8.23 の回避: DefaultBatcher のシェーダーはモジュールで 1 つで、最初に作ったときの maxTextures のまま
 * 使い回される(BatcherPipe は作り直さない)。canvas の描画(方式 E。16)のあとで WebGL の描画を作ると、
 * WebGL が 16 より多くのテクスチャを 1 回にまとめ、17 枚目からの文字が別の文字のテクスチャで描かれる。
 * いまのレンダラーの数に合わせて作り直させる
 */
function _syncBatchShader(app: Application): void {
  const maxTextures = app.renderer.limits.maxBatchableTextures
  const batcher = new DefaultBatcher({ maxTextures })
  batcher._updateMaxTextures(maxTextures)
  batcher.destroy()
}

/** 帯の 1 本を描く(いまの位置の左は今の周、消去の帯の先は前の周) */
function _drawLane(g: Graphics, lane: SpikeLane, timeS: number): void {
  const sweep = (timeS % _WINDOW_S) / _WINDOW_S
  const half = lane.height * 0.42
  const middle = lane.y + lane.height / 2
  let drawing = false
  for (let i = 0; i <= _SAMPLES; i++) {
    const f = i / _SAMPLES
    const ahead = f > sweep ? f - sweep : f - sweep + 1
    if (f > sweep && ahead < _GAP) {
      drawing = false
      continue
    }
    const sampleS =
      f <= sweep ? timeS - (sweep - f) * _WINDOW_S : timeS - (sweep - f + 1) * _WINDOW_S
    const x = lane.x + f * lane.width
    const y = middle - signalAt(lane.id, sampleS) * half
    if (drawing) g.lineTo(x, y)
    else g.moveTo(x, y)
    drawing = true
  }
  g.stroke({ width: 2, color: lane.color })
  const cursor = lane.x + sweep * lane.width
  g.moveTo(cursor, lane.y + 4)
    .lineTo(cursor, lane.y + lane.height - 4)
    .stroke({ width: 1, color: THEME.sweepCursor })
}

export class VentSpikeScreen {
  private readonly _lanes = spikeLanes()
  private readonly _traces = new Graphics()
  private readonly _panel = makeSpikePanel()
  private readonly _numbers: Array<[NumericKey, Text]> = []
  private _size: ScreenSize = { width: SPIKE_WIDTH, height: SPIKE_TOP_HEIGHT }
  private _cssWidth = 0

  private constructor(
    private readonly _app: Application,
    onFrame: (now: number) => void,
    onRender: (ms: number) => void
  ) {
    VentSpikeScreen._timeRender(_app, onRender)
    const root = new Container()
    root.addChild(makeSpikeFrames(), this._traces, this._panel)
    this._panel.visible = false
    this._addLabels(root)
    _app.stage.addChild(root)
    _app.ticker.add(() => {
      const now = performance.now()
      this._update(now / 1000)
      onFrame(now)
    })
  }

  static async create(
    canvas: HTMLCanvasElement,
    onFrame: (now: number) => void,
    onRender: (ms: number) => void,
    preference?: 'webgl' | 'webgpu' | 'canvas'
  ): Promise<VentSpikeScreen> {
    const app = await createPixiApp(
      canvas,
      { width: SPIKE_WIDTH, height: SPIKE_TOP_HEIGHT },
      preference
    )
    _syncBatchShader(app)
    return new VentSpikeScreen(app, onFrame, onRender)
  }

  /** renderer.render を包んで、1 回の描画の時間を測る(WebGL は命令を積むまで。GPU の処理は含まない) */
  private static _timeRender(app: Application, onRender: (ms: number) => void): void {
    const renderer = app.renderer
    const original: unknown = Reflect.get(renderer, 'render')
    if (typeof original !== 'function') return
    Reflect.set(renderer, 'render', (...args: unknown[]): unknown => {
      const start = performance.now()
      const result: unknown = Reflect.apply(original, renderer, args)
      onRender(performance.now() - start)
      return result
    })
  }

  /** 操作パネルを出す(キャンバスの高さを伸ばす)か、上の 2 つだけにする */
  setPanel(show: boolean): void {
    this._panel.visible = show
    this._size = {
      width: SPIKE_WIDTH,
      height: SPIKE_TOP_HEIGHT + (show ? SPIKE_PANEL_HEIGHT : 0)
    }
    this._app.renderer.resize(this._size.width, this._size.height)
    if (this._cssWidth > 0) fitResolution(this._app, this._cssWidth, this._size)
  }

  /** 表示の幅(CSS の px)に合わせて描く細かさを変える */
  fitTo(cssWidth: number): void {
    this._cssWidth = cssWidth
    fitResolution(this._app, cssWidth, this._size)
  }

  /** 描いている細かさと、描画先の大きさ(実機の px) */
  info(): { resolution: number; width: number; height: number } {
    const renderer = this._app.renderer
    return {
      resolution: Math.round(renderer.resolution * 100) / 100,
      width: renderer.canvas.width,
      height: renderer.canvas.height
    }
  }

  /** 実際に使っているレンダラー(名前・種類の番号。WebGL なら版・GPU・コンテキストの属性) */
  rendererInfo(): string {
    const renderer = this._app.renderer
    const head = `${renderer.name}(type ${renderer.type})`
    if (renderer.name === 'canvas') {
      const context: unknown = (renderer as CanvasRenderer).canvasContext.rootContext
      if (!(context instanceof CanvasRenderingContext2D)) return `${head}・2D`
      const attributes = context.getContextAttributes()
      return `${head}・2D alpha=${attributes.alpha} willReadFrequently=${attributes.willReadFrequently}`
    }
    if (renderer.name !== 'webgl') return head
    const { gl, context } = renderer as WebGLRenderer
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '?'
    const attributes = gl.getContextAttributes()
    const flags = attributes
      ? `antialias=${attributes.antialias} stencil=${attributes.stencil} powerPreference=${attributes.powerPreference}`
      : ''
    return `${head}・WebGL ${context.webGLVersion}・GPU ${gpu}・${flags}`
  }

  /** 片付ける(WebGL のときはコンテキストも手放す) */
  destroy(): void {
    this._app.destroy({ removeView: false }, { children: true })
  }

  private _update(timeS: number): void {
    const g = this._traces.clear()
    for (const lane of this._lanes) _drawLane(g, lane, timeS)
    const values = numericsAt(timeS)
    for (const [key, text] of this._numbers) {
      const next =
        key === 'systolic'
          ? `${values.systolic}/${values.diastolic}(${values.mean})`
          : String(values[key])
      if (text.text !== next) text.text = next
    }
  }

  private _addNumber(
    root: Container,
    key: NumericKey,
    label: string,
    color: number,
    x: number,
    y: number,
    size: number
  ): void {
    const title = makeLabel(label, 16, THEME.dim)
    title.position.set(x, y)
    const value = makeLabel('--', size, color, true)
    value.position.set(x, y + 18)
    this._numbers.push([key, value])
    root.addChild(title, value)
  }

  private _addLabels(root: Container): void {
    for (const lane of this._lanes) {
      const label = makeLabel(lane.label, 15, lane.color, true)
      label.position.set(lane.x + 4, lane.y + 2)
      root.addChild(label)
    }
    const [ecg, art, pleth, co2] = this._lanes
    this._addNumber(root, 'hr', 'HR', ecg!.color, 486, 18, 52)
    this._addNumber(root, 'systolic', 'ART', art!.color, 486, 108, 36)
    this._addNumber(root, 'spo2', 'SpO2', pleth!.color, 486, 196, 48)
    this._addNumber(root, 'etco2', 'EtCO2', co2!.color, 486, 284, 40)
    this._addNumber(root, 'rr', 'RR', co2!.color, 610, 284, 40)
    const mode = makeLabel(t('VC-AC(試作の仮の表示)'), 18, THEME.text, true)
    mode.position.set(VENT_BOX.x + 10, VENT_BOX.y + 10)
    root.addChild(mode)
    const row = VENT_BOX.y + VENT_BOX.height - 74
    const vent: Array<[NumericKey, string]> = [
      ['ppeak', 'Ppeak'],
      ['peep', 'PEEP'],
      ['vte', 'VTe'],
      ['mve', 'MVe'],
      ['rr', 'fTotal']
    ]
    vent.forEach(([key, label], i) => {
      this._addNumber(root, key, label, THEME.text, 18 + i * 140, row, 34)
    })
  }
}
