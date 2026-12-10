/**
 * 波形とマーカー。左から右へ描き進め、右端まで行ったら左端へ戻って上書きする。
 * 描いている位置のすぐ先に「消去の帯」を置き、新しい波形と前の周の波形を分ける。
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Chamber, SimEvent } from '../types'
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

interface Mark {
  tick: number
  text: Text
  /** マーカーの位置に短い線を引くか */
  line: boolean
}

const _MARKER_LANE = 68
/** 画面の幅に当たる時間 */
const _WINDOW = LAYOUT.windowMs
/** 消去の帯の幅に当たる時間 */
const _GAP = LAYOUT.eraseGapMs
/** これより古い波形は、帯か次の周の波形で消えている */
const _VISIBLE = _WINDOW - _GAP
/** 波形を描くときにまとめる刻みの数 */
const _BUCKET = 4

export class StripView extends Container {
  private readonly _width: number
  private readonly _height: number
  private readonly _channels: StripChannel[]
  private readonly _buffers: Float32Array[]
  private readonly _laneHeight: number
  private readonly _band = new Graphics()
  private readonly _traces = new Graphics()
  private readonly _markLayer = new Container()
  private _marks: Mark[] = []
  private _latest = 0
  /** インテロゲートの前は false。体表心電図だけを出し、心内心電図とマーカーは出さない */
  private _connected = true
  /** 部屋ごとの、いちばん新しい出来事の刻み */
  private readonly _lastTick: Record<Chamber, number | null> = { a: null, v: null }
  private readonly _lastInterval: Record<Chamber, number | null> = { a: null, v: null }
  /** 間隔(ms)を出す部屋。AAI では心房、ほかは心室 */
  private _intervalChamber: Chamber = 'v'
  /** 心房のレーンがあるか(マーカーを 2 段に分ける) */
  private readonly _dual: boolean

  constructor(width: number, height: number, channels: StripChannel[]) {
    super()
    this._width = width
    this._height = height
    this._channels = channels
    this._dual = channels.some(channel => channel.index === 1)
    this._buffers = channels.map(() => new Float32Array(_WINDOW))
    this._laneHeight = (height - _MARKER_LANE) / channels.length
    const shape = () => new Graphics().roundRect(0, 0, width, height, LAYOUT.radius)
    const clip = shape().fill(0xffffff)
    const frame = shape().stroke({ width: 1, color: THEME.border })
    this.addChild(shape().fill(THEME.stripBg), this._makeGrid(), this._traces, this._markLayer)
    this.addChild(this._band, frame, clip)
    this.mask = clip
    channels.forEach((channel, lane) => {
      // 波形と重なっても読めるように、名前の下に地を敷く
      const label = makeLabel(channel.label, 12, channel.color, true)
      const y = lane * this._laneHeight + 8
      label.position.set(20, y + 4)
      const plate = new Graphics()
        .roundRect(10, y, label.width + 20, 24, 12)
        .fill({ color: THEME.stripBg, alpha: 0.85 })
        .stroke({ width: 1, color: channel.color, alpha: 0.35 })
      this.addChild(plate, label)
    })
  }

  /** いちばん新しい拍の間隔(ms)。まだ 2 拍なければ null */
  get intervalMs(): number | null {
    return this._lastInterval[this._intervalChamber]
  }

  /** 機器とつながったか(インテロゲートが済んだか)を切り替える */
  setConnected(connected: boolean): void {
    this._connected = connected
    this._markLayer.visible = connected
  }

  /** 間隔(ms)を出す部屋を選ぶ */
  setIntervalChamber(chamber: Chamber): void {
    this._intervalChamber = chamber
  }

  /** 刻みの、画面の中の横の位置。1 周(`_WINDOW`)ごとに左端へ戻る */
  private _x(tick: number): number {
    return ((tick % _WINDOW) * this._width) / _WINDOW
  }

  /** コアから届いた波形と出来事をためる。`channelCount` は 1 刻みあたりの値の数。 */
  push(tick: number, samples: Float32Array, channelCount: number, events: SimEvent[]): void {
    const count = samples.length / channelCount
    const first = tick - count
    for (let i = 0; i < count; i++) {
      const slot = (first + i) % _WINDOW
      this._channels.forEach((channel, lane) => {
        const buffer = this._buffers[lane]
        if (buffer) buffer[slot] = samples[i * channelCount + channel.index] ?? 0
      })
    }
    this._latest = tick
    for (const event of events) this._addEvent(event)
  }

  private _addMark(tick: number, text: Text, y: number, line: boolean): void {
    text.anchor.set(0.5, 0)
    text.y = this._channels.length * this._laneHeight + y
    this._markLayer.addChild(text)
    this._marks.push({ tick, text, line })
  }

