/**
 * バーチャルペースメーカプログラマの刺激伝導系の絵(2026-12-19 オーナー依頼。SVG の 2D・パネルの列の上に固定)。
 * コアの出来事(atrial_activation・beat・pace・sense)から、心臓の各部がいつ興奮するかの時間割を作り、
 * 描く時刻ごとの状態(興奮の波の半径・伝導路の進み・リードの印)を返す。描くのは ConductionHeart.vue。
 *
 * 時刻はコアの刻み(1 ms)。房室結節を通る興奮は、心房が興奮した時点で心室へ着く刻み(av_due)が分かるので、
 * ヒス束・脚・プルキンエ線維はその刻みから逆算して先に描ける(描く時刻を遅らせなくてよい)。
 * 時間の割り振りは見せるための目安で、コアのモデルにはない(コアは心房・心室の興奮の刻みだけを持つ)
 */
import type { AtrialSource, AvOutcome, Chamber, SimEvent } from '../types'

export interface Point {
  x: number
  y: number
}

/** 絵の座標(viewBox 0 0 320 300。ConductionHeart.vue の図と合わせる) */
export const ANCHORS = {
  sa: { x: 92, y: 46 },
  avn: { x: 150, y: 138 },
  aLead: { x: 136, y: 56 },
  vLead: { x: 176, y: 254 },
  /** 房室結節を通って来た興奮が心室の筋に出るところ(心室中隔の中ほど) */
  septum: { x: 180, y: 210 },
  /** 補充調律が出るところ(ヒス束の先) */
  hisEnd: { x: 160, y: 158 },
  /** 心室期外収縮が出るところ(左室の自由壁) */
  pvc: { x: 262, y: 200 }
} as const satisfies Record<string, Point>

/** 心房細動の f 波を散らす位置(右房・左房の中) */
const _AF_POINTS: readonly Point[] = [
  { x: 70, y: 70 },
  { x: 110, y: 95 },
  { x: 80, y: 118 },
  { x: 125, y: 70 },
  { x: 195, y: 70 },
  { x: 235, y: 95 },
  { x: 205, y: 115 },
  { x: 250, y: 65 }
]

export type PathId = 'internodal' | 'bachmann' | 'his' | 'rbb' | 'lbb' | 'purkinjeR' | 'purkinjeL'
export const PATH_IDS: readonly PathId[] = [
  'internodal',
  'bachmann',
  'his',
  'rbb',
  'lbb',
  'purkinjeR',
  'purkinjeL'
]
export type Region = 'atria' | 'ventricles'
export type MarkKind = 'pace' | 'sense' | 'senseRefractory' | 'noCapture' | 'refractory' | 'block'
export type MarkAt = Chamber | 'avn'

export interface ConductionContext {
  aErpMs: number
  vErpMs: number
  /** 0 は室房伝導なし */
  vaConductionMs: number
}

interface Segment {
  path: PathId
  start: number
  end: number
  reverse: boolean
  /** ここで止まった(心室の刺激とぶつかった) */
  cut?: number
}

interface Front {
  region: Region
  origin: Point
  start: number
  duration: number
  refractoryUntil: number
}

interface Glow {
  node: 'sa' | 'avn'
  start: number
  end: number
}

interface Mark {
  kind: MarkKind
  at: MarkAt
  start: number
}

interface Wavelet {
  point: Point
  start: number
}

/** 房室結節を通って心室へ向かっている興奮(心室の刺激とぶつかったら止める) */
interface Descending {
  due: number
  segments: Segment[]
  front: Front
}

export interface FrontFrame {
  region: Region
  cx: number
  cy: number
  r: number
  /** 波の先の明るい輪の濃さ(0〜1) */
  ring: number
  /** 興奮した後の不応期の色の濃さ(0〜1) */
  fill: number
}

export interface PathFrame {
  progress: number
  opacity: number
  reverse: boolean
}

export interface HeartFrame {
  fronts: FrontFrame[]
  paths: Record<PathId, PathFrame>
  nodes: Record<'sa' | 'avn', number>
  marks: { kind: MarkKind; at: MarkAt; age: number }[]
  wavelets: { cx: number; cy: number; r: number; opacity: number }[]
}

const _RADIUS: Record<Region, number> = { atria: 240, ventricles: 270 }
const _MARK_LIFE: Record<MarkKind, number> = {
  pace: 90,
  sense: 160,
  senseRefractory: 160,
  noCapture: 700,
  refractory: 700,
  block: 700
}
const _PATH_FADE_MS = 140
const _FRONT_FADE_MS = 60
const _REFRACTORY_FADE_MS = 160
/** f 波の小さな波の長さ(重なって見えるよう、f 波の間隔 150〜250 ms と同じくらい) */
const _WAVELET_MS = 220
const _KEEP_MS = 4000

