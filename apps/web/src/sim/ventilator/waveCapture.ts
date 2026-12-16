/**
 * 結果の画面の波形の図のために、プレイの波形の直近の数秒を取っておく(気道内圧・流量・換気量)。
 * 始めたとき・終えたとき・基礎の課題の問いに答えたときに、その時点の直近の窓を写しにする。
 * 模範の操作の後の波形(modelWave.ts)も同じ形の写しにする
 */
import type { View, VentMode } from './types'

/** 写しの長さ(ms)。成人の呼吸数なら 2〜5 呼吸が入る */
export const CAPTURE_WINDOW_MS = 10_000
/** これより短い写しは図にしない(1 呼吸も入らない) */
const _MIN_MS = 2_000

/** 1 枚の図の中身(値は小数 1 桁に丸める) */
export interface WaveSnapshot {
  intervalMs: number
  /** 気道内圧(cmH2O) */
  paw: number[]
  /** 流量(L/min。患者へ向かう向きが正) */
  flow: number[]
  /** 換気量(mL) */
  vol: number[]
  /** 写しの最後の時刻(シミュレーションの ms) */
  atMs: number
  /** その時のモードと、直前の 1 呼吸の測定値・呼吸数(図の下に並べる) */
  mode: VentMode | null
  peakCcm: number | null
  peepCcm: number | null
  vteMl: number | null
  rateBpm: number | null
}

const _round = (value: number) => Math.round(value * 10) / 10

/** 写しの下に並べる値を、その時の view から読む */
export function snapshotInfo(
  view: View | null
): Pick<WaveSnapshot, 'atMs' | 'mode' | 'peakCcm' | 'peepCcm' | 'vteMl' | 'rateBpm'> {
  const breath = view?.last_breath ?? null
  return {
    atMs: view?.tick ?? 0,
    mode: view?.settings.mode ?? null,
    peakCcm: breath?.peak_ccm ?? null,
    peepCcm: breath?.peep_ccm ?? null,
    vteMl: breath?.vte_ml ?? null,
    rateBpm: view?.trend?.rate_total_bpm ?? null
  }
}

/** 直近の窓の波形をためる環状の入れ物 */
export class WaveCapture {
  private readonly _capacity: number
  private readonly _lanes: [Float32Array, Float32Array, Float32Array]
  private _next = 0
  private _count = 0

  constructor(
    private readonly _channels: number,
    private readonly _intervalMs: number,
    windowMs = CAPTURE_WINDOW_MS
  ) {
    this._capacity = Math.max(1, Math.round(windowMs / _intervalMs))
    this._lanes = [
      new Float32Array(this._capacity),
      new Float32Array(this._capacity),
      new Float32Array(this._capacity)
    ]
  }

  /** フレームの波形(1 点につき channels 個。0 が気道内圧・1 が流量・2 が換気量) */
  push(samples: Float32Array): void {
    for (let i = 0; i + this._channels <= samples.length; i += this._channels) {
      this._lanes[0][this._next] = samples[i]!
      this._lanes[1][this._next] = samples[i + 1]!
      this._lanes[2][this._next] = samples[i + 2]!
      this._next = (this._next + 1) % this._capacity
      if (this._count < this._capacity) this._count++
    }
  }

  /** ためた長さ(ms) */
  get filledMs(): number {
    return this._count * this._intervalMs
  }

  /** 窓がいっぱいになったか */
  get full(): boolean {
    return this._count === this._capacity
  }

  /** 直近の窓の写し。短すぎれば null */
  snapshot(view: View | null): WaveSnapshot | null {
    if (this.filledMs < _MIN_MS) return null
    const start = (this._next - this._count + this._capacity) % this._capacity
    const read = (lane: Float32Array) => {
      const out = new Array<number>(this._count)
      for (let k = 0; k < this._count; k++) out[k] = _round(lane[(start + k) % this._capacity]!)
      return out
    }
    return {
      intervalMs: this._intervalMs,
      paw: read(this._lanes[0]),
      flow: read(this._lanes[1]),
      vol: read(this._lanes[2]),
      ...snapshotInfo(view)
    }
  }
}

/** 始めたときの写しを撮る合図になる操作(波形を変える操作。答える・点検・検査は変えない) */
export function changesWaveform(type: string): boolean {
  return (
    type === 'set_settings' ||
    type === 'insp_hold' ||
    type === 'exp_hold' ||
    type === 'o2_boost' ||
    type === 'fix'
  )
}
