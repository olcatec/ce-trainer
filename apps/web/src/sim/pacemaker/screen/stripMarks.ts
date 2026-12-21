/** 波形の下のマーカー(AP・AS・VP・VS・VR など)と、拍の間隔(ms) */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Chamber, SimEvent } from '../types'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeLabel } from './widgets'

/** マーカーの文字の種類(拍の間が狭いと、数字・札から省く) */
type MarkKind = 'marker' | 'number' | 'truth' | 'state'

interface Mark {
  tick: number
  kind: MarkKind
  text: Text
  /** マーカーの位置に短い線を引くか */
  line: boolean
  /** 刻みの位置から右へずらす幅(px) */
  dx: number
}

/** 心房から心室までの間隔を出す上限(ms)。これより長ければ、心房に続く心室の拍とみなさない */
const _MAX_AV_MS = 450
/** 感知の前のこの時間の中に同じ部屋の興奮が無ければ、心臓の興奮でない信号の感知(誤感知)とみなす */
const _OVERSENSE_MS = 150

/** 本当に起きていることの札の文言 */
export function truthLabels(t: Translate): TruthLabels {
  return {
    capture: t('捕捉'),
    noCapture: t('捕捉なし'),
    refractory: t('不応期'),
    fusion: t('フュージョン'),
    pseudofusion: t('偽フュージョン'),
    conducted: t('伝導'),
    escape: t('補充'),
    premature: t('期外収縮'),
    oversense: t('誤感知')
  }
}

