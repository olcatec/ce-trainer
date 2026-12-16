/**
 * 波形の 1 段。左から右へ描き進め、右端で左端へ戻って上書きする(掃引)。
 * 描いている位置の先に消去の帯を置く。値は `SWEEP.sampleMs` ごとの輪のバッファにためる
 * (間隔の違う点は線形に補って詰め直す)。まだ書いていない所と NaN は描かない。
 */
import { Container, Graphics, Text } from 'pixi.js'
import { MONITOR_FONT, MONITOR_THEME, SWEEP } from './theme'

const _SLOTS = Math.round(SWEEP.windowMs / SWEEP.sampleMs)
const _GAP = Math.round(SWEEP.gapMs / SWEEP.sampleMs)
/** 塗りの縦線の間隔(px)と濃さ */
const _HATCH_PX = 4
const _HATCH_ALPHA = 0.25

export class MonitorLane extends Container {
  private readonly _buffer = new Float32Array(_SLOTS).fill(Number.NaN)
  private readonly _line = new Graphics()
  private readonly _divider = new Graphics()
  private readonly _label: Text
  private readonly _scaleText: Text
  /** 書いた時間の合計(ms) */
  private _headMs = 0
  private _last = Number.NaN
  private _width = 100
  private _height = 50
  private _min = 0
  private _max = 1

  constructor(
    label: string,
    private readonly _color: number,
    /** 波形の下(0 の線まで)を薄い縦線で塗る(カプノグラム) */
    private readonly _hatch = false
  ) {
    super()
    this._label = new Text({
      text: label,
      style: { fontFamily: MONITOR_FONT, fontSize: 13, fill: _color, fontWeight: '700' }
    })
    this._scaleText = new Text({
      text: '',
      style: { fontFamily: MONITOR_FONT, fontSize: 11, fill: MONITOR_THEME.dim }
    })
    this.addChild(this._divider, this._line, this._label, this._scaleText)
  }

  setRect(width: number, height: number): void {
    this._width = width
    this._height = height
    const size = Math.max(10, Math.min(15, Math.round(height * 0.16)))
    this._label.style.fontSize = size
    this._label.position.set(6, 3)
    this._scaleText.style.fontSize = Math.max(9, size - 3)
    this._scaleText.position.set(this._label.x + this._label.width + 8, 5)
    this._divider
      .clear()
      .moveTo(0, height - 0.5)
      .lineTo(width, height - 0.5)
      .stroke({ width: 1, color: MONITOR_THEME.divider })
  }

  /** 縦の幅(下の値・上の値)。`scaleText` は段の左上に小さく出す目盛りの文 */
  setRange(min: number, max: number, scaleText = ''): void {
    this._min = min
    this._max = max
    if (this._scaleText.text !== scaleText) this._scaleText.text = scaleText
  }

  /** いま書いている位置(ms。1 周で 0 に戻る) */
  get headMs(): number {
    return this._headMs % SWEEP.windowMs
  }

  /** `intervalMs` ごとの点を足す */
  write(values: ArrayLike<number>, intervalMs: number): void {
    for (let i = 0; i < values.length; i++) {
      const value = values[i] ?? Number.NaN
      const from = this._headMs
      const to = from + intervalMs
      const first = Math.floor(from / SWEEP.sampleMs)
      const last = Math.floor(to / SWEEP.sampleMs)
      for (let slot = first; slot < last; slot++) {
        const f = (slot * SWEEP.sampleMs - from) / intervalMs
        const prev = Number.isNaN(this._last) ? value : this._last
        this._buffer[slot % _SLOTS] = prev + (value - prev) * Math.max(0, f)
      }
      this._headMs = to
      this._last = value
    }
  }

  redraw(): void {
    const g = this._line.clear()
    // いちばん新しく書いた所(その次の所は、まだ前の周の値)
    const head = (Math.floor(this._headMs / SWEEP.sampleMs) - 1 + _SLOTS) % _SLOTS
    const top = this._height * 0.18
    const span = this._height * 0.74
    const range = this._max - this._min || 1
    if (this._hatch) this._drawHatch(g, head, top, span, range)
    let drawing = false
    for (let i = 0; i < _SLOTS; i++) {
      const ahead = (i - head + _SLOTS) % _SLOTS
      const value = this._buffer[i] ?? Number.NaN
      if ((ahead > 0 && ahead <= _GAP) || Number.isNaN(value)) {
        drawing = false
        continue
      }
      const clamped = Math.min(1.05, Math.max(-0.05, (value - this._min) / range))
      const x = (i / _SLOTS) * this._width
      const y = top + span * (1 - clamped)
      if (drawing) g.lineTo(x, y)
      else g.moveTo(x, y)
      drawing = true
    }
    g.stroke({ width: 1.6, color: this._color })
    if (this._headMs > 0) {
      const x = (head / _SLOTS) * this._width
      g.moveTo(x, top - 4)
        .lineTo(x, top + span + 4)
        .stroke({ width: 1, color: MONITOR_THEME.sweepCursor })
    }
  }

  /** 波形と 0 の線の間を、一定の間隔の縦線で塗る(消去の帯と、まだ書いていない所は塗らない) */
  private _drawHatch(g: Graphics, head: number, top: number, span: number, range: number): void {
    const base = top + span * (1 - Math.min(1.05, Math.max(-0.05, (0 - this._min) / range)))
    const step = Math.max(1, Math.round((_HATCH_PX / this._width) * _SLOTS))
    let any = false
    for (let i = 0; i < _SLOTS; i += step) {
      const ahead = (i - head + _SLOTS) % _SLOTS
      const value = this._buffer[i] ?? Number.NaN
      if ((ahead > 0 && ahead <= _GAP) || Number.isNaN(value)) continue
      const y = top + span * (1 - Math.min(1.05, Math.max(-0.05, (value - this._min) / range)))
      if (base - y < 1) continue
      const x = (i / _SLOTS) * this._width
      g.moveTo(x, y).lineTo(x, base)
      any = true
    }
    if (any) g.stroke({ width: 1, color: this._color, alpha: _HATCH_ALPHA })
  }
}
