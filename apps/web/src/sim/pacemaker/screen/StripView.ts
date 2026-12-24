/**
 * 波形とマーカー。左から右へ描き進め、右端まで行ったら左端へ戻って上書きする。
 * 描いている位置のすぐ先に「消去の帯」を置き、新しい波形と前の周の波形を分ける。
 * フリーズすると、その時点の画面を止めて残し、キャリパーで間隔を測れる(シミュレーションは進み続ける)。
 */
import { Container, Graphics } from 'pixi.js'
import type { Chamber, SimEvent } from '../types'
import type { Translate } from './actions'
import { Calipers } from './calipers'
import { makeStripGrid, StripMarks, type TruthLabels } from './stripMarks'
import { drawTraces } from './stripTraces'
import {
  BASE_PAPER_SPEED,
  ECG_FIT_MV,
  ECG_MM_PER_MV,
  ECG_MM_PER_MV_LOW,
  MAX_WINDOW_MS,
  windowForPaperSpeed,
  windowForPhysical
} from './speeds'
import { LAYOUT, THEME } from './theme'
import { makeLabel } from './widgets'

export interface StripChannel {
  /** コアの波形の中の位置(0: 体表・1: 心房・2: 心室) */
  index: number
  label: string
  color: number
  /** 帯の半分の高さに当たる大きさ(mV) */
  scaleMv: number
}

/** プログラマの波形(体表心電図・心房と心室の心内心電図。心房リードが無ければ心房は出さない) */
export function programmerChannels(hasALead: boolean, t: Translate): StripChannel[] {
  return [
    { index: 0, label: t('体表心電図'), color: THEME.ecg, scaleMv: 2 },
    ...(hasALead ? [{ index: 1, label: t('心房 心内心電図'), color: THEME.egm, scaleMv: 6 }] : []),
    { index: 2, label: t('心室 心内心電図'), color: THEME.egm, scaleMv: 12 }
  ]
}

const _MARKER_LANE = 68
/** 画面の幅に当たる時間(既定。25 mm/s) */
const _WINDOW = LAYOUT.windowMs
/** 消去の帯の、画面の幅に対する割合 */
const _GAP_RATIO = LAYOUT.eraseGapMs / LAYOUT.windowMs
/**
 * 波形をためておく長さ。ペーパースピードを遅くしたときに、前の波形をそのまま出せるように、
 * いちばん遅いペーパースピードの幅だけためる(刻みをこの長さで割った余りの位置に入れる)
 */
const _BUFFER = MAX_WINDOW_MS

/** 波形の見せ方の違い(縦画面の幅の狭い波形) */
export interface StripOptions {
  /** マーカーと札の段の高さ(既定 68) */
  markerLane?: number
  /** 本当に起きていることの札を、心房と心室で別の段に出す(幅が狭いと AV の間で重なる) */
  splitTruth?: boolean
  /** 重なる文字を隠す(バーチャルペースメーカプログラマ。ペーパースピードを遅くすると拍の間が狭くなる) */
  avoidOverlap?: boolean
  /**
   * 体表心電図のレーンの高さ(既定は、ほかのレーンと同じ)。実寸の感度(5 mm/mV)で QRS が収まるように、
   * 縦画面の幅の狭い波形で高くする
   */
  ecgLaneHeight?: number
}

export class StripView extends Container {
  private readonly _width: number
  /** 作ったときの高さ(テストの画面などで使う、いちばん高い形) */
  readonly fullHeight: number
  /** 波形の数(心房リードが無ければ 2) */
  readonly laneCount: number
  private readonly _channels: StripChannel[]
  private readonly _buffers: Float32Array[]
  /** 地・目盛り・名前(レーンの数で描き直す) */
  private readonly _back = new Container()
  private readonly _frame = new Graphics()
  private readonly _clip = new Graphics()
  private _height: number
  /** 出しているレーンの高さ(上から) */
  private _laneHeights: number[] = []
  private readonly _ecgLaneHeight: number | null
  /** 出しているレーンの数。設定の画面では 1(体表心電図だけ) */
  private _lanes: number
  private readonly _band = new Graphics()
  private readonly _traces = new Graphics()
  private readonly _marks: StripMarks
  private readonly _calipers: Calipers
  private _latest = 0
  /** 波形の下の、マーカーと札の段の高さ */
  private readonly _markerLane: number
  /** フリーズした時点の刻みと波形。フリーズしていなければ null */
  private _frozen: { latest: number; buffers: Float32Array[] } | null = null
  /** インテロゲートの前は false。体表心電図だけを出し、心内心電図とマーカーは出さない */
  private _connected = true
  /** 画面の幅に当たる時間(ペーパースピードで変わる)と、消去の帯の幅・描く長さ */
  private _window: number = _WINDOW
  private _gap: number = LAYOUT.eraseGapMs
  private _visible = _WINDOW - LAYOUT.eraseGapMs
  /** ペーパースピード(mm/s)と、実寸のときの 1 mm に当たる px(null は実寸にしない: 25 mm/s で 6 秒) */
  private _mmPerSecond = BASE_PAPER_SPEED
  private _pxPerMm: number | null = null
  /** 実寸のときの体表心電図の感度(mm/mV)。レーンが低ければ 1/4 感度に下げる */
  private _ecgMmPerMv = ECG_MM_PER_MV

