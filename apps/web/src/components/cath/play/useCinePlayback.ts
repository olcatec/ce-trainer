import { onScopeDispose, ref, watch, type Ref } from 'vue'

export const CINE_FPS = 15

/** 透視の再生。停止中は角度などが変わったときだけ同じコマを描き直す。 */
export function useCinePlayback(active: Ref<boolean>, draw: (frame: number, now: number) => void) {
  const paused = ref(false)
  let _frame = 0
  let _lastAt = -Infinity
  let _raf: number | null = null
  let _dirty = false

  function _queue(): void {
    if (_raf === null && active.value) _raf = requestAnimationFrame(_tick)
  }

  function _tick(now: number): void {
    _raf = null
    if (!active.value || (paused.value && !_dirty)) return
    if (now - _lastAt < 1000 / CINE_FPS - 1) {
      _queue()
      return
    }
    _lastAt = now
    _dirty = false
    if (!paused.value || _frame === 0) _frame++
    draw(_frame, now)
    if (!paused.value) _queue()
  }

  function invalidate(): void {
    _dirty = true
    _queue()
  }

  /** カテーテルを替えたとき、再生中だけ造影を初めに戻す。 */
  function restartInjection(): void {
    if (!paused.value) _frame = 0
    invalidate()
  }

  watch(paused, stopped => {
    if (!stopped) _queue()
  })
  watch(
    active,
    visible => {
      if (visible) invalidate()
    },
    { immediate: true }
  )
  onScopeDispose(() => {
    if (_raf !== null) cancelAnimationFrame(_raf)
  })

  return { paused, invalidate, restartInjection }
}
