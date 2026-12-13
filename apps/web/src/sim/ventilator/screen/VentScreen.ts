/**
 * 人工呼吸器マスターの PixiJS のキャンバス(1 つ。モニター+呼吸器の画面+操作パネル)。
 * canvas(2D)の描画で作り、WebGL は使わない(WebGL はページ全体で three.js の 1 つだけ。pixiWebglGuard.ts)。
 * 呼吸器の波形は、コアの take_samples のチャンネル 0〜2 を掃引でそのまま描く。数値は setView で受け取った値を出す。
 * 生体情報モニタは共通の部品(sim/shared/monitor の PatientMonitor)を同じアプリの子にする(WebGL を増やさない)。
 * カプノグラムはチャンネル 3、動脈圧の呼吸の揺れはチャンネル 4(食道内圧)から。時計はシミュレーションの時計(点の数 × 間隔)
 */
import { Container, Graphics, type Application } from 'pixi.js'
import type { Translate } from '@/i18n'
import { defaultMonitorConfig, PatientMonitor } from '@/sim/shared/monitor'
import { THEME } from '@/sim/pacemaker/screen/theme'
import { createPixiApp, fitResolution, type ScreenSize } from '@/sim/pacemaker/screen/viewportFit'
import { channelOf, MMHG_PER_CMH2O, monitorFrameOf } from '../monitorAdapter'
import type { SettingsSpec, View } from '../types'
import { syncBatchShader } from './batchShader'
import { ALARM_LABEL, NUMERIC_LABELS, settingsLine, ventNumerics } from './format'
import { canvasHeight, ventLayout, type ScreenLayout } from './layout'
import { buildParts, type ScreenTexts } from './parts'
import { blockPixiWebgl } from './pixiWebglGuard'
import { SweepTrace, valueToY } from './sweep'

/** 1 周の点の数(10 ms ごとで 6 秒)と、書いている位置の先に空ける点の数 */
const _SWEEP_POINTS = 600
const _SWEEP_GAP = 24

function _setText(text: { text: string }, next: string): void {
  if (text.text !== next) text.text = next
}

export class VentScreen {
  private readonly _traces = [0, 1, 2].map(() => new SweepTrace(_SWEEP_POINTS, _SWEEP_GAP))
  private readonly _lines = new Graphics()
  private _root = new Container()
  private _panel = new Container()
  private _texts: ScreenTexts | null = null
  private _layout: ScreenLayout
  private _showPanel: boolean
  private _cssWidth = 0
  private _view: View | null = null
  private _monitor: PatientMonitor | null = null
  private _intervalMs = 10

  private constructor(
    private readonly _app: Application,
    layout: ScreenLayout,
    showPanel: boolean,
    private readonly _t: Translate,
    private readonly _spec: SettingsSpec | null
  ) {
    this._layout = layout
    this._showPanel = showPanel
    this._build()
    _app.ticker.add(() => this._draw())
  }

  static async create(
    canvas: HTMLCanvasElement,
    layout: ScreenLayout,
    showPanel: boolean,
    t: Translate,
    spec: SettingsSpec | null
  ): Promise<VentScreen> {
    blockPixiWebgl()
    const size = { width: ventLayout(layout).width, height: canvasHeight(layout, showPanel) }
    const app = await createPixiApp(canvas, size, 'canvas')
    syncBatchShader(app)
    return new VentScreen(app, layout, showPanel, t, spec)
  }

  private get _size(): ScreenSize {
    return {
      width: ventLayout(this._layout).width,
      height: canvasHeight(this._layout, this._showPanel)
    }
  }

  /** PC とスマホの配置を切り替える(作り直す) */
  setLayout(layout: ScreenLayout): void {
    if (layout === this._layout) return
    this._layout = layout
    this._build()
  }

  /** 操作パネルを出す(compact でキャンバスの高さを伸ばす)か、上の 2 つだけにする */
  setPanel(show: boolean): void {
    if (show === this._showPanel) return
    this._showPanel = show
    this._resize()
  }

  /** 表示の幅(CSS の px)に合わせて描く細かさを変える */
  fitTo(cssWidth: number): void {
    this._cssWidth = cssWidth
    fitResolution(this._app, cssWidth, this._size)
  }

  /** 波形の点の間隔(ms。コアの sample_interval_ms) */
  setSampleInterval(ms: number): void {
    this._intervalMs = ms
  }