  /** 出来事をマーカーにする。刺激が捕捉したかどうか(正解)は出さない */
  private _addEvent(event: SimEvent): void {
    if (event.type === 'test_started' || event.type === 'test_step') {
      const volts = `${(event.amplitude_cv / 100).toFixed(2)} V`
      const text = this._dual ? `${event.chamber.toUpperCase()} ${volts}` : volts
      this._addMark(event.tick, makeLabel(text, 12, THEME.warn, true), 50, false)
      return
    }
    if (event.type !== 'pace' && event.type !== 'sense') return
    const chamber = event.chamber.toUpperCase()
    const refractory = event.type === 'sense' && event.refractory
    const kind = event.type === 'pace' ? 'P' : refractory ? 'R' : 'S'
    const color = event.type === 'pace' ? THEME.marker : refractory ? THEME.dim : THEME.text
    // 心房のレーンがあれば、心房のマーカーを上の段、心室を下の段に分ける
    const y = !this._dual ? 12 : event.chamber === 'a' ? 6 : 27
    this._addMark(
      event.tick,
      makeLabel(`${chamber}${kind}`, 15, color, true),
      y,
      event.chamber === 'v' || !this._dual
    )
    if (refractory) return
    // 拍の間隔(ms)を、2 つのマーカーの間に出す
    const last = this._lastTick[event.chamber]
    if (last !== null) {
      const interval = event.tick - last
      this._lastInterval[event.chamber] = interval
      if (event.chamber === this._intervalChamber) {
        const middle = Math.round((event.tick + last) / 2)
        this._addMark(middle, makeLabel(String(interval), 11, THEME.faint), y + 4, false)
      }
    }
    this._lastTick[event.chamber] = event.tick
  }

  redraw(): void {
    this._drawTraces()
    this._drawBand()
    this._marks = this._marks.filter(mark => {
      if (this._latest - mark.tick < _VISIBLE) return true
      mark.text.destroy()
      return false
    })
    const bottom = this._channels.length * this._laneHeight
    for (const mark of this._marks) {
      const x = this._x(mark.tick)
      const half = mark.text.width / 2
      // 文字が左右の端で切れないようにする
      mark.text.x = Math.max(half + 6, Math.min(this._width - half - 6, x))
      if (!mark.line || !this._connected) continue
      this._traces
        .moveTo(x, bottom)
        .lineTo(x, bottom + 9)
        .stroke({ width: 1.5, color: THEME.dim })
    }
  }

  /** 目盛り(200 ms と 1 秒)。波形が流れないので、位置は変わらない */
  private _makeGrid(): Graphics {
    const bottom = this._channels.length * this._laneHeight
    const g = new Graphics()
    for (let tick = 200; tick < _WINDOW; tick += 200) {
      const x = (tick * this._width) / _WINDOW
      g.moveTo(x, 0).lineTo(x, bottom)
      g.stroke({ width: 1, color: tick % 1000 === 0 ? THEME.gridMajor : THEME.gridMinor })
    }
    for (let lane = 1; lane <= this._channels.length; lane++) {
      g.moveTo(0, lane * this._laneHeight).lineTo(this._width, lane * this._laneHeight)
      g.stroke({ width: 1, color: THEME.border })
    }
    return g
  }

  /** 消去の帯。描いている位置から先を隠す。右端をまたぐときは左端へ回り込む */
  private _drawBand(): void {
    const g = this._band.clear()
    if (this._latest === 0) return
    const x = this._x(this._latest)
    const width = (_GAP * this._width) / _WINDOW
    const overflow = x + width - this._width
    g.rect(x, 0, Math.min(width, this._width - x), this._height)
    if (overflow > 0) g.rect(0, 0, overflow, this._height)
    g.fill(THEME.eraseBand)
    g.moveTo(x, 0).lineTo(x, this._height).stroke({ width: 2, color: THEME.sweepCursor })
  }

  private _drawTraces(): void {
    const g = this._traces.clear()
    if (this._latest === 0) return
    const start = Math.ceil(Math.max(0, this._latest - _VISIBLE) / _BUCKET) * _BUCKET
    this._channels.forEach((channel, lane) => {
      const buffer = this._buffers[lane]
      if (!buffer || (!this._connected && channel.index !== 0)) return
      const mid = (lane + 0.5) * this._laneHeight
      const gain = (this._laneHeight * 0.42) / channel.scaleMv
      let begun = false
      for (let tick = start; tick < this._latest; tick += _BUCKET) {
        // 左端へ戻るところで線を切る(前の周の右端と結ばない)
        if (tick % _WINDOW === 0) begun = false
        // 4 ms の中でいちばん振れの大きい値を使う(細いスパイクを落とさない)
        let peak = 0
        for (let i = tick; i < Math.min(tick + _BUCKET, this._latest); i++) {
          const value = buffer[i % _WINDOW] ?? 0
          if (Math.abs(value) > Math.abs(peak)) peak = value
        }
        const limited = Math.max(-channel.scaleMv, Math.min(channel.scaleMv, peak))
        const x = this._x(tick)
        const y = mid - limited * gain
        if (begun) g.lineTo(x, y)
        else g.moveTo(x, y)
        begun = true
      }
      g.stroke({ width: 1.8, color: channel.color })
    })
  }
}