const _clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export class ConductionTimeline {
  private _fronts: Front[] = []
  private _segments: Segment[] = []
  private _glows: Glow[] = []
  private _marks: Mark[] = []
  private _wavelets: Wavelet[] = []
  private _descending: Descending[] = []

  constructor(private readonly _context: () => ConductionContext) {}

  /** 出来事を時刻の順に受け取る */
  push(events: readonly SimEvent[]): void {
    for (const event of events) this._add(event)
    const last = events.at(-1)?.tick
    if (last !== undefined) this._prune(last - _KEEP_MS)
  }

  /** いまある時間割を捨てる(シミュレーションを作り直したとき) */
  clear(): void {
    this._fronts = []
    this._segments = []
    this._glows = []
    this._marks = []
    this._wavelets = []
    this._descending = []
  }

  private _add(event: SimEvent): void {
    switch (event.type) {
      case 'atrial_activation':
        this._atrial(event.tick, event.source, event.av, event.av_due)
        return
      case 'beat':
        if (event.chamber === 'v') this._ventricular(event.tick, event.origin)
        return
      case 'pace':
        this._marks.push({ kind: 'pace', at: event.chamber, start: event.tick })
        if (event.outcome === 'no_capture_subthreshold')
          this._marks.push({ kind: 'noCapture', at: event.chamber, start: event.tick })
        if (event.outcome === 'no_capture_refractory')
          this._marks.push({ kind: 'refractory', at: event.chamber, start: event.tick })
        return
      case 'sense':
        this._marks.push({
          kind: event.refractory ? 'senseRefractory' : 'sense',
          at: event.chamber,
          start: event.tick
        })
        return
      default:
        return
    }
  }

  private _atrial(t: number, source: AtrialSource, av: AvOutcome, due: number | undefined): void {
    const { aErpMs } = this._context()
    const front = (origin: Point, duration: number) =>
      this._fronts.push({
        region: 'atria',
        origin,
        start: t,
        duration,
        refractoryUntil: t + aErpMs
      })
    let arrival = t
    switch (source) {
      case 'sinus':
        this._glows.push({ node: 'sa', start: t - 15, end: t + 30 })
        front(ANCHORS.sa, 90)
        this._segment('internodal', t, t + 40)
        this._segment('bachmann', t, t + 30)
        arrival = t + 40
        break
      case 'paced':
        front(ANCHORS.aLead, 110)
        this._segment('bachmann', t + 15, t + 45)
        arrival = t + 60
        break
      case 'fibrillation':
        // 心房のあちこちで小さな興奮が同時に起きている様子(2 か所に散らす)
        this._wavelets.push(
          { point: _AF_POINTS[t % _AF_POINTS.length]!, start: t },
          { point: _AF_POINTS[(t * 3 + 5) % _AF_POINTS.length]!, start: t }
        )
        arrival = t + 20
        break
      case 'retrograde':
        front(ANCHORS.avn, 90)
        return
    }
    if (av === 'conducted' && due !== undefined) this._descend(arrival, due)
    if (av === 'blocked' && source !== 'fibrillation') {
      this._glows.push({ node: 'avn', start: arrival, end: arrival + 60 })
      this._marks.push({ kind: 'block', at: 'avn', start: arrival + 60 })
    }
  }

  /** 房室結節 → ヒス束 → 脚 → プルキンエ線維 → 心室の筋(心室へ着く刻み due から逆算する) */
  private _descend(arrival: number, due: number): void {
    const hisStart = Math.max(arrival + 10, due - 45)
    this._glows.push({ node: 'avn', start: arrival, end: hisStart })
    const segments = [
      this._segment('his', hisStart, Math.max(hisStart + 10, due - 28)),
      this._segment('rbb', Math.max(hisStart + 10, due - 28), due - 6),
      this._segment('lbb', Math.max(hisStart + 10, due - 28), due - 8),
      this._segment('purkinjeR', due - 6, due + 16),
      this._segment('purkinjeL', due - 8, due + 14)
    ]
    const front: Front = {
      region: 'ventricles',
      origin: ANCHORS.septum,
      start: due,
      duration: 80,
      refractoryUntil: due + this._context().vErpMs
    }
    this._fronts.push(front)
    this._descending.push({ due, segments, front })
  }

  private _ventricular(t: number, origin: string | undefined): void {
    const { vErpMs, vaConductionMs } = this._context()
    // 房室結節を順に通っている途中の興奮があれば、心室の興奮は逆行できない(コアと同じ。エンジン 0.11.0)
    const antegradeInFlight = this._descending.some(item => item.due > t + 4)
    const front = (from: Point, duration: number) =>
      this._fronts.push({
        region: 'ventricles',
        origin: from,
        start: t,
        duration,
        refractoryUntil: t + vErpMs
      })
    if (origin === 'conducted') {
      // 心房の興奮から描いていなければ(開いた直後など)、ここから描く
      const index = this._descending.findIndex(item => Math.abs(item.due - t) <= 2)
      if (index >= 0) this._descending.splice(index, 1)
      else {
        this._segment('purkinjeR', t - 6, t + 16)
        this._segment('purkinjeL', t - 8, t + 14)
        front(ANCHORS.septum, 80)
      }
      return
    }
    if (origin === 'paced') {
      this._occupy(t, vErpMs)
      front(ANCHORS.vLead, 170)
    } else if (origin === 'fusion') {
      this._descending.splice(0)
      front(ANCHORS.vLead, 120)
    } else if (origin === 'premature') {
      // 心室期外収縮: 刺激伝導系の外から始まり、筋を伝わるので広がりが遅い(幅の広い QRS)
      this._occupy(t, vErpMs)
      front(ANCHORS.pvc, 190)
    } else if (origin === 'escape') {
      this._occupy(t, vErpMs)
      this._segment('rbb', t - 18, t)
      this._segment('lbb', t - 18, t)
      this._segment('purkinjeR', t, t + 22)
      this._segment('purkinjeL', t, t + 20)
      front(ANCHORS.hisEnd, 100)
    }
    // 房室結節を通って来た興奮でなければ、心房へ逆行しうる(ヒス束を逆に上る)
    if (vaConductionMs > 0 && !antegradeInFlight) {
      const hisUp = Math.min(40, vaConductionMs / 3)
      this._segment('his', t + 10, t + 10 + hisUp, true)
      this._glows.push({ node: 'avn', start: t + 10 + hisUp, end: t + vaConductionMs })
    }
  }

  /**
   * 刺激・補充収縮の興奮が先に心室を占めた。不応期の中に着くはずだった下りてくる興奮は、心室の筋へ出られない
   * (コアも捨てる)。不応期の後に着く興奮は、そのまま描く
   */
  private _occupy(t: number, vErpMs: number): void {
    this._descending = this._descending.filter(item => {
      if (item.due >= t + vErpMs) return true
      if (item.due > t + 4) this._collide(item, t)
      return false
    })
  }

  private _collide(item: Descending, t: number): void {
    this._fronts = this._fronts.filter(front => front !== item.front)
    for (const segment of item.segments) {
      if (segment.start >= t) this._segments = this._segments.filter(other => other !== segment)
      else if (segment.end > t) segment.cut = t
    }
  }

  private _segment(path: PathId, start: number, end: number, reverse = false): Segment {
    const segment: Segment = { path, start, end: Math.max(end, start + 1), reverse }
    this._segments.push(segment)
    return segment
  }

  private _prune(before: number): void {
    this._fronts = this._fronts.filter(
      front => front.refractoryUntil + _REFRACTORY_FADE_MS > before
    )
    this._segments = this._segments.filter(segment => segment.end + _PATH_FADE_MS > before)
    this._glows = this._glows.filter(glow => glow.end + _PATH_FADE_MS > before)
    this._marks = this._marks.filter(mark => mark.start + _MARK_LIFE[mark.kind] > before)
    this._wavelets = this._wavelets.filter(wavelet => wavelet.start + _WAVELET_MS > before)
    this._descending = this._descending.filter(item => item.due + 500 > before)
  }

  /** 時刻 now(刻み)の絵の状態 */
  frame(now: number): HeartFrame {
    const fronts: FrontFrame[] = []
    for (const front of this._fronts) {
      if (now < front.start) continue
      const elapsed = now - front.start
      const progress = _clamp01(elapsed / front.duration)
      const ring = progress < 1 ? 1 : _clamp01(1 - (elapsed - front.duration) / _FRONT_FADE_MS)
      const fill =
        now < front.refractoryUntil
          ? 1
          : _clamp01(1 - (now - front.refractoryUntil) / _REFRACTORY_FADE_MS)
      if (ring <= 0 && fill <= 0) continue
      fronts.push({
        region: front.region,
        cx: front.origin.x,
        cy: front.origin.y,
        r: progress * _RADIUS[front.region],
        ring,
        fill
      })
    }

    const paths = Object.fromEntries(
      PATH_IDS.map(id => [id, { progress: 0, opacity: 0, reverse: false }])
    ) as Record<PathId, PathFrame>
    for (const segment of this._segments) {
      if (now < segment.start) continue
      const stop = segment.cut ?? segment.end
      const reached = Math.min(now, stop)
      const progress = _clamp01((reached - segment.start) / (segment.end - segment.start))
      const opacity = now <= stop ? 1 : _clamp01(1 - (now - stop) / _PATH_FADE_MS)
      const current = paths[segment.path]
      if (opacity > current.opacity || (opacity === current.opacity && progress > current.progress))
        paths[segment.path] = { progress, opacity, reverse: segment.reverse }
    }

    const nodes = { sa: 0, avn: 0 }
    for (const glow of this._glows) {
      if (now < glow.start) continue
      const value = now <= glow.end ? 1 : _clamp01(1 - (now - glow.end) / _PATH_FADE_MS)
      nodes[glow.node] = Math.max(nodes[glow.node], value)
    }

    const marks = this._marks.flatMap(mark => {
      const age = (now - mark.start) / _MARK_LIFE[mark.kind]
      return age >= 0 && age < 1 ? [{ kind: mark.kind, at: mark.at, age }] : []
    })

    const wavelets = this._wavelets.flatMap(wavelet => {
      const progress = (now - wavelet.start) / _WAVELET_MS
      if (progress < 0 || progress >= 1) return []
      return [
        {
          cx: wavelet.point.x,
          cy: wavelet.point.y,
          r: 6 + progress * 26,
          opacity: 1 - progress
        }
      ]
    })

    return { fronts, paths, nodes, marks, wavelets }
  }
}
