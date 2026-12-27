import { isPhone } from '@/pwa/phone'
import { setupInstall } from '@/pwa/install'
import { setupUpdates } from '@/pwa/update'
import { askWorker } from '@/pwa/workerMessage'

export function startOfflineLearning(): void {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return
  const watch = setupUpdates()
  const panel = document.querySelector<HTMLElement>('[data-offline-learning]')
  const banner = document.querySelector<HTMLElement>('[data-offline-banner]')!
  let registration: ServiceWorkerRegistration | undefined
  const observed = new WeakSet<ServiceWorker>()
  const status = (state: 'ready' | 'preparing' | 'incomplete') => {
    panel?.querySelectorAll<HTMLElement>('[data-cache-state]').forEach(item => {
      item.hidden = item.dataset.cacheState !== state
    })
  }
  const check = async () => {
    const active = registration?.active
    if (!panel || !active) return
    const result = await askWorker(active, 'ce:check', 120000)
    status(result === 'ready' ? 'ready' : 'incomplete')
  }
  const installing = () => {
    const worker = registration?.installing
    if (!worker || observed.has(worker)) return
    observed.add(worker)
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && registration?.waiting) void watch(registration.waiting)
      if (worker.state === 'activated') void check()
      if (worker.state === 'redundant' && !registration?.active) status('incomplete')
    })
  }
  const register = async () => {
    try {
      registration = await navigator.serviceWorker.register(isPhone() ? '/sw.js?phone' : '/sw.js', {
        updateViaCache: 'none'
      })
      registration.addEventListener('updatefound', installing)
      installing()
      if (registration.waiting) void watch(registration.waiting)
      if (registration.active) {
        void check()
        // インストールしたアプリの起動時にも、ブラウザの自動確認を待たず更新を調べる。
        if (panel) refresh()
      }
    } catch {
      status('incomplete')
    }
  }
  const refresh = () => {
    if (!navigator.onLine) return
    if (!registration?.active && !registration?.installing) {
      void register()
    } else if (registration && !registration.installing) {
      void registration.update().catch(() => {})
    }
  }
  if (panel) {
    panel.hidden = false
    setupInstall(panel)
    panel.querySelector('[data-cache-retry]')!.addEventListener('click', () => {
      status('preparing')
      if (registration?.active) void check()
      else void register()
    })
  }
  const showConnection = () => {
    banner.hidden = navigator.onLine
    document.body.toggleAttribute('data-offline', !navigator.onLine)
  }
  showConnection()
  window.addEventListener('offline', showConnection)
  window.addEventListener('online', () => {
    showConnection()
    refresh()
    void check()
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      showConnection()
      refresh()
    }
  })
  window.setInterval(refresh, 60 * 60 * 1000)
  void register()
}