  /** フレームの波形(1 点につき channels 個の値)を足す */
  pushSamples(samples: Float32Array, channels: number): void {
    for (let i = 0; i + channels <= samples.length; i += channels) {
      for (let c = 0; c < 3; c++) this._traces[c]!.push(samples[i + c]!)
    }
    const points = Math.floor(samples.length / channels)
    const monitor = this._monitor
    if (!monitor || points === 0) return
    monitor.pushSamples('co2', channelOf(samples, channels, 3), this._intervalMs)
    const pes = samples[(points - 1) * channels + 4]!
    monitor.setThoracicMmHg(pes * MMHG_PER_CMH2O)
    monitor.advance(points * this._intervalMs)
  }

  setView(view: View): void {
    this._view = view
    const texts = this._texts
    this._monitor?.update(monitorFrameOf(view))
    if (!texts) return
    _setText(texts.mode, view.settings.mode)
    const alarms = view.alarms.map(kind => (ALARM_LABEL[kind] ? this._t(ALARM_LABEL[kind]) : kind))
    _setText(texts.alarm, alarms.join('  '))
    ventNumerics(view).forEach((value, i) => {
      const text = texts.numerics[i]
      if (text) _setText(text, value)
    })
    _setText(texts.settings, settingsLine(view))
    const fields = this._spec?.modes.find(mode => mode.mode === view.settings.mode)?.fields ?? []
    const names = fields.map(field => field.field).join(' / ')
    _setText(texts.spec, this._t('このモードの設定の項目: {names}', { names }))
  }

  /** 片付ける(キャンバスは呼ぶ側が持つ) */
  destroy(): void {
    this._app.destroy({ removeView: false }, { children: true })
  }

  private _build(): void {
    // 波形の線とモニターは作り直さずに使い回す(古い root と一緒に壊さない)
    this._root.removeChild(this._lines)
    if (this._monitor) this._root.removeChild(this._monitor)
    this._root.destroy({ children: true })
    this._root = new Container()
    this._panel = new Container()
    const spec = ventLayout(this._layout)
    const labels = NUMERIC_LABELS.map(([label, unit]) => `${label} ${unit}`)
    this._texts = buildParts(this._root, this._panel, spec, labels, this._t)
    this._placeMonitor()
    this._root.addChild(this._lines)
    this._app.stage.addChild(this._root)
    this._resize()
    if (this._view) this.setView(this._view)
  }

  /** 共通の生体情報モニタを枠の中に置く(配置を替えるときは config と大きさだけ替え、波形のバッファは残す) */
  private _placeMonitor(): void {
    const box = ventLayout(this._layout).monitor
    const config = defaultMonitorConfig(this._layout)
    const inset = 4
    if (this._monitor) {
      this._monitor.parent?.removeChild(this._monitor)
      this._monitor.setConfig(config)
      this._monitor.setSize(box.width - inset * 2, box.height - inset * 2)
    } else {
      this._monitor = new PatientMonitor({
        config,
        t: key => this._t(key),
        width: box.width - inset * 2,
        height: box.height - inset * 2
      })
    }
    this._monitor.position.set(box.x + inset, box.y + inset)
    this._root.addChild(this._monitor)
  }

  private _resize(): void {
    this._panel.visible = this._layout === 'wide' || this._showPanel
    const size = this._size
    this._app.renderer.resize(size.width, size.height)
    if (this._cssWidth > 0) fitResolution(this._app, this._cssWidth, size)
  }

  private _draw(): void {
    const g = this._lines.clear()
    for (const lane of ventLayout(this._layout).lanes) {
      const trace = this._traces[lane.channel]!
      const { x, y, width, height } = lane.box
      let drawing = false
      for (let i = 0; i < trace.points; i++) {
        if (!trace.visible(i)) {
          drawing = false
          continue
        }
        const px = x + (i / (trace.points - 1)) * width
        const py = y + valueToY(trace.values[i]!, lane.low, lane.high, height)
        if (drawing) g.lineTo(px, py)
        else g.moveTo(px, py)
        drawing = true
      }
      g.stroke({ width: 2, color: lane.color })
      const cursor = x + (trace.head / (trace.points - 1)) * width
      g.moveTo(cursor, y)
        .lineTo(cursor, y + height)
        .stroke({ width: 1, color: THEME.sweepCursor })
    }
  }
}
