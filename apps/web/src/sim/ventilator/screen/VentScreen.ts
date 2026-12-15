/**
 * 人工呼吸器マスターの PixiJS のキャンバス(1 つ。モニター+呼吸器の画面+操作パネル)。
 * canvas(2D)の描画で作り、WebGL は使わない(WebGL はページ全体で three.js の 1 つだけ。pixiWebglGuard.ts)。
 * 呼吸器の波形は、コアの take_samples のチャンネル 0〜2 を掃引でそのまま描く。数値は setView で受け取った値を出す。
 * 生体情報モニタは共通の部品(sim/shared/monitor の PatientMonitor)を同じアプリの子にする(WebGL を増やさない)。
 * カプノグラムはチャンネル 3、動脈圧の呼吸の揺れはチャンネル 4(食道内圧)から。時計はシミュレーションの時計(点の数 × 間隔)。
 * 操作パネルの状態(PanelModel)は呼ぶ側が持ち、DOM の操作と分け合う。
 * 操作パネルの「設定」「アラーム」を開いている間は、波形と測定値を低くしてパネルを広く使う配置に作り直す(setOpen。layout.ts の open)
 * HR・ART・SpO2・EtCO2 の上下限はモニタの数値の窓を押して開く窓で変える(monitorAlarmPopup.ts。状態は MonitorAlarmModel を呼ぶ側が持つ)
 */
import { Container, type Application } from 'pixi.js'
import type { Translate } from '@/i18n'
import {
  defaultMonitorConfig,
  PatientMonitor,
  type MonitorConfig,
  type MonitorLimits
} from '@/sim/shared/monitor'
import { createPixiApp, fitResolution, type ScreenSize } from '@/sim/pacemaker/screen/viewportFit'
import { channelOf, MMHG_PER_CMH2O, monitorFrameOf, monitorLimitsOf } from '../monitorAdapter'
import type { SimEvent, View } from '../types'
import { syncBatchShader } from './batchShader'
import { VentHeader } from './header'
import { canvasHeight, ventLayout, type Box, type ScreenLayout, type VentLayout } from './layout'
import type { PanelModel } from './panelModel'
import { HoldView } from './holdView'
import { MonitorAlarmPopup } from './monitorAlarmPopup'
import { isMonitorAlarmKey, MONITOR_ALARM_KEYS, type MonitorAlarmModel } from './monitorAlarms'
import { PanelView } from './panelView'
import { buildFrames } from './parts'
import { blockPixiWebgl } from './pixiWebglGuard'
import { ReadoutView } from './readoutView'
import { SweepTrace } from './sweep'
import { Tabs } from '@/sim/pacemaker/screen/tabs'
import { LoopTrace } from './loopTrace'
import { LoopView } from './loopView'
import { allowVerticalPan } from './touchScroll'
import { BreathRecorder } from './actualBreath'
import { WaveLanes } from './waveLanes'

/** 1 周の点の数(10 ms ごとで 6 秒)と、書いている位置の先に空ける点の数 */
const _SWEEP_POINTS = 600
const _SWEEP_GAP = 24

interface _Parts {
  header: VentHeader
  lanes: WaveLanes
  /** ループ(PC はいつも・スマホは切り替えたときだけ) */
  loops: LoopView
  /** スマホの「波形 / ループ」の切り替え(PC は無い) */
  waveToggle: Tabs | null
  readouts: ReadoutView
  hold: HoldView
  panel: PanelView
  monitorAlarms: MonitorAlarmPopup
}

export class VentScreen {
  private readonly _traces = [0, 1, 2].map(() => new SweepTrace(_SWEEP_POINTS, _SWEEP_GAP))
  /** ループ(P-V・F-V)の点(配置を作り直しても残す) */
  private readonly _loops = new LoopTrace()
  /** スマホで波形の場所に出すもの(配置を作り直しても残す) */
  private _waveView: 'wave' | 'loop' = 'wave'
  /** 掃引の点ごとの、患者がトリガーした呼吸の始まりの印(1 = 印あり。波形と同じ位置で上書きする) */
  private readonly _triggers = new Uint8Array(_SWEEP_POINTS)
  /** 設定の絵に重ねる実際の 1 周期のための波形(配置を作り直しても残す) */
  private _recorder = new BreathRecorder()
  /** 最後に実際の 1 周期を取り出したときの、ためた点の数 */
  private _actualAt = -1
  private _root = new Container()
  private _parts: _Parts | null = null
  private _layout: ScreenLayout
  private _showPanel: boolean
  private _open: boolean
  private _cssWidth = 0
  private _view: View | null = null
  private _monitor: PatientMonitor | null = null
  private _limits: MonitorLimits | undefined
  private _limitsKey = ''
  private _intervalMs = 10
  private readonly _offTouch: () => void

