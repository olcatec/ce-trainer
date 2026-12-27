import { askWorker, tryUpdate } from '@/pwa/workerMessage'
import { listenForActivation, safeToUpdate } from '@/pwa/updateSafety'

const _deferredKey = 'cet:deferred-update'

function _deferred(): string | null {
  try {
    return localStorage.getItem(_deferredKey)
  } catch {
    return null
  }
}

export function setupUpdates() {
  const notice = document.querySelector<HTMLElement>('[data-update-notice]')!
  const apply = notice.querySelector<HTMLButtonElement>('[data-update-apply]')!
  const versions = notice.querySelector<HTMLElement>('[data-versions]')!
  let waiting: ServiceWorker | null = null
  let releaseId = ''
  let applying = false
  let manual = false
  let fallback = false
  let ready = false
  let retry: number | undefined

  const show = () => {
    const home = location.pathname === '/'
    const result = document.querySelector('[data-sim-phase="result"]')
    notice.hidden = !fallback || !releaseId || (!home && !result) || !safeToUpdate()
  }
  const requestUpdate = async (fromButton = false) => {
    if (!waiting || !releaseId || applying || !safeToUpdate(!fromButton)) return
    const worker = waiting
    manual = fromButton
    applying = true
    fallback = false
    show()
    const result = await tryUpdate(
      worker,
      () => waiting === worker && !!releaseId && safeToUpdate(!fromButton)
    )
    if (waiting !== worker || result === 'updating') return
    applying = manual = false
    fallback = result === 'retry'
    show()
  }
  const check = () => {
    const previous = ready
    ready = safeToUpdate(true)
    if (!previous && ready) void requestUpdate()
    show()
  }
  const observer = new MutationObserver(check)
  const hide = () => {
    releaseId = ''
    clearInterval(retry)
    fallback = ready = false
    observer.disconnect()
    notice.hidden = true
  }
  const defer = () => {
    if (!releaseId) return
    try {
      localStorage.setItem(_deferredKey, releaseId)
    } catch {
      // 保存できない環境でもこの画面では再表示しない。
    }
    hide()
  }
  window.addEventListener('storage', event => {
    if (event.key === _deferredKey && event.newValue === releaseId) hide()
  })
  window.addEventListener('pageshow', () => {
    if (releaseId && _deferred() === releaseId) hide()
  })

  const watch = async (worker: ServiceWorker) => {
    if (worker === waiting) return
    hide()
    applying = manual = false
    waiting = worker
    const current = navigator.serviceWorker.controller
    const [now, next] = await Promise.all([
      current && askWorker(current, 'ce:version'),
      askWorker(worker, 'ce:release')
    ])
    if (
      waiting !== worker ||
      worker.state !== 'installed' ||
      !next ||
      typeof next !== 'object' ||
      !('id' in next) ||
      typeof next.id !== 'string' ||
      !('version' in next) ||
      typeof next.version !== 'string' ||
      next.id === _deferred()
    )
      return
    releaseId = next.id
    versions.hidden = true
    if (typeof now === 'string' && now !== next.version) {
      notice.querySelector<HTMLElement>('[data-current-version]')!.textContent = now
      notice.querySelector<HTMLElement>('[data-next-version]')!.textContent = next.version
      versions.hidden = false
    }
    observer.observe(document.querySelector('main')!, {
      subtree: true,
      childList: true,
      attributeFilter: ['data-sim-phase', 'aria-busy']
    })
    // 別タブの終了や、長時間操作されていない回答も検出する。
    retry = window.setInterval(() => void requestUpdate(), 30000)
    check()
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void requestUpdate()
  })
  window.addEventListener('online', () => void requestUpdate())
  listenForActivation(() => {
    waiting = null
    hide()
    return manual
  })

  notice.querySelector('[data-update-later]')!.addEventListener('click', defer)
  apply.addEventListener('click', () => void requestUpdate(true))
  return watch
}
