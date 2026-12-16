import { computed } from 'vue'
import { useImmersive } from '@/components/pacemaker/useImmersive'

/** 向きは固定せず、ネイティブ全画面が使えない端末でも画面内の空き領域を使う。 */
export function useVentFullscreen(onChange: () => void) {
  const immersive = useImmersive(onChange, { landscape: false })
  let _restore = false
  const playClass = computed(() =>
    immersive.active.value
      ? 'fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-ink-950 pt-[max(4px,env(safe-area-inset-top))] pr-[max(4px,env(safe-area-inset-right))] pb-[max(4px,env(safe-area-inset-bottom))] pl-[max(4px,env(safe-area-inset-left))] [&>*]:shrink-0 lg:overflow-hidden lg:p-0'
      : 'px-1 lg:relative lg:isolate lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:overflow-hidden lg:bg-ink-950 lg:px-0'
  )

  /** ポインター判定だけではマウスをつないだスマホを取りこぼす。開始の操作中に要求する。 */
  function start(): void {
    if (innerWidth >= 1024) return
    if (
      innerWidth < 640 ||
      immersive.shouldAutoEnter() ||
      (navigator.maxTouchPoints > 0 && innerHeight < 640)
    ) {
      void immersive.enter()
    }
  }

  function leavePlay(): void {
    _restore = immersive.active.value
    void immersive.exit()
  }

  function resume(): void {
    if (_restore) void immersive.enter()
  }

  return {
    active: immersive.active,
    enter: immersive.enter,
    exit: immersive.exit,
    playClass,
    start,
    leavePlay,
    resume
  }
}
