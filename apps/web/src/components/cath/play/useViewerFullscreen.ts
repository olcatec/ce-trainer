/**
 * 結果の画面の見直し(3D と透視)を、画面いっぱいに出す。
 * ペースメーカーの全画面(useImmersive)と同じ作り: ページの上に重ねた層(fixed)で広げ、ブラウザの全画面が使えればそれも使う
 * (iPhone の Safari など使えない端末でも層で広げる)。向きは固定しない(縦でも横でも、そのまま描き直す)。
 * 入っている間は、後ろのページ(ヘッダー・フッター)を inert にする
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'

const _BEHIND = 'body > header, body > footer'

function _setBehindInert(inert: boolean): void {
  for (const element of document.querySelectorAll<HTMLElement>(_BEHIND)) element.inert = inert
}

export function useViewerFullscreen() {
  const active = ref(false)
  /** ブラウザの全画面に入ったか(Esc・戻るで抜けたときに合わせて閉じるため) */
  let _native = false

  /** クリックなどの操作の中から呼ぶ(ブラウザの全画面は操作の中でしか入れない) */
  async function enter(): Promise<void> {
    if (active.value) return
    active.value = true
    document.documentElement.classList.add('overflow-hidden')
    _setBehindInert(true)
    try {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
        _native = true
      }
      // 待っている間に終えていたら、入った全画面を戻す
      if (!active.value) {
        _native = false
        if (document.fullscreenElement) await document.exitFullscreen()
      }
    } catch {
      // 全画面にできない端末では、重ねた層だけで出す
    }
  }

  async function exit(): Promise<void> {
    if (!active.value) return
    active.value = false
    document.documentElement.classList.remove('overflow-hidden')
    _setBehindInert(false)
    if (_native && document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    _native = false
  }

  function toggle(): void {
    void (active.value ? exit() : enter())
  }

  function _onFullscreenChange(): void {
    if (_native && !document.fullscreenElement) void exit()
  }

  /** 重ねた層だけの全画面(iPhone など)でも、どこにフォーカスがあっても Esc で戻る */
  function _onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !active.value) return
    event.preventDefault()
    void exit()
  }

  onMounted(() => {
    document.addEventListener('fullscreenchange', _onFullscreenChange)
    document.addEventListener('keydown', _onKey)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', _onFullscreenChange)
    document.removeEventListener('keydown', _onKey)
    void exit()
  })

  return { active, enter, exit, toggle }
}