export interface TruthLabels {
  capture: string
  noCapture: string
  refractory: string
  fusion: string
  pseudofusion: string
  conducted: string
  escape: string
  premature: string
  oversense: string
}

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
  private _lastAtrial: { tick: number; width: number } | null = null
  /** 本当に起きていること(捕捉・伝導・誤感知など)の札。null なら出さない(ゲームでは出さない) */
  private _truth: TruthLabels | null = null
  /** 部屋ごとの、いちばん新しい興奮の刻み(誤感知を見分ける) */
  private readonly _lastBeat: Record<Chamber, number | null> = { a: null, v: null }
  /** 心室の興奮(beat)の、いちばん新しい刻みと間隔。心拍はこちらから出す(誤感知のマーカーを数えない) */
  private _lastVentricularBeat: number | null = null
  private _beatInterval: number | null = null

  /** 札を心房と心室で別の段に出す(縦画面の幅の狭い波形) */
  private readonly _splitTruth: boolean
  /** 出す文字の種類(ペーパースピードを遅くして拍の間が狭くなると減らす) */
  private _shown: ReadonlySet<MarkKind> = new Set<MarkKind>(['marker', 'number', 'truth', 'state'])

  /** 文字が重なるときは、後から並べる方の文字を出さない(バーチャルペースメーカプログラマ。ペーパースピードを変えられる) */
  private readonly _avoidOverlap: boolean

  constructor(width: number, dual: boolean, splitTruth = false, avoidOverlap = false) {
    super()
    this._width = width
    this._avoidOverlap = avoidOverlap
    this._dual = dual
    this._splitTruth = dual && splitTruth
    this.addChild(this._ticks)
  }

  /** いちばん新しい拍の間隔(ms)。まだ 2 拍なければ null */
  get intervalMs(): number | null {
    return this._lastInterval[this._intervalChamber]
  }

  /**
   * いちばん新しい心室の興奮の間隔(ms)。まだ 2 拍なければ null。
   * マーカーの間隔(intervalMs)と違い、T 波などを誤って感知した VS を拍に数えない(2026-12-22)
   */
  get heartIntervalMs(): number | null {
    return this._beatInterval
  }

  setIntervalChamber(chamber: Chamber): void {
    this._intervalChamber = chamber
  }

  /**
   * 1 px あたりの時間(ms)から、出す文字を決める。13 ms までは全部、26 ms までは数字と札を省いてマーカーだけ、
   * それより遅ければマーカーの文字も出さず、マーカーの位置の短い線だけにする。
   * まばらな状態の文字(閾値テストの電圧など)は、いつも出す(重なりは avoidOverlap で避ける)
   */
  setDensity(msPerPx: number): void {
    const kinds: MarkKind[] =
      msPerPx <= 13
        ? ['marker', 'number', 'truth', 'state']
        : msPerPx <= 26
          ? ['marker', 'state']
          : ['state']
    this._shown = new Set(kinds)
  }

  /** 本当に起きていることの札を出す(labels)か、出さない(null) */
  setTruth(labels: TruthLabels | null): void {
    this._truth = labels
  }

  /** 本当に起きていることの札を、マーカーの下の段に出す */
  private _addTruth(event: SimEvent): void {
    const truth = this._truth
    if (!truth) return
    const chamber = 'chamber' in event ? event.chamber : 'v'
    const y = !this._dual ? 32 : this._splitTruth && chamber === 'v' ? 60 : 46
    if (event.type === 'beat') {
      this._lastBeat[event.chamber] = event.tick
      // 刺激で起きた興奮は、刺激の札(捕捉など)で分かるので出さない
      const text =
        event.origin === 'conducted'
          ? truth.conducted
          : event.origin === 'escape'
            ? truth.escape
            : event.origin === 'premature'
              ? truth.premature
              : null
      if (text) this._add(event.tick, makeLabel(text, 11, THEME.ecg, true), y, false, 0, 'truth')
      return
    }
    if (event.type === 'pace') {
      const [text, color] = _paceTruth(event.outcome, truth)
      this._add(event.tick, makeLabel(text, 11, color, true), y, false, 0, 'truth')
      return
    }
    if (event.type === 'sense') {
      const last = this._lastBeat[event.chamber]
      if (last === null || event.tick - last > _OVERSENSE_MS)
        this._add(
          event.tick,
          makeLabel(truth.oversense, 11, THEME.danger, true),
          y,
          false,
          0,
          'truth'
        )
    }
  }

  private _add(
    tick: number,
    text: Text,
    y: number,
    line: boolean,
    dx = 0,
    kind: MarkKind = 'marker'
  ): void {
    text.anchor.set(0.5, 0)
    text.y = y
    this.addChild(text)
    this._marks.push({ tick, kind, text, line, dx })
  }

  /**
   * 心房の拍から心室の拍までの間隔(ms)を、心房のマーカーのすぐ右に数字だけ小さく出す
   * (AV か PV かは、心房のマーカーが AP か AS かで分かる)
   */
  private _addAvDelay(vTick: number): void {
    const atrial = this._lastAtrial
    this._lastAtrial = null
    if (atrial === null) return
    const delay = vTick - atrial.tick
    if (delay < 0 || delay > _MAX_AV_MS) return
    const label = makeLabel(String(delay), 10, THEME.accentText)
    this._add(atrial.tick, label, 11, false, atrial.width / 2 + 3 + label.width / 2, 'number')
  }

  /** 出来事をマーカーにする。刺激が捕捉したかどうか(正解)は、setTruth で札を渡したときだけ出す */
  add(event: SimEvent): void {
    if (event.type === 'beat' && event.chamber === 'v') {
      const last = this._lastVentricularBeat
      if (last !== null && event.tick > last) this._beatInterval = event.tick - last
      this._lastVentricularBeat = event.tick
    }
    this._addTruth(event)
    if (event.type === 'test_started' || event.type === 'test_step') {
      const volts = `${(event.amplitude_cv / 100).toFixed(2)} V`
      const text = this._dual ? `${event.chamber.toUpperCase()} ${volts}` : volts
      this._add(event.tick, makeLabel(text, 12, THEME.warn, true), 50, false, 0, 'state')
      return
    }
    if (event.type === 'mode_switch' || event.type === 'vp_min_state') {
      const label = makeLabel(_stateText(event), 11, THEME.accentText, true)
      this._add(event.tick, label, 50, false, 0, 'state')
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
      this._lastAtrial = { tick: event.tick, width: marker.width }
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
        this._add(middle, makeLabel(String(interval), 11, THEME.faint), y + 4, false, 0, 'number')
      }
    }
    this._lastTick[event.chamber] = event.tick
  }

  /**
   * マーカーを並べ直す。`latest` は画面に出している最後の刻み、`visible` は画面に残る長さ。
   * `prune` が true なら、`keep`(既定は visible)より古いマーカーを捨てる(フリーズの間は捨てない)
   */
  layout(
    latest: number,
    visible: number,
    x: (tick: number) => number,
    prune: boolean,
    keep = visible
  ): void {
    if (prune) {
      this._marks = this._marks.filter(mark => {
        if (latest - mark.tick < keep) return true
        mark.text.destroy()
        return false
      })
    }
    const g = this._ticks.clear()
    /** 文字の代わりに、マーカーの位置へ短い線を引く(刺激は刺激の色) */
    const tick = (mark: Mark) => {
      const at = x(mark.tick)
      const top = mark.text.y
      g.moveTo(at, top)
        .lineTo(at, top + 14)
        .stroke({ width: 2, color: mark.text.style.fill as number })
    }
    const shownMarks: Mark[] = []
    for (const mark of this._marks) {
      const inside = mark.tick <= latest && latest - mark.tick < visible
      const shown = inside && this._shown.has(mark.kind)
      mark.text.visible = shown
      if (inside && !shown && mark.kind === 'marker' && !this._shown.has('marker')) tick(mark)
      if (!shown) continue
      const at = x(mark.tick)
      const half = mark.text.width / 2
      // 文字が左右の端で切れないようにする
      mark.text.x = Math.max(half + 6, Math.min(this._width - half - 6, at + mark.dx))
      if (mark.line) g.moveTo(at, 0).lineTo(at, 9).stroke({ width: 1.5, color: THEME.dim })
      shownMarks.push(mark)
    }
    if (this._avoidOverlap) this._hideOverlaps(shownMarks, tick)
  }

  /**
   * 重なる文字を隠す。マーカー・札・状態・数字の順に置いていき、先に置いた文字と重なるものは出さない
   * (隠したマーカーは短い線にする)
   */
  private _hideOverlaps(marks: Mark[], tick: (mark: Mark) => void): void {
    const rank: Record<MarkKind, number> = { marker: 0, truth: 1, state: 2, number: 3 }
    const ordered = [...marks].sort((a, b) => rank[a.kind] - rank[b.kind] || a.tick - b.tick)
    const placed: { left: number; right: number; top: number; bottom: number }[] = []
    for (const mark of ordered) {
      const half = mark.text.width / 2
      const box = {
        left: mark.text.x - half - 1,
        right: mark.text.x + half + 1,
        top: mark.text.y,
        bottom: mark.text.y + mark.text.height
      }
      const hit = placed.some(
        other =>
          box.left < other.right &&
          other.left < box.right &&
          box.top < other.bottom &&
          other.top < box.bottom
      )
      if (!hit) {
        placed.push(box)
        continue
      }
      mark.text.visible = false
      if (mark.kind === 'marker') tick(mark)
    }
  }
}

