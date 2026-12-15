/**
 * 設定の絵に重ねる「実際の波形」(2026-12-15 オーナー決定: 設定から描いた模式の波形に、患者の実際の 1 周期を薄く重ねる。
 * 設定と実際の食い違い(呼気が 0 に戻らない・吸気の途中の凹み・戻ってこない量)がそのまま見える)。
 * コアの take_samples のチャンネル 0(気道内圧)と 1(流量)をためておき、直近の 1 周期を切り出す。
 * 1 周期の始まりは、模式の絵と同じ所: 吸気の始まり(SIMV は強制換気の吸気・APRV は低圧への解放)。
 * 切り出すのは、始まりの 0.5 秒前から、次の周期の始まりの 0.35 秒後まで(模式の絵の前後の余白と同じ)
 */
import type { DiagramPoint } from './settingsDiagram'

/** 切り出した 1 周期(t は秒。onset が周期の始まり) */
export interface ActualBreath {
  /** 周期の始まりの、ためた点の通し番号(同じ周期かを見分ける) */
  id: number
  onset: number
  pressure: DiagramPoint[]
  flow: DiagramPoint[]
}

/** 模式の絵の前後の余白と同じ(settingsDiagram.ts の _LEAD・_TAIL) */
const _LEAD_S = 0.5
const _TAIL_S = 0.35
/** 吸気の始まりとみなす流量(L/min)と、その前に静かである長さ(秒) */
const _ONSET_LPM = 3
const _QUIET_S = 0.3
/** 1 周期の長さの上限(秒。無呼吸などで長いときは出さない) */
const _MAX_CYCLE_S = 30
/** 描く点の間引き(10 ms ごとの点を 2 つに 1 つ) */
const _DECIMATE = 2

export interface CycleInput {
  pressure: ArrayLike<number>
  flow: ArrayLike<number>
  /** 点の間隔(秒) */
  dt: number
  /** 確定したモード */
  mode: string
  /** 確定した設定(APRV の高圧・低圧を使う) */
  settings: Record<string, unknown>
  /** 配列の最初の点の通し番号 */
  firstIndex?: number
}

function _setting(settings: Record<string, unknown>, field: string, fallback: number): number {
  const v = settings[field]
  return typeof v === 'number' ? v : fallback
}

/** 吸気の始まり: 流量が閾値を上に越え、その前の _QUIET_S の間は閾値より下だった点 */
function _inspOnsets(flow: ArrayLike<number>, quiet: number): number[] {
  const onsets: number[] = []
  let below = 0
  for (let i = 0; i < flow.length; i++) {
    const v = flow[i]!
    if (v < _ONSET_LPM) {
      below++
      continue
    }
    if (below >= quiet && i > 0) onsets.push(i)
    below = 0
  }
  return onsets
}

/** APRV の解放: 圧が高圧と低圧の真ん中を下に越えた点 */
function _releases(pressure: ArrayLike<number>, mid: number): number[] {
  const onsets: number[] = []
  for (let i = 1; i < pressure.length; i++) {
    if (pressure[i - 1]! >= mid && pressure[i]! < mid) onsets.push(i)
  }
  return onsets
}

/**
 * SIMV: 強制換気の吸気だけを周期の始まりにする。呼吸ごとの最高の圧で分け、高い側(強制換気)を残す。
 * 高さがそろっていれば(自発の呼吸が無い・PS が強制と同じくらい)全部を残す
 */
function _mandatoryOnly(onsets: number[], pressure: ArrayLike<number>): number[] {
  if (onsets.length < 2) return onsets
  const peaks = onsets.map((start, k) => {
    const end = onsets[k + 1] ?? pressure.length
    let peak = -Infinity
    for (let i = start; i < end; i++) peak = Math.max(peak, pressure[i]!)
    return peak
  })
  const max = Math.max(...peaks)
  const min = Math.min(...peaks)
  if (max - min < 2) return onsets
  const threshold = min + (max - min) * 0.6
  return onsets.filter((_, k) => peaks[k]! >= threshold)
}

/** 直近の 1 周期を切り出す(まだ 1 周期分そろっていなければ null) */
export function latestCycle(input: CycleInput): ActualBreath | null {
  const { pressure, flow, dt, mode } = input
  const n = Math.min(pressure.length, flow.length)
  if (n === 0 || dt <= 0) return null
  let starts: number[]
  if (mode === 'APRV') {
    const high = _setting(input.settings, 'aprv_high_ccm', 2500) / 100
    const low = _setting(input.settings, 'aprv_low_ccm', 500) / 100
    starts = _releases(pressure, (high + low) / 2)
  } else {
    starts = _inspOnsets(flow, Math.round(_QUIET_S / dt))
    if (mode === 'SIMV_VC' || mode === 'SIMV_PC') starts = _mandatoryOnly(starts, pressure)
  }
  const lead = Math.round(_LEAD_S / dt)
  const tail = Math.round(_TAIL_S / dt)
  for (let k = starts.length - 2; k >= 0; k--) {
    const start = starts[k]!
    const next = starts[k + 1]!
    if (next + tail >= n || start - lead < 0) continue
    if ((next - start) * dt > _MAX_CYCLE_S) return null
    const from = start - lead
    const to = next + tail
    const p: DiagramPoint[] = []
    const f: DiagramPoint[] = []
    for (let i = from; i <= to; i += _DECIMATE) {
      const t = (i - from) * dt
      p.push({ t, v: pressure[i]! })
      f.push({ t, v: flow[i]! })
    }
    return { id: (input.firstIndex ?? 0) + start, onset: lead * dt, pressure: p, flow: f }
  }
  return null
}

/** 波形をためる(古い方から捨てる)。切り出しは latestCycle */
export class BreathRecorder {
  private readonly _p: Float32Array
  private readonly _f: Float32Array
  private _head = 0
  private _count = 0
  /** これまでにためた点の数(通し番号) */
  private _total = 0

  constructor(
    private readonly _intervalMs = 10,
    seconds = 40
  ) {
    const size = Math.ceil((seconds * 1000) / _intervalMs)
    this._p = new Float32Array(size)
    this._f = new Float32Array(size)
  }

  get total(): number {
    return this._total
  }

  /** フレームの波形(1 点につき channels 個。0 が気道内圧・1 が流量) */
  push(samples: Float32Array, channels: number): void {
    const size = this._p.length
    for (let i = 0; i + channels <= samples.length; i += channels) {
      this._p[this._head] = samples[i]!
      this._f[this._head] = samples[i + 1]!
      this._head = (this._head + 1) % size
      this._count = Math.min(size, this._count + 1)
      this._total++
    }
  }

  clear(): void {
    this._head = 0
    this._count = 0
  }

  /** 直近の 1 周期(確定したモードと設定で切り出す) */
  latest(mode: string, settings: Record<string, unknown>): ActualBreath | null {
    const size = this._p.length
    const n = this._count
    const p = new Float32Array(n)
    const f = new Float32Array(n)
    const begin = (this._head - n + size) % size
    for (let i = 0; i < n; i++) {
      p[i] = this._p[(begin + i) % size]!
      f[i] = this._f[(begin + i) % size]!
    }
    return latestCycle({
      pressure: p,
      flow: f,
      dt: this._intervalMs / 1000,
      mode,
      settings,
      firstIndex: this._total - n
    })
  }
}
