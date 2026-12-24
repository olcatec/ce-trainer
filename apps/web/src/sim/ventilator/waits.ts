/**
 * 時間のかかる操作(点検・直す・採血・撮影)の結果が出る刻み。画面はここまで早送りできる
 * (session.ts の fastForward)。コアの view の `bedside.done_tick`・`abg_done_tick`・`xray_done_tick` を読むだけ。
 */
import type { View } from './types'

export type WaitKind = 'bedside' | 'abg' | 'xray'

/** その操作の結果が出る刻み。待っていなければ null */
export function doneTickOf(view: View, kind: WaitKind): number | null {
  switch (kind) {
    case 'bedside':
      return view.bedside?.done_tick ?? null
    case 'abg':
      return view.abg_done_tick
    case 'xray':
      return view.xray_done_tick
  }
}

/** 待っている操作のうち、いちばん早く結果が出る刻み。何も待っていなければ null */
export function nextDoneTick(view: View): number | null {
  const ticks = (['bedside', 'abg', 'xray'] as const)
    .map(kind => doneTickOf(view, kind))
    .filter((tick): tick is number => tick !== null && tick > view.tick)
  return ticks.length > 0 ? Math.min(...ticks) : null
}
