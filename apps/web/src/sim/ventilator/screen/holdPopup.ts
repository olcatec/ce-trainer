/**
 * ホールドの結果の窓を出すか(PixiJS に依らない)。2026-12-14 オーナー指示: いつもは出さず、
 * 測っている間と、測った値が変わった直後(シミュレーションの時計で 20 秒)だけ出す。閉じるボタンで閉じ、
 * 「ホールドの結果」のボタンでいつでも開ける(開いてから 20 秒で閉じる)。時計はシミュレーションの時計(一時停止で止まる)
 */
import type { View } from '../types'

/** 出しておく時間(ms) */
export const HOLD_SHOW_MS = 20_000

const _MANEUVERS = new Set(['insp_hold', 'exp_hold', 'p01'])

/** 測った値を持つ view(`measured` は型の外の項目) */
type _Measured = { measured?: unknown }

function _key(view: _Measured): string {
  return JSON.stringify(view.measured ?? null)
}

/** 測った値が 1 つでもあるか */
export function hasHoldValues(measured: unknown): boolean {
  if (typeof measured !== 'object' || measured === null) return false
  return Object.entries(measured).some(
    ([field, value]) => typeof value === 'number' && !field.startsWith('swing')
  )
}

export class HoldPopupState {
  open = false
  private _key: string | null = null
  private _until = 0

  /** フレームごとに呼ぶ。開け閉めが変わったら true */
  update(view: _Measured & Pick<View, 'maneuver' | 'tick'>): boolean {
    const before = this.open
    const key = _key(view)
    if (this._key !== null && key !== this._key) this._show(view.tick)
    this._key = key
    if (view.maneuver !== null && _MANEUVERS.has(view.maneuver)) this._show(view.tick)
    else if (this.open && view.tick > this._until) this.open = false
    return before !== this.open
  }

  /** ボタンで開け閉めする */
  toggle(tick: number): void {
    if (this.open) this.open = false
    else this._show(tick)
  }

  private _show(tick: number): void {
    this.open = true
    this._until = tick + HOLD_SHOW_MS
  }
}