/** 波形の目盛り(200 ms と 1 秒)とレーンの境目。波形が流れないので、位置は変わらない */
export function makeStripGrid(
  width: number,
  laneHeights: readonly number[],
  windowMs: number
): Graphics {
  const bottom = laneHeights.reduce((sum, height) => sum + height, 0)
  const g = new Graphics()
  // 200 ms の線が詰まりすぎるペーパースピードでは、1 秒の線だけにする
  const step = (200 * width) / windowMs >= 5 ? 200 : 1000
  for (let tick = step; tick < windowMs; tick += step) {
    const x = (tick * width) / windowMs
    g.moveTo(x, 0).lineTo(x, bottom)
    g.stroke({ width: 1, color: tick % 1000 === 0 ? THEME.gridMajor : THEME.gridMinor })
  }
  let y = 0
  for (const height of laneHeights) {
    y += height
    g.moveTo(0, y).lineTo(width, y)
    g.stroke({ width: 1, color: THEME.border })
  }
  return g
}

/** 刺激の結果の札と色 */
function _paceTruth(
  outcome: Extract<SimEvent, { type: 'pace' }>['outcome'],
  truth: TruthLabels
): [string, number] {
  switch (outcome) {
    case 'capture':
      return [truth.capture, THEME.ecg]
    case 'fusion':
      return [truth.fusion, THEME.egm]
    case 'pseudofusion':
      return [truth.pseudofusion, THEME.egm]
    case 'no_capture_refractory':
      return [truth.refractory, THEME.warn]
    case 'no_capture_subthreshold':
      return [truth.noCapture, THEME.danger]
  }
}

/** モードスイッチと心室ペーシング抑制の状態の変化の印 */
function _stateText(event: SimEvent): string {
  if (event.type === 'mode_switch') return event.active ? 'MS ▶' : 'MS ■'
  if (event.type !== 'vp_min_state') return ''
  if (event.atrial_priority) return 'ADI ▶'
  return event.av_extended ? 'AV ▲' : 'DDD'
}
