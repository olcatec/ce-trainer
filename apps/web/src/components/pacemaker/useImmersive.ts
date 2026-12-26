/**
 * 機器の画面を画面いっぱいに出す(全画面)。
 * - 画面の上に重ねた層(fixed)で広げる。ブラウザの全画面が使えれば、それも使う(アドレスバーなどを隠す)
 *   ブラウザの全画面が使えない端末(iPhone の Safari など)でも、重ねた層でページいっぱいに広げる
 * - タッチの縦長の画面では横向きに固定を試み、できなければ(iPhone など)CSS で 90 度回す(rotated)
 * - スマホなど小さいタッチの画面(縦長・横に持ったスマホ)では、始めるときに自動で入る(shouldAutoEnter)
 * - 入っている間は、後ろのページ(ヘッダー・フッター)を inert にしてキーボードで行けないようにする
 * - landscape: false なら向きを変えない(固定も CSS の回転もしない。人工呼吸器マスターは縦のまま)
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { SCREEN } from '@/sim/pacemaker/screen/theme'

/** これより幅の狭い縦長の画面は、自動で横向きの全画面にする */
const _AUTO_MAX_WIDTH = 1024
/** 横向きでも、これより低いタッチの画面(横に持ったスマホ)は自動で全画面にする */
const _AUTO_MAX_HEIGHT = 600
/** 全画面で、キャンバスの上に空ける「全画面を終える」の分(px) */
const _EXIT_BAR = 28
/** 全画面の間は操作させない、後ろのページの部分 */
const _BEHIND = 'body > header, body > footer'

type LockableOrientation = ScreenOrientation & { lock?: (orientation: string) => Promise<void> }

function _touch(): boolean {
  return matchMedia('(pointer: coarse)').matches
}

function _setBehindInert(inert: boolean): void {
  for (const element of document.querySelectorAll<HTMLElement>(_BEHIND)) element.inert = inert
}

/** ブラウザの全画面と向きの固定をやめる(どちらもしていなければ何もしない) */
async function _leaveNative(): Promise<void> {
  try {
    screen.orientation.unlock()
  } catch {
    // 固定していなければ何もしない
  }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
}

export function useImmersive(onChange: () => void, options: { landscape?: boolean } = {}) {
  const landscape = options.landscape ?? true
  const active = ref(false)
  const viewport = ref({ width: 0, height: 0 })
  /** ブラウザの全画面に入ったか(Esc・戻るで抜けたときに合わせて閉じるため) */
  let _native = false
  let _touchScreen = false

  // 回すのはタッチの端末だけ(縦長の窓のパソコンで、マウスの画面を回さない)
  const rotated = computed(
    () => landscape && active.value && _touchScreen && viewport.value.height > viewport.value.width
  )

  /** 全画面のときのキャンバスの大きさ。回しているときは、縦横を入れ替えた枠に収める */
  const canvasStyle = computed(() => {
    if (!active.value) return undefined
    const { width, height } = viewport.value
    const [boxWidth, boxHeight] = rotated.value ? [height, width] : [width, height]
    const cssWidth = Math.floor(
      Math.min(boxWidth, ((boxHeight - _EXIT_BAR) * SCREEN.width) / SCREEN.height)
    )
    return {
      width: `${cssWidth}px`,
      height: `${Math.floor((cssWidth * SCREEN.height) / SCREEN.width)}px`
    }
  })

  function _measure(): void {
    viewport.value = { width: innerWidth, height: innerHeight }
    onChange()
  }

  function shouldAutoEnter(): boolean {
    if (!_touch()) return false
    return innerHeight > innerWidth ? innerWidth < _AUTO_MAX_WIDTH : innerHeight < _AUTO_MAX_HEIGHT
  }

  /** ページ表示時など、利用者の操作なしで表示領域いっぱいに広げる。 */
  function expand(): void {
    if (active.value) return
    active.value = true
    document.documentElement.classList.add('overflow-hidden')
    _setBehindInert(true)
    _measure()
  }

  /** クリックなどの操作の中から呼ぶ(ブラウザの全画面は操作の中でしか入れない) */
  async function enter(): Promise<void> {
    if (active.value) return
    expand()
    try {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
        _native = true
      }
      // 待っている間に終えていたら(終了・失敗・すぐに押した「全画面を終える」)、入った全画面を戻す
      if (!active.value) throw new Error('exited')
      if (landscape) await (screen.orientation as LockableOrientation).lock?.('landscape')
      if (!active.value) throw new Error('exited')
    } catch {
      // 全画面・向きの固定ができない端末では、重ねた層(と CSS の回転)だけで出す
      if (!active.value) {
        await _leaveNative()
        _native = false
      }
    }
    _measure()
  }

  async function exit(): Promise<void> {
    if (!active.value) return
    active.value = false
    document.documentElement.classList.remove('overflow-hidden')
    _setBehindInert(false)
    await _leaveNative()
    _native = false
    _measure()
  }

  function _onFullscreenChange(): void {
    if (_native && !document.fullscreenElement) void exit()
  }

  onMounted(() => {
    _touchScreen = _touch()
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

  return { active, rotated, viewport, canvasStyle, shouldAutoEnter, expand, enter, exit }
}