  constructor(
    width: number,
    height: number,
    channels: StripChannel[],
    perMinute: (bpm: number) => string,
    frozenLabel: string,
    options: StripOptions = {}
  ) {
    super()
    this._markerLane = options.markerLane ?? _MARKER_LANE
    this._ecgLaneHeight = options.ecgLaneHeight ?? null
    this._width = width
    this.fullHeight = height
    this.laneCount = channels.length
    this._height = height
    this._channels = channels
    this._lanes = channels.length
    this._buffers = channels.map(() => new Float32Array(_BUFFER))
    this._marks = new StripMarks(
      width,
      channels.some(channel => channel.index === 1),
      options.splitTruth ?? false,
      options.avoidOverlap ?? false
    )
    this._calipers = new Calipers(width, height, _WINDOW, perMinute, frozenLabel)
    this._calipers.visible = false
    this.addChild(this._back, this._traces, this._marks, this._band, this._frame, this._clip)
    this.addChild(this._calipers)
    this.mask = this._clip
    this._layout()
  }

  /** 地・目盛り・レーンの名前・枠を、いまの高さとレーンの数で描き直す */
  private _layout(): void {
    const { _width: width, _height: height } = this
    for (const child of this._back.removeChildren()) child.destroy()
    this._laneHeights = this._measureLanes(height - this._markerLane)
    const bg = new Graphics().roundRect(0, 0, width, height, LAYOUT.radius).fill(THEME.stripBg)
    this._back.addChild(bg, makeStripGrid(width, this._laneHeights, this._window))
    const ecgHalf = (this._laneHeights[0] ?? 0) * 0.48
    this._ecgMmPerMv =
      this._pxPerMm !== null && ECG_FIT_MV * ECG_MM_PER_MV * this._pxPerMm > ecgHalf
        ? ECG_MM_PER_MV_LOW
        : ECG_MM_PER_MV
    let top = 0
    this._channels.slice(0, this._lanes).forEach((channel, lane) => {
      // 波形と重なっても読めるように、名前の下に地を敷く。実寸のときは体表心電図に感度を添える
      const text =
        this._pxPerMm !== null && channel.index === 0
          ? `${channel.label}  ${this._ecgMmPerMv} mm/mV`
          : channel.label
      const label = makeLabel(text, 12, channel.color, true)
      const y = top + 8
      top += this._laneHeights[lane] ?? 0
      label.position.set(20, y + 4)
      const plate = new Graphics()
        .roundRect(10, y, label.width + 20, 24, 12)
        .fill({ color: THEME.stripBg, alpha: 0.85 })
        .stroke({ width: 1, color: channel.color, alpha: 0.35 })
      this._back.addChild(plate, label)
    })
    this._frame
      .clear()
      .roundRect(0, 0, width, height, LAYOUT.radius)
      .stroke({ width: 1, color: THEME.border })
    this._clip.clear().roundRect(0, 0, width, height, LAYOUT.radius).fill(0xffffff)
    this._marks.y = top
  }

  /** レーンの高さ。体表心電図のレーンの高さが決まっていれば、残りをほかのレーンで分ける */
  private _measureLanes(total: number): number[] {
    const ecg = this._ecgLaneHeight
    const lanes = this._lanes
    if (ecg === null || lanes < 2 || this._channels[0]?.index !== 0)
      return Array.from({ length: lanes }, () => total / lanes)
    const rest = (total - ecg) / (lanes - 1)
    return [ecg, ...Array.from({ length: lanes - 1 }, () => rest)]
  }

  /**
   * レーンの数(上から)と高さを変える。ホームは 3 つのまま少し低く、設定とエピソードの画面は体表心電図だけ。
   * レーンを減らすときはフリーズを解く
   */
  setSize(lanes: number, height: number): void {
    const next = Math.max(1, Math.min(lanes, this._channels.length))
    if (next === this._lanes && height === this._height) return
    if (next < this._channels.length) this.setFrozen(false)
    this._lanes = next
    this._height = height
    this._calipers.setHeight(height)
    this._layout()
    this.redraw()
  }

  /** いちばん新しい拍の間隔(ms)。まだ 2 拍なければ null */
  get intervalMs(): number | null {
    return this._marks.intervalMs
  }

  /** いちばん新しい心室の興奮の間隔(ms)。帯の「心拍」に使う(誤感知のマーカーを数えない) */
  get heartIntervalMs(): number | null {
    return this._marks.heartIntervalMs
  }

  get frozen(): boolean {
    return this._frozen !== null
  }

  /** 機器とつながったか(インテロゲートが済んだか)を切り替える */
  setConnected(connected: boolean): void {
    this._connected = connected
    this._marks.visible = connected
  }

