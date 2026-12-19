import { askWorker, tryUpdate } from '@/pwa/workerMessage'

const _deferredKey = 'cet:deferred-update'

export function canUpdate(phase?: string, saving = false): boolean {
  return !saving && phase !== 'playing' && phase !== 'findings'
}

function _safe(): boolean {
  return canUpdate(
    document.querySelector<HTMLElement>('[data-sim-phase]')?.dataset.simPhase,
    !!document.querySelector('[data-sim-phase] [aria-busy="true"]')
  )
}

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
  let applying: ServiceWorker | null = null
  let timer: number | undefined

  const show = () => {
    const home = location.pathname === '/'
    const result = document.querySelector('[data-sim-phase="result"]')
    notice.hidden = !releaseId || (!home && !result) || !_safe()
  }
  const observer = new MutationObserver(show)
  const hide = () => {
    releaseId = ''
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
    applying = null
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
    show()
  }

  const unlock = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    document.body.inert = false
  }
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.data === 'ce:cancel-update') unlock()
    if (event.data === 'ce:probe') event.ports[0]?.postMessage(_safe())
    if (event.data !== 'ce:prepare-update') return
    const ready = _safe() && !document.body.inert
    if (ready) {
      document.body.inert = true
      timer = window.setTimeout(unlock, 8000)
    }
    event.ports[0]?.postMessage(ready)
  })
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    unlock()
    const requested = applying && applying === waiting
    waiting = applying = null
    hide()
    if (requested && _safe()) location.replace('/')
  })

  notice.querySelector('[data-update-later]')!.addEventListener('click', defer)
  const requestUpdate = async () => {
    if (!waiting || !releaseId || !_safe() || applying) return
    const worker = waiting
    applying = worker
    // 更新を依頼した時点で全タブの通知を閉じる。保留時は通常の自動更新に任せる。
    defer()
    const accepted = await tryUpdate(worker, () => waiting === worker && _safe())
    if (!accepted && applying === worker) applying = null
  }
  apply.addEventListener('click', () => void requestUpdate())
  return watch
}