  private constructor(
    private readonly _app: Application,
    layout: ScreenLayout,
    showPanel: boolean,
    open: boolean,
    private readonly _t: Translate,
    private readonly _panel: PanelModel,
    private readonly _monitorPanel: MonitorAlarmModel
  ) {
    this._layout = layout
    this._showPanel = showPanel
    this._open = open
    // 縦のスワイプはページのスクロールに通す(スマホで操作パネルがキャンバスを伸ばしても、ページを動かせるように)
    this._offTouch = allowVerticalPan(_app.canvas)
    this._build()
    _app.ticker.add(() => {
      const parts = this._parts
      if (!parts) return
      if (parts.lanes.visible) parts.lanes.draw(this._traces, this._triggers)
      if (parts.loops.visible) parts.loops.draw(this._loops)
    })
  }

  static async create(
    canvas: HTMLCanvasElement,
    layout: ScreenLayout,
    showPanel: boolean,
    open: boolean,
    t: Translate,
    panel: PanelModel,
    monitorPanel: MonitorAlarmModel
  ): Promise<VentScreen> {
    blockPixiWebgl()
    const size = {
      width: ventLayout(layout).width,
      height: canvasHeight(layout, showPanel, open)
    }
    const app = await createPixiApp(canvas, size, 'canvas')
    syncBatchShader(app)
    return new VentScreen(app, layout, showPanel, open, t, panel, monitorPanel)
  }

  private get _size(): ScreenSize {
    return {
      width: ventLayout(this._layout).width,
      height: canvasHeight(this._layout, this._showPanel, this._open)
    }
  }

  /** いま使う配置(区画を開いているかで替わる) */
  private get _spec(): VentLayout {
    return ventLayout(this._layout, this._open && (this._layout === 'wide' || this._showPanel))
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
    const before = this._spec
    this._showPanel = show
    if (this._spec !== before) this._build()
    else this._resize()
  }

  /** 操作パネルの「設定」「アラーム」を開いた(波形を低くする配置)か、閉じた(元の大きさ)か */
  setOpen(open: boolean): void {
    if (open === this._open) return
    const before = this._spec
    this._open = open
    if (this._spec !== before) this._build()
  }

  /** 表示の幅(CSS の px)に合わせて描く細かさを変える */
  fitTo(cssWidth: number): void {
    this._cssWidth = cssWidth
    fitResolution(this._app, cssWidth, this._size)
  }

  /** 波形の点の間隔(ms。コアの sample_interval_ms) */
  setSampleInterval(ms: number): void {
    if (ms !== this._intervalMs) this._recorder = new BreathRecorder(ms)
    this._intervalMs = ms
  }

  /**
   * フレームの波形(1 点につき channels 個の値)と出来事を足す。frameTick はフレームの最後の刻み
   * (出来事の breath_start を波形の点の位置に置き換える。患者がトリガーした呼吸に印を付ける。2026-12-15 オーナー指示)
   */
  pushSamples(
    samples: Float32Array,
    channels: number,
    events: readonly SimEvent[] = [],
    frameTick?: number
  ): void {
    this._recorder.push(samples, channels)
    const points = Math.floor(samples.length / channels)
    const starts =
      frameTick === undefined ? new Set<number>() : this._breathStarts(events, frameTick, points)
    for (let i = 0, k = 0; i + channels <= samples.length; i += channels, k++) {
      this._triggers[this._traces[0]!.head] = 0
      for (let c = 0; c < 3; c++) this._traces[c]!.push(samples[i + c]!)
      this._loops.push({ p: samples[i]!, f: samples[i + 1]!, v: samples[i + 2]! }, starts.has(k))
    }
    if (frameTick !== undefined) {
      this._recorder.markBreaths(events, frameTick, points)
      this._markTriggers(events, frameTick, points)
    }
    const monitor = this._monitor
    if (!monitor || points === 0) return
    monitor.pushSamples('co2', channelOf(samples, channels, 3), this._intervalMs)
    const pes = samples[(points - 1) * channels + 4]!
    monitor.setThoracicMmHg(pes * MMHG_PER_CMH2O)
    monitor.advance(points * this._intervalMs)
  }

