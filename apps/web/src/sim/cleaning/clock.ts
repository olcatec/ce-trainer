import type { Ref } from 'vue'
import type { useRush } from '@/sim/cleaning/rush'
import type { Board } from '@/sim/cleaning/board'

/** ラッシュでは非表示中の経過分も、復帰時に入力より先に精算する。 */
export function workClock(
  time: Ref<number>,
  live: () => boolean,
  rush: ReturnType<typeof useRush>,
  onTimeout: (board: Board) => void
) {
  let last = Math.floor(performance.now())
  // 交代中でもタブを隠した時間は引かない。表示中の交代区間だけ基準時刻を進める。
  let exchanging: number | undefined
  let swapping = false
  function exchange(active: boolean) {
    swapping = active
    const now = Math.floor(performance.now())
    if (exchanging !== undefined && rush.running.value) last += now - exchanging
    exchanging = active && rush.running.value && !document.hidden ? now : undefined
  }
  function tick(board?: Board) {
    const now = Math.floor(performance.now())
    if (!live() || !board) {
      if (!rush.running.value) last = now
      return false
    }
    const delta = Math.max(0, now - last)
    last = now
    const left = rush.remainingMs()
    if (rush.tick(delta, board.started)) {
      board.advance(left)
      onTimeout(board)
      return true
    }
    if (board.started) {
      board.advance(delta)
      const elapsed = board.elapsedMs
      if (Math.floor(time.value / 100) !== Math.floor(elapsed / 100)) time.value = elapsed
    }
    return false
  }
  let frame = 0
  let release: (() => void) | undefined
  function visibility() {
    exchange(swapping)
    release?.()
  }
  function start(render: () => void, current: () => Board | undefined, clear: () => void) {
    release = clear
    document.addEventListener('visibilitychange', visibility)
    function loop() {
      tick(current())
      render()
      frame = requestAnimationFrame(loop)
    }
    loop()
  }
  return {
    start,
    exchange,
    stop: () => {
      document.removeEventListener('visibilitychange', visibility)
      cancelAnimationFrame(frame)
    },
    tick,
    reset: () => {
      if (!rush.running.value) last = Math.floor(performance.now())
    }
  }
}
