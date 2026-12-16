/**
 * C アームの角度の操作(PC: マウスのドラッグ・矢印キー / スマホ: ジョイパッド)。
 * プレイの画面と、結果の画面の見直し(造影と 3D)で使う。指で触ったときはページのスクロールに残す(スマホはジョイパッド)
 */
import { onBeforeUnmount } from 'vue'
import { dragAngles, joypadAngles, keyAngles } from '@/sim/cath/quiz/angleControl'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

export function useAngleInput(angles: CarmAngles, active: () => boolean) {
  let _drag: { id: number; x: number; y: number; start: CarmAngles } | null = null
  /** ジョイパッドの倒し方(−1〜1) */
  const _pad = { x: 0, y: 0 }
  let _raf = 0
  let _lastAt = 0

  function dragStart(event: PointerEvent): void {
    if (event.pointerType === 'touch' || !active()) return
    _drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: { ...angles } }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  function dragMove(event: PointerEvent): void {
    if (!_drag || event.pointerId !== _drag.id) return
    Object.assign(angles, dragAngles(_drag.start, event.clientX - _drag.x, event.clientY - _drag.y))
  }
  function dragEnd(event: PointerEvent): void {
    if (_drag?.id === event.pointerId) _drag = null
  }

  /** 矢印キー(Shift で 5° ずつ)。入力欄の中では使わない */
  function onKey(event: KeyboardEvent): void {
    if (!active() || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const next = keyAngles(angles, event.key, event.shiftKey)
    if (!next) return
    event.preventDefault()
    Object.assign(angles, next)
  }

  function _tick(now: number): void {
    const dt = Math.min(0.25, (now - _lastAt) / 1000)
    _lastAt = now
    if (_pad.x === 0 && _pad.y === 0) {
      _raf = 0
      return
    }
    if (active()) Object.assign(angles, joypadAngles(angles, _pad.x, _pad.y, dt))
    _raf = requestAnimationFrame(_tick)
  }

  /** ジョイパッドを倒した量(x: 右・y: 上が正)。倒している間だけ動かし続ける */
  function padMove(x: number, y: number): void {
    Object.assign(_pad, { x, y })
    if (_raf || (x === 0 && y === 0)) return
    _lastAt = performance.now()
    _raf = requestAnimationFrame(_tick)
  }

  onBeforeUnmount(() => cancelAnimationFrame(_raf))

  return { dragStart, dragMove, dragEnd, onKey, padMove }
}