  /** フレームの中で呼吸が始まった点の位置(0 からの番号) */
  private _breathStarts(
    events: readonly SimEvent[],
    frameTick: number,
    points: number
  ): Set<number> {
    const starts = new Set<number>()
    for (const event of events) {
      if (event.type !== 'breath_start' || typeof event.tick !== 'number') continue
      const back = Math.floor((frameTick - event.tick) / this._intervalMs)
      if (back >= 0 && back < points) starts.add(points - 1 - back)
    }
    return starts
  }

  /** 患者のトリガー(きっかけが流量か圧)で始まった呼吸の始まりの点に印を付ける */
  private _markTriggers(events: readonly SimEvent[], frameTick: number, points: number): void {
    const head = this._traces[0]!.head
    for (const event of events) {
      if (event.type !== 'breath_start' || typeof event.tick !== 'number') continue
      if (event['trigger'] === 'time') continue
      const back = Math.floor((frameTick - event.tick) / this._intervalMs)
      if (back < 0 || back >= points || back >= _SWEEP_POINTS) continue
      this._triggers[(head - 1 - back + _SWEEP_POINTS * 2) % _SWEEP_POINTS] = 1
    }
  }

  setView(view: View): void {
    this._view = view
    const limits = monitorLimitsOf(view)
    const key = JSON.stringify(limits)
    if (key !== this._limitsKey) {
      this._limitsKey = key
      this._limits = limits
      this._monitor?.setConfig(this._monitorConfig())
    }
    this._monitor?.update(monitorFrameOf(view, this._t))
    const parts = this._parts
    if (!parts) return
    parts.header.update(view)
    parts.readouts.update(view)
    parts.hold.update(view)
    parts.panel.setView(view)
    parts.monitorAlarms.setView(view)
    this._updateActual(parts.panel, view)
  }

  /** 設定の絵を出している間だけ、実際の 1 周期を取り出す(0.25 秒分の点がたまるごと) */
  private _updateActual(panel: PanelView, view: View): void {
    if (!panel.diagramVisible) return
    const total = this._recorder.total
    if (!panel.actualStale && total - this._actualAt < 25) return
    this._actualAt = total
    const settings = view.settings as unknown as Record<string, unknown>
    const mode = view.settings.mode
    panel.setActual({
      all: this._recorder.latest(mode, settings, 'all'),
      mandatory: this._recorder.latest(mode, settings, 'mandatory'),
      spontaneous: this._recorder.latest(mode, settings, 'spontaneous')
    })
  }

  /** 片付ける(キャンバスは呼ぶ側が持つ) */
  destroy(): void {
    this._offTouch()
    this._app.destroy({ removeView: false }, { children: true })
  }

  private _monitorConfig(): MonitorConfig {
    return { ...defaultMonitorConfig(this._layout), limits: this._limits }
  }

  private _build(): void {
    // モニターは作り直さずに使い回す(古い root と一緒に壊さない。波形のバッファを残す)
    if (this._monitor) this._root.removeChild(this._monitor)
    this._root.destroy({ children: true })
    this._root = new Container()
    const spec = this._spec
    this._root.addChild(buildFrames(spec))
    this._placeMonitor()
    const parts: _Parts = {
      header: new VentHeader(
        spec.header,
        spec.font.header,
        this._t,
        this._panel,
        spec.kind === 'wide'
      ),
      lanes: new WaveLanes(spec.lanes, spec.font.label),
      loops: new LoopView(spec.loops ?? _lanesArea(spec), spec.font.label),
      waveToggle: spec.loops ? null : this._buildWaveToggle(spec),
      readouts: new ReadoutView(spec, this._t),
      hold: new HoldView(spec, this._t),
      panel: new PanelView(spec, this._panel, this._t),
      monitorAlarms: new MonitorAlarmPopup(
        this._monitorAlarmBox(),
        spec.kind,
        spec.font,
        this._monitorPanel,
        this._t
      )
    }
    this._root.addChild(
      parts.header,
      parts.lanes,
      parts.loops,
      parts.readouts,
      parts.hold,
      parts.panel,
      parts.monitorAlarms
    )
    if (parts.waveToggle) this._root.addChild(parts.waveToggle)
    this._parts = parts
    this._applyWaveView()
    this._app.stage.addChild(this._root)
    this._resize()
    if (this._view) this.setView(this._view)
  }

