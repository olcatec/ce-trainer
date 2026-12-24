import { onScopeDispose, ref, watch, type Ref } from 'vue'

const _CINE_FPS = 15

/** 1 コマ戻して先頭を越えたときも、ループ内の時刻(秒)に直す。 */
export function cineSeconds(frame: number, loopSeconds: number): number {
  const count = Math.round(loopSeconds * _CINE_FPS)
  return (((frame % count) + count) % count) / _CINE_FPS
}

/** 透視の再生。停止中はコマや角度などが変わったときだけ描き直す。 */
export function useCinePlayback(active: Ref<boolean>, draw: (frame: number, now: number) => void) {
  const paused = ref(false)
  // 0 は造影開始のコマ。まだ描いていない状態とは区別する。
  let _frame: number | null = null
  let _lastAt = -Infinity
  let _raf: number | null = null
  let _dirty = false

  function _queue(): void {
    if (_raf === null && active.value) _raf = requestAnimationFrame(_tick)
  }

  function _tick(now: number): void {
    _raf = null
    if (!active.value || (paused.value && !_dirty)) return
    if (now - _lastAt < 1000 / _CINE_FPS - 1) {
      _queue()
      return
    }
    _lastAt = now
    _dirty = false
    if (_frame === null) _frame = 1
    else if (!paused.value) _frame++
    draw(_frame, now)
    if (!paused.value) _queue()
  }

  function invalidate(): void {
    _dirty = true
    _queue()
  }

  /** 描画待ちの間に連打しても、押した回数だけ移動する。 */
  function stepFrame(direction: -1 | 1): void {
    if (!paused.value || !active.value) return
    _frame = (_frame ?? 1) + direction
    invalidate()
  }

  /** カテーテルを替えたとき、再生中だけ造影を初めに戻す。 */
  function restartInjection(): void {
    if (!paused.value) _frame = null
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

  return { paused, stepFrame, invalidate, restartInjection }
}
