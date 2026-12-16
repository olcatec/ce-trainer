/**
 * 呼吸器のループ(P-V・F-V)のための点(純粋な部分。描くのは loopView.ts。2026-12-15 オーナー決定:
 * 「波形 / ループ」で P-V と F-V を 2 つ並べる。PC はいつも出す)。
 * コアの take_samples のチャンネル 0(気道内圧)・1(流量)・2(換気量。吸気の始まりからの正味の量)を、
 * 呼吸の始まり(コアの出来事 breath_start)で区切ってためる。今の呼吸と、直前の呼吸(薄く残して比べる)を持つ
 */

export interface LoopPoint {
  /** 気道内圧(cmH2O) */
  p: number
  /** 流量(L/min。患者へ向かう向きが正) */
  f: number
  /** 換気量(mL) */
  v: number
}

/** ループの目盛り(軸の範囲) */
export interface LoopScale {
  pMax: number
  vMin: number
  vMax: number
  fMax: number
}

export class LoopTrace {
  current: LoopPoint[] = []
  previous: LoopPoint[] = []
  /** 直前の呼吸が替わった回数(目盛りを選び直す合図) */
  breaths = 0

  /** max: 1 呼吸にためる点の上限(無呼吸などで長いとき。10 ms ごとで 30 秒) */
  constructor(private readonly _max = 3000) {}

  /** 1 点を足す。start なら、その点から新しい呼吸 */
  push(point: LoopPoint, start: boolean): void {
    if (start && this.current.length > 5) {
      this.previous = this.current
      this.current = []
      this.breaths++
    }
    if (this.current.length < this._max) this.current.push(point)
  }
}

function _ceilTo(value: number, step: number): number {
  return Math.ceil(value / step) * step
}

/** 今の呼吸と直前の呼吸が収まる、切りのよい目盛り(最小の幅は持たせる) */
export function loopScale(points: readonly LoopPoint[]): LoopScale {
  let pMax = 0
  let vMin = 0
  let vMax = 0
  let fMax = 0
  for (const pt of points) {
    pMax = Math.max(pMax, pt.p)
    vMin = Math.min(vMin, pt.v)
    vMax = Math.max(vMax, pt.v)
    fMax = Math.max(fMax, Math.abs(pt.f))
  }
  return {
    pMax: Math.max(20, _ceilTo(pMax + 2, 10)),
    vMin: vMin < -20 ? -_ceilTo(-vMin, 100) : 0,
    vMax: Math.max(300, _ceilTo(vMax + 20, 100)),
    fMax: Math.max(40, _ceilTo(fMax + 2, 20))
  }
}
