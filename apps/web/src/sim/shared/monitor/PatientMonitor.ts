/**
 * 共通の生体情報モニタ(PixiJS の Container)。ほかの PixiJS のアプリに子として入れられる。
 * 口: setSize(幅, 高さ)・update(frame)・pushSamples(段, 点, 間隔 ms)・advance(シミュレーションの経過 ms)。
 * 時間はシミュレーションの時計だけで進める(壁の時計を見ない)ので、一時停止・早送りでもコアと食い違わない。
 * 表示だけの波形(source: 'synth')は、update で受け取った心拍数・S/D・SpO2 から advance のたびに作る。
 * setNumericTap で、数値の窓を押した知らせを受け取れる(上下限を変える窓は呼び出す側が出す)。
 */
import { Container, Rectangle } from 'pixi.js'
import { MonitorBand } from './band'
import { formatClock } from './format'
import { MonitorLane } from './lane'
import { NUMERIC_LABEL, TRACE_LABEL, traceRange } from './labels'
import { computeMonitorLayout, type MonitorLayout } from './layout'
import { evaluateLimits } from './limits'
import { startSynth, synthBlock, type SynthClock } from './synth'
import { NUMERIC_COLOR, SWEEP, TRACE_COLOR } from './theme'
import { NumericTile } from './tile'
import type {
  MonitorConfig,
  MonitorFrame,
  MonitorNumericKey,
  MonitorTraceKind,
  MonitorTranslate
} from './types'

export interface PatientMonitorOptions {
  config: MonitorConfig
  /** 文言の翻訳(既定はキーをそのまま出す) */
  t?: MonitorTranslate
  /** 表示だけの波形の seed */
  seed?: number
  width?: number
  height?: number
}

const _SYNTH_KINDS = ['ecg', 'abp', 'pleth'] as const

export class PatientMonitor extends Container {
  private _config: MonitorConfig
  private readonly _t: MonitorTranslate
  private readonly _seed: number
  private readonly _band: MonitorBand
  private readonly _lanes = new Map<MonitorTraceKind, MonitorLane>()
  private readonly _tiles = new Map<MonitorNumericKey, NumericTile>()
  private _layout: MonitorLayout
  private _width: number
  private _height: number
  private _frame: MonitorFrame = { alarms: [] }
  private _clockMs = 0
  private _synth: SynthClock
  private _thoracic = 0
  private _thoracicPrev = 0
  private _tappable = new Set<MonitorNumericKey>()
  private _onTap: ((key: MonitorNumericKey) => void) | null = null

  constructor(options: PatientMonitorOptions) {
    super()
    this._config = options.config
    this._t = options.t ?? (key => key)
    this._seed = options.seed ?? 1
    this._width = options.width ?? 960
    this._height = options.height ?? 420
    this._synth = startSynth(undefined, this._seed)
    this._band = new MonitorBand(this._t('消音中'))
    this.addChild(this._band)
    this._layout = this._relayout()
  }

  /** いまの区画(テストと、呼び出す側の当たり判定のため) */
  get layout(): MonitorLayout {
    return this._layout
  }

  /** シミュレーションの時計(ms) */
  get clockMs(): number {
    return this._clockMs
  }

  setSize(width: number, height: number): void {
    this._width = width
    this._height = height
    this._layout = this._relayout()
  }

  /** 段・数値の並び・上下限・wide と compact を替える(波形のバッファは残す) */
  setConfig(config: MonitorConfig): void {
    this._config = config
    this._layout = this._relayout()
    this.update(this._frame)
  }

  /** keys の数値の窓を押せるようにし、押したら onTap に知らせる(空で押せなくする) */
  setNumericTap(keys: readonly MonitorNumericKey[], onTap: (key: MonitorNumericKey) => void): void {
    this._tappable = new Set(keys)
    this._onTap = onTap
    for (const tile of this._tiles.values()) this._applyTap(tile)
  }

  private _applyTap(tile: NumericTile): void {
    const on = this._tappable.has(tile.key)
    tile.eventMode = on ? 'static' : 'auto'
    tile.cursor = on ? 'pointer' : 'default'
    const rect = this._layout.tiles.find(r => r.key === tile.key)
    tile.hitArea = on && rect ? new Rectangle(0, 0, rect.width, rect.height) : null
  }

