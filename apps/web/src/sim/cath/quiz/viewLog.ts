/**
 * どの冠動脈を、いくつの方向で見たか(採点の「左右の造影」「2 方向以上」に使う)。
 * 角度を止めて DWELL_MS 以上見た方向を数える(造影した冠動脈も、DWELL_MS 以上見たものだけ)。前に数えた方向から、どちらかの軸で MIN_APART_DEG 以上離れていれば別の方向
 */
import type { VesselName } from '../aortaCore'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

export const DWELL_MS = 1500
export const MIN_APART_DEG = 20

export interface ViewSummary {
  /** 造影した冠動脈 */
  vessels: VesselName[]
  /** 冠動脈ごとに、見た方向 */
  views: Record<VesselName, CarmAngles[]>
}

export class ViewLog {
  private _vessels = new Set<VesselName>()
  private _views: Record<VesselName, CarmAngles[]> = { lca: [], rca: [] }
  private _current: { vessel: VesselName; view: CarmAngles; since: number } | null = null

  /** 描くたびに、いまの冠動脈と角度と時刻(ms)を渡す */
  record(vessel: VesselName, view: CarmAngles, nowMs: number): void {
    const current = this._current
    const same =
      current !== null &&
      current.vessel === vessel &&
      current.view.lao === view.lao &&
      current.view.cranial === view.cranial
    if (!same) {
      this._current = { vessel, view: { ...view }, since: nowMs }
      return
    }
    if (nowMs - current.since < DWELL_MS) return
    this._vessels.add(vessel)
    const seen = this._views[vessel]
    const apart = (other: CarmAngles) =>
      Math.abs(other.lao - view.lao) >= MIN_APART_DEG ||
      Math.abs(other.cranial - view.cranial) >= MIN_APART_DEG
    if (seen.every(apart)) seen.push({ ...view })
  }

  summary(): ViewSummary {
    return {
      vessels: [...this._vessels],
      views: { lca: [...this._views.lca], rca: [...this._views.rca] }
    }
  }
}

/** 2 つの画面の見た記録を合わせる(心カテクイック判定。離れていない方向は 1 つに数える) */
export function mergeViewSummaries(a: ViewSummary, b: ViewSummary): ViewSummary {
  const merge = (left: CarmAngles[], right: CarmAngles[]) => {
    const out = left.map(view => ({ ...view }))
    for (const view of right) {
      const apart = (other: CarmAngles) =>
        Math.abs(other.lao - view.lao) >= MIN_APART_DEG ||
        Math.abs(other.cranial - view.cranial) >= MIN_APART_DEG
      if (out.every(apart)) out.push({ ...view })
    }
    return out
  }
  return {
    vessels: [...new Set([...a.vessels, ...b.vessels])],
    views: { lca: merge(a.views.lca, b.views.lca), rca: merge(a.views.rca, b.views.rca) }
  }
}
