import { askWorker } from '@/pwa/workerMessage'

const _idleMs = 30 * 60 * 1000
let _lastInput = Date.now()

export function canUpdate(phase?: string, saving = false, idleMs = 0): boolean {
  return !saving && (idleMs >= _idleMs || (phase !== 'playing' && phase !== 'findings'))
}

export function safeToUpdate(allowIdle = false): boolean {
  return canUpdate(
    document.querySelector<HTMLElement>('[data-sim-phase]')?.dataset.simPhase,
    !!document.querySelector('[aria-busy="true"]'),
    allowIdle ? Date.now() - _lastInput : 0
  )
}

export function listenForActivation(reset: () => boolean): void {
  let controlled = !!navigator.serviceWorker.controller
  let timer: number | undefined
  const unlock = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    document.body.inert = false
  }
  for (const type of ['pointerdown', 'keydown', 'input', 'wheel']) {
    document.addEventListener(
      type,
      () => {
        _lastInput = Date.now()
      },
      { capture: true, passive: true }
    )
  }
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.data === 'ce:cancel-update') unlock()
    if (event.data === 'ce:probe') event.ports[0]?.postMessage(safeToUpdate(true))
    if (event.data !== 'ce:prepare-update') return
    const ready = safeToUpdate(true) && !document.body.inert
    if (ready) {
      document.body.inert = true
      timer = window.setTimeout(unlock, 8000)
    }
    event.ports[0]?.postMessage(ready)
  })
  const activated = async () => {
    unlock()
    const manual = reset()
    const worker = navigator.serviceWorker.controller
    const first = !controlled
    controlled = !!worker
    if (first || !worker || !safeToUpdate()) return
    if (manual) return location.replace('/')
    // 放置された回答、結果、3D の操作状態、書きかけのリクエストを残す。初回登録や本当の 404 でも再読込しない。
    if (['/cath/explore/', '/cleaning/', '/request/'].includes(location.pathname)) return
    if ((await askWorker(worker, 'ce:has-page')) !== true) return
    if (safeToUpdate() && !document.querySelector('[data-sim-phase="result"]')) location.reload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => void activated())
}
