/** 波形の下のマーカー(AP・AS・VP・VS・VR など)と、拍の間隔(ms) */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Chamber, SimEvent } from '../types'
import { THEME } from './theme'
import { makeLabel } from './widgets'

interface Mark {
  tick: number
  text: Text
  /** マーカーの位置に短い線を引くか */
  line: boolean
  /** 刻みの位置から右へずらす幅(px) */
  dx: number
}

/** 心房から心室までの間隔を出す上限(ms)。これより長ければ、心房に続く心室の拍とみなさない */
const _MAX_AV_MS = 450

export class StripMarks extends Container {
  private readonly _ticks = new Graphics()
  private readonly _width: number
  /** 心房のレーンがあるか(マーカーを 2 段に分ける) */
  private readonly _dual: boolean
  private _marks: Mark[] = []
  /** 部屋ごとの、いちばん新しい出来事の刻み */
  private readonly _lastTick: Record<Chamber, number | null> = { a: null, v: null }
  private readonly _lastInterval: Record<Chamber, number | null> = { a: null, v: null }
  /** 間隔(ms)を出す部屋。心室を刺激しないモードでは心房、ほかは心室 */
  private _intervalChamber: Chamber = 'v'
  /** いちばん新しい心房のマーカー(不応期の感知を除く)。心室の拍が来たら AV・PV の間隔を出す */
  private _lastAtrial: { tick: number; paced: boolean; width: number } | null = null

  constructor(width: number, dual: boolean) {
    super()
    this._width = width
    this._dual = dual
    this.addChild(this._ticks)
  }

  /** いちばん新しい拍の間隔(ms)。まだ 2 拍なければ null */
  get intervalMs(): number | null {
    return this._lastInterval[this._intervalChamber]
  }

  setIntervalChamber(chamber: Chamber): void {
    this._intervalChamber = chamber
  }

  private _add(tick: number, text: Text, y: number, line: boolean, dx = 0): void {
    text.anchor.set(0.5, 0)
    text.y = y
    this.addChild(text)
    this._marks.push({ tick, text, line, dx })
  }

  /**
   * 心房の拍から心室の拍までの間隔(ms)を、心房のマーカーのすぐ右に出す。
   * 心房ペースの後は AV、心房センスの後は PV(設定の名前と同じ)
   */
  private _addAvDelay(vTick: number): void {
    const atrial = this._lastAtrial
    this._lastAtrial = null
    if (atrial === null) return
    const delay = vTick - atrial.tick
    if (delay < 0 || delay > _MAX_AV_MS) return
    const label = makeLabel(`${atrial.paced ? 'AV' : 'PV'} ${delay}`, 11, THEME.accentText, true)
    this._add(atrial.tick, label, 10, false, atrial.width / 2 + 4 + label.width / 2)
  }

  /** 出来事をマーカーにする。刺激が捕捉したかどうか(正解)は出さない */
  add(event: SimEvent): void {
    if (event.type === 'test_started' || event.type === 'test_step') {
      const volts = `${(event.amplitude_cv / 100).toFixed(2)} V`
      const text = this._dual ? `${event.chamber.toUpperCase()} ${volts}` : volts
      this._add(event.tick, makeLabel(text, 12, THEME.warn, true), 50, false)
      return
    }
    if (event.type === 'mode_switch' || event.type === 'vp_min_state') {
      this._add(event.tick, makeLabel(_stateText(event), 11, THEME.accentText, true), 50, false)
      return
    }
    if (event.type !== 'pace' && event.type !== 'sense') return
    const chamber = event.chamber.toUpperCase()
    const refractory = event.type === 'sense' && event.refractory
    const kind = event.type === 'pace' ? 'P' : refractory ? 'R' : 'S'
    const color = event.type === 'pace' ? THEME.marker : refractory ? THEME.dim : THEME.text
    // 心房のレーンがあれば、心房のマーカーを上の段、心室を下の段に分ける
    const y = !this._dual ? 12 : event.chamber === 'a' ? 6 : 27
    const line = event.chamber === 'v' || !this._dual
    const marker = makeLabel(`${chamber}${kind}`, 15, color, true)
    this._add(event.tick, marker, y, line)
    if (refractory) return
    if (this._dual && event.chamber === 'a') {
      this._lastAtrial = { tick: event.tick, paced: event.type === 'pace', width: marker.width }
    } else if (this._dual) {
      this._addAvDelay(event.tick)
    }
    // 拍の間隔(ms)を、2 つのマーカーの間に出す
    const last = this._lastTick[event.chamber]
    if (last !== null) {
      const interval = event.tick - last
      this._lastInterval[event.chamber] = interval
      if (event.chamber === this._intervalChamber) {
        const middle = Math.round((event.tick + last) / 2)
        this._add(middle, makeLabel(String(interval), 11, THEME.faint), y + 4, false)
      }
    }
    this._lastTick[event.chamber] = event.tick
  }

  /**
   * マーカーを並べ直す。`latest` は画面に出している最後の刻み、`visible` は画面に残る長さ。
   * `prune` が true なら、画面から消えたマーカーを捨てる(フリーズの間は捨てない)
   */
  layout(latest: number, visible: number, x: (tick: number) => number, prune: boolean): void {
    if (prune) {
      this._marks = this._marks.filter(mark => {
        if (latest - mark.tick < visible) return true
        mark.text.destroy()
        return false
      })
    }
    const g = this._ticks.clear()
    for (const mark of this._marks) {
      const shown = mark.tick <= latest && latest - mark.tick < visible
      mark.text.visible = shown
      if (!shown) continue
      const at = x(mark.tick)
      const half = mark.text.width / 2
      // 文字が左右の端で切れないようにする
      mark.text.x = Math.max(half + 6, Math.min(this._width - half - 6, at + mark.dx))
      if (mark.line) g.moveTo(at, 0).lineTo(at, 9).stroke({ width: 1.5, color: THEME.dim })
    }
  }
}

/** 波形の目盛り(200 ms と 1 秒)とレーンの境目。波形が流れないので、位置は変わらない */
export function makeStripGrid(
  width: number,
  laneHeight: number,
  lanes: number,
  windowMs: number
): Graphics {
  const bottom = lanes * laneHeight
  const g = new Graphics()
  for (let tick = 200; tick < windowMs; tick += 200) {
    const x = (tick * width) / windowMs
    g.moveTo(x, 0).lineTo(x, bottom)
    g.stroke({ width: 1, color: tick % 1000 === 0 ? THEME.gridMajor : THEME.gridMinor })
  }
  for (let lane = 1; lane <= lanes; lane++) {
    g.moveTo(0, lane * laneHeight).lineTo(width, lane * laneHeight)
    g.stroke({ width: 1, color: THEME.border })
  }
  return g
}

/** モードスイッチと心室ペーシング抑制の状態の変化の印 */
function _stateText(event: SimEvent): string {
  if (event.type === 'mode_switch') return event.active ? 'MS ▶' : 'MS ■'
  if (event.type !== 'vp_min_state') return ''
  if (event.atrial_priority) return 'ADI ▶'
  return event.av_extended ? 'AV ▲' : 'DDD'
}
