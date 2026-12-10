/**
 * 機器の画面を画面いっぱいに出す(全画面)。
 * - 画面の上に重ねた層(fixed)で広げる。ブラウザの全画面が使えれば、それも使う(アドレスバーなどを隠す)
 * - 縦長の画面では横向きに固定を試み、できなければ(iPhone など)CSS で 90 度回す(rotated)
 * スマホなど小さい画面(縦長・横に持ったスマホ)では、始めるときに自動で入る(shouldAutoEnter)。
 * ブラウザの全画面が使えない端末(iPhone の Safari など)でも、重ねた層でページいっぱいに広げる
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

/** これより幅の狭い縦長の画面は、自動で横向きの全画面にする */
const _AUTO_MAX_WIDTH = 1024
/** 横向きでも、これより低いタッチの画面(横に持ったスマホ)は自動で全画面にする */
const _AUTO_MAX_HEIGHT = 600

type LockableOrientation = ScreenOrientation & { lock?: (orientation: string) => Promise<void> }

export function useImmersive(onChange: () => void) {
  const active = ref(false)
  const viewport = ref({ width: 0, height: 0 })
  /** ブラウザの全画面に入ったか(Esc・戻るで抜けたときに合わせて閉じるため) */
  let _native = false

  const rotated = computed(() => active.value && viewport.value.height > viewport.value.width)

  function _measure(): void {
    viewport.value = { width: innerWidth, height: innerHeight }
    onChange()
  }

  function shouldAutoEnter(): boolean {
    if (innerHeight > innerWidth) return innerWidth < _AUTO_MAX_WIDTH
    return innerHeight < _AUTO_MAX_HEIGHT && matchMedia('(pointer: coarse)').matches
  }

  /** クリックなどの操作の中から呼ぶ(ブラウザの全画面は操作の中でしか入れない) */
  async function enter(): Promise<void> {
    if (active.value) return
    active.value = true
    document.documentElement.classList.add('overflow-hidden')
    _measure()
    try {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
        _native = true
      }
      await (screen.orientation as LockableOrientation).lock?.('landscape')
    } catch {
      // 全画面・向きの固定ができない端末では、重ねた層(と CSS の回転)だけで出す
    }
    _measure()
  }

  async function exit(): Promise<void> {
    if (!active.value) return
    active.value = false
    document.documentElement.classList.remove('overflow-hidden')
    try {
      screen.orientation.unlock()
    } catch {
      // 固定していなければ何もしない
    }
    if (_native && document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    _native = false
    _measure()
  }

  function _onFullscreenChange(): void {
    if (_native && !document.fullscreenElement) void exit()
  }

  onMounted(() => {
    _measure()
    addEventListener('resize', _measure)
    addEventListener('orientationchange', _measure)
    document.addEventListener('fullscreenchange', _onFullscreenChange)
  })
  onBeforeUnmount(() => {
    removeEventListener('resize', _measure)
    removeEventListener('orientationchange', _measure)
    document.removeEventListener('fullscreenchange', _onFullscreenChange)
    void exit()
  })

  return { active, rotated, viewport, shouldAutoEnter, enter, exit }
}