  /** 消音の印を出す・消す(音を止めるのは呼び出す側) */
  setSilenced(silenced: boolean): void {
    this._band.setSilenced(silenced)
  }

  /** 動脈圧に足す胸腔内圧(mmHg)。次の advance で、前の値からなめらかにつなぐ */
  setThoracicMmHg(value: number): void {
    this._thoracic = value
  }

  update(frame: MonitorFrame): void {
    this._frame = frame
    const limits = this._config.limits
    const outside = new Set(evaluateLimits(frame, limits).map(v => v.key))
    for (const tile of this._tiles.values()) {
      tile.applyFrame(frame, limits?.[tile.key], outside.has(tile.key), this._clockMs)
    }
    this._band.setAlarms(frame.alarms)
    for (const [kind, lane] of this._lanes) {
      const range = traceRange(kind, frame)
      lane.setRange(range.min, range.max, range.scale)
    }
  }

  /** コアの波形の点(`intervalMs` ごと)を段に足す(source: 'samples' の段) */
  pushSamples(kind: MonitorTraceKind, samples: ArrayLike<number>, intervalMs: number): void {
    this._lane(kind).write(samples, intervalMs)
  }

  /** シミュレーションの時計を進め、表示だけの波形を作って描き直す */
  advance(ms: number): void {
    if (!(ms > 0)) return
    const before = Math.floor(this._clockMs / SWEEP.sampleMs)
    this._clockMs += ms
    const count = Math.floor(this._clockMs / SWEEP.sampleMs) - before
    if (count > 0) this._synthesize(count)
    this._band.setClock(formatClock(this._clockMs))
    this._band.tick(this._clockMs)
    for (const tile of this._tiles.values()) tile.tick(this._clockMs)
    for (const lane of this._lanes.values()) if (lane.visible) lane.redraw()
  }

  private _synthesize(count: number): void {
    const from = this._thoracicPrev
    const to = this._thoracic
    const thoracic = new Float32Array(count).map((_, i) => from + ((to - from) * (i + 1)) / count)
    this._thoracicPrev = to
    const f = this._frame
    const block = synthBlock(
      this._synth,
      {
        hrBpm: f.hr,
        seed: this._seed,
        abp: f.abp,
        plethAmp: f.spo2 === undefined ? 0 : 1,
        thoracicMmHg: thoracic
      },
      SWEEP.sampleMs,
      count
    )
    this._synth = block.clock
    for (const trace of this._config.traces) {
      if (trace.source !== 'synth') continue
      const kind = _SYNTH_KINDS.find(k => k === trace.kind)
      if (kind) this._lane(kind).write(block[kind], SWEEP.sampleMs)
    }
  }

  private _lane(kind: MonitorTraceKind): MonitorLane {
    let lane = this._lanes.get(kind)
    if (!lane) {
      // カプノグラムは波形の下を薄い縦線で塗る(多くの機種の見せ方)
      lane = new MonitorLane(this._t(TRACE_LABEL[kind]), TRACE_COLOR[kind], kind === 'co2')
      lane.visible = false
      this._lanes.set(kind, lane)
      this.addChild(lane)
    }
    return lane
  }

  private _relayout(): MonitorLayout {
    const layout = computeMonitorLayout(this._config, this._width, this._height)
    this._band.setRect(layout.band)
    for (const lane of this._lanes.values()) lane.visible = false
    for (const rect of layout.lanes) {
      const lane = this._lane(rect.trace.kind)
      lane.visible = true
      lane.position.set(rect.x, rect.y)
      lane.setRect(rect.width, rect.height)
      lane.redraw()
    }
    for (const tile of this._tiles.values()) tile.visible = false
    for (const rect of layout.tiles) {
      let tile = this._tiles.get(rect.key)
      if (!tile) {
        const [label, unit] = NUMERIC_LABEL[rect.key]
        tile = new NumericTile(rect.key, this._t(label), this._t(unit), NUMERIC_COLOR[rect.key])
        this._tiles.set(rect.key, tile)
        const key = rect.key
        tile.on('pointertap', () => {
          if (this._tappable.has(key)) this._onTap?.(key)
        })
        this.addChild(tile)
      }
      tile.visible = true
      tile.setRect(rect)
    }
    this._layout = layout
    for (const tile of this._tiles.values()) this._applyTap(tile)
    return layout
  }
}