  /** スマホの「波形 / ループ」の切り替え(気道内圧の段の右上。実機にもある表示の切り替えなのでキャンバスの中) */
  private _buildWaveToggle(spec: VentLayout): Tabs {
    const first = spec.lanes[0]!.box
    const w = 84
    const h = 36
    const toggle = new Tabs(
      [this._t('波形'), this._t('ループ')],
      w,
      index => {
        this._waveView = index === 0 ? 'wave' : 'loop'
        this._applyWaveView()
      },
      { height: h, fontSize: spec.font.label - 2 }
    )
    toggle.position.set(first.x + first.width - w * 2 - 4, first.y + 4)
    return toggle
  }

  /** 波形とループのどちらを出すか(PC はどちらも) */
  private _applyWaveView(): void {
    const parts = this._parts
    if (!parts) return
    if (!parts.waveToggle) {
      parts.lanes.visible = true
      parts.loops.visible = true
      return
    }
    const loop = this._waveView === 'loop'
    parts.lanes.visible = !loop
    parts.loops.visible = loop
    parts.waveToggle.select(loop ? 1 : 0)
  }

  /** モニタの上下限の窓の場所: PC は波形の部分(数値の窓は見えたまま)、スマホはモニタ全体 */
  private _monitorAlarmBox(): Box {
    const box = this._spec.monitor
    const tiles = this._monitor?.layout.tiles ?? []
    if (this._layout !== 'wide' || tiles.length === 0) return box
    const left = Math.min(...tiles.map(tile => tile.x))
    return { ...box, width: Math.max(480, left) }
  }

  /** 共通の生体情報モニタを枠の中に置く(配置を替えるときは config と大きさだけ替え、波形のバッファは残す) */
  private _placeMonitor(): void {
    const box = this._spec.monitor
    const inset = 4
    // スマホで区画を開いている間はモニタを出さない(波形のバッファは残すので、隠すだけ。上下限の窓も閉じる)
    if (!this._spec.showMonitor) {
      if (this._monitor) {
        this._monitor.visible = false
        this._root.addChild(this._monitor)
      }
      this._monitorPanel.close()
      return
    }
    if (this._monitor) {
      this._monitor.visible = true
      this._monitor.setConfig(this._monitorConfig())
      this._monitor.setSize(box.width - inset * 2, box.height - inset * 2)
    } else {
      this._monitor = new PatientMonitor({
        config: this._monitorConfig(),
        t: key => this._t(key),
        width: box.width - inset * 2,
        height: box.height - inset * 2
      })
      this._monitor.setNumericTap(MONITOR_ALARM_KEYS, key => {
        if (isMonitorAlarmKey(key)) this._monitorPanel.openGroup(key)
      })
    }
    this._monitor.position.set(box.x + inset, box.y + inset)
    this._root.addChild(this._monitor)
  }

  private _resize(): void {
    if (this._parts) this._parts.panel.visible = this._layout === 'wide' || this._showPanel
    const size = this._size
    this._app.renderer.resize(size.width, size.height)
    if (this._cssWidth > 0) fitResolution(this._app, this._cssWidth, size)
  }
}

/** 波形の段をまとめた区画(スマホでループを出す場所) */
function _lanesArea(spec: VentLayout): Box {
  const first = spec.lanes[0]!.box
  const last = spec.lanes[spec.lanes.length - 1]!.box
  return { x: first.x, y: first.y, width: first.width, height: last.y + last.height - first.y }
}
