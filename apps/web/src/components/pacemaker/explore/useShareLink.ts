/**
 * いまのページのリンク(状態を載せた URL)を共有する(2026-12-20 オーナー決定)。
 * スマホ(指で操作する端末)は端末の共有のメニューを開き、PC はリンクをコピーして知らせる。
 * 共有のメニューを開けない・閉じられなかったときも、コピーに回す(閉じただけのときは何もしない)
 */
import { ref } from 'vue'
import { track } from '@/scripts/analytics'

export function useShareLink(title: () => string, sim: string) {
  const status = ref<'idle' | 'copied' | 'failed'>('idle')
  let timer = 0

  function _show(next: 'copied' | 'failed'): void {
    status.value = next
    clearTimeout(timer)
    timer = window.setTimeout(() => (status.value = 'idle'), 2500)
  }

  async function share(): Promise<void> {
    const url = location.href
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
    if (coarse && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: title(), url })
        track('share', { method: 'native', sim })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      track('share', { method: 'copy', sim })
      _show('copied')
    } catch {
      _show('failed')
    }
  }

  return { status, share }
}