  /** 間隔(ms)を出す部屋を選ぶ */
  setIntervalChamber(chamber: Chamber): void {
    this._marks.setIntervalChamber(chamber)
  }

  /** 本当に起きていること(捕捉・伝導・誤感知など)の札を出す。null で出さない(バーチャルペースメーカプログラマだけ) */
  setTruth(labels: TruthLabels | null): void {
    this._marks.setTruth(labels)
  }

  /** フリーズする・解く。フリーズの間はキャリパーを出す */
  setFrozen(frozen: boolean): void {
    if (frozen === this.frozen) return
    this._frozen = frozen
      ? { latest: this._latest, buffers: this._buffers.map(buffer => buffer.slice()) }
      : null
    this._calipers.visible = frozen
    this.redraw()
  }

  /**
   * ペーパースピード(mm/s)と実寸の縮尺を変える。`pxPerMm` は 1 mm に当たる論理の px で、null なら実寸にしない
   * (25 mm/s で画面の幅が 6 秒)。実寸のときは、波形の幅を mm に直して、見える時間を決め、
   * 体表心電図を 5 mm/mV で描く(2026-12-20 オーナー決定)
   */
  setPaperScale(mmPerSecond: number, pxPerMm: number | null): void {
    const scaleChanged = pxPerMm !== this._pxPerMm
    this._mmPerSecond = mmPerSecond
    this._pxPerMm = pxPerMm
    const windowMs =
      pxPerMm === null
        ? windowForPaperSpeed(mmPerSecond)
        : windowForPhysical(this._width, pxPerMm, mmPerSecond)
    if (!this._setWindow(windowMs) && scaleChanged) {
      this._layout()
      this.redraw()
    }
  }

  /** いまのペーパースピード(mm/s) */
  get mmPerSecond(): number {
    return this._mmPerSecond
  }

  /**
   * 画面の幅に当たる時間(ms)を変える。ためてある波形とマーカーで、すぐ描き直す。変わらなければ false。
   * マーカーの文字は、拍の間が狭くなると重なるので、間隔の数字・札・マーカーの順に省く(StripMarks.setDensity)
   */
  private _setWindow(windowMs: number): boolean {
    const next = Math.max(500, Math.min(_BUFFER, windowMs))
    if (next === this._window) return false
    this._window = next
    this._gap = Math.round(next * _GAP_RATIO)
    this._visible = next - this._gap
    this._calipers.setWindow(next)
    this._marks.setDensity(next / this._width)
    this._layout()
    this.redraw()
    return true
  }

  /** 刻みの、画面の中の横の位置。1 周(画面の幅に当たる時間)ごとに左端へ戻る */
  private _x = (tick: number): number => ((tick % this._window) * this._width) / this._window

  /** コアから届いた波形と出来事をためる。`channelCount` は 1 刻みあたりの値の数。 */
  push(tick: number, samples: Float32Array, channelCount: number, events: SimEvent[]): void {
    const count = samples.length / channelCount
    const first = tick - count
    for (let i = 0; i < count; i++) {
      const slot = (first + i) % _BUFFER
      this._channels.forEach((channel, lane) => {
        const buffer = this._buffers[lane]
        if (buffer) buffer[slot] = samples[i * channelCount + channel.index] ?? 0
      })
    }
    this._latest = tick
    for (const event of events) this._marks.add(event)
  }

  redraw(): void {
    const latest = this._frozen?.latest ?? this._latest
    const buffers = this._frozen?.buffers ?? this._buffers
    this._traces.clear()
    if (latest > 0) {
      const channels = this._channels
        .slice(0, this._lanes)
        // インテロゲートの前は、体表心電図だけ
        .filter(channel => this._connected || channel.index === 0)
      drawTraces(
        this._traces,
        channels,
        buffers,
        this._laneHeights,
        latest,
        this._x,
        this._channels,
        {
          window: this._window,
          visible: this._visible,
          msPerPx: this._window / this._width
        },
        this._pxPerMm === null ? null : this._ecgMmPerMv * this._pxPerMm
      )
    }
    this._drawBand(latest)
    // マーカーは、いちばん遅いペーパースピードの幅だけ残す(遅くしたときに前のマーカーも出す)
    this._marks.layout(latest, this._visible, this._x, this._frozen === null, _BUFFER)
  }

  /** 消去の帯。描いている位置から先を隠す。右端をまたぐときは左端へ回り込む */
  private _drawBand(latest: number): void {
    const g = this._band.clear()
    if (latest === 0) return
    const x = this._x(latest)
    const width = (this._gap * this._width) / this._window
    const overflow = x + width - this._width
    g.rect(x, 0, Math.min(width, this._width - x), this._height)
    if (overflow > 0) g.rect(0, 0, overflow, this._height)
    g.fill(THEME.eraseBand)
    g.moveTo(x, 0).lineTo(x, this._height).stroke({ width: 2, color: THEME.sweepCursor })
  }
}
