/** Astro の画面が出てから Vue が起動するまでの時間も、実習ページでは切り替えない。 */
export function canUpdate(path: string, phase?: string, saving = false): boolean {
  if (saving || path === '/cath/explore/') return false
  if (phase) return phase === 'result' || phase === 'failed'
  return !/^\/(?:cath-quick|(?:cath|pacemaker|ventilator)\/(?:random|(?:ca|pm|vt|vd)-\d+))\/$/.test(
    path
  )
}

function _safe(): boolean {
  return canUpdate(
    location.pathname,
    document.querySelector<HTMLElement>('[data-sim-phase]')?.dataset.simPhase,
    !!document.querySelector('[data-sim-phase] [aria-busy="true"]')
  )
}

export function askWorker(
  worker: ServiceWorker,
  request: string,
  timeout = 5000
): Promise<unknown> {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const finish = (value: unknown) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeout)
    channel.port1.onmessage = (event: MessageEvent<unknown>) => finish(event.data)
    try {
      worker.postMessage(request, [channel.port2])
    } catch {
      finish(null)
    }
  })
}

export function setupUpdates() {
  const notice = document.querySelector<HTMLElement>('[data-update-notice]')!
  const apply = notice.querySelector<HTMLButtonElement>('[data-update-apply]')!
  const busy = notice.querySelector<HTMLElement>('[data-update-busy]')!
  const failed = notice.querySelector<HTMLElement>('[data-update-failed]')!
  let waiting: ServiceWorker | null = null
  let dismissed: ServiceWorker | null = null
  let applying = false
  let locked = false
  let timer: number | undefined

  const show = () => {
    const home = location.pathname === '/'
    const result = document.querySelector('[data-sim-phase="result"]')
    notice.hidden = !waiting || dismissed === waiting || (!home && !result) || !_safe()
  }

  // 結果→再挑戦・結果の保存中など、更新できる時間だけ案内する。
  const observer = new MutationObserver(show)
  const watch = (worker: ServiceWorker) => {
    if (worker === waiting) return
    waiting = worker
    busy.hidden = failed.hidden = true
    const versions = notice.querySelector<HTMLElement>('[data-versions]')!
    versions.hidden = true
    // 版を HTML に書き込むと、版だけを変えた場合にも全ページを再取得してしまう。
    const current = navigator.serviceWorker.controller
    if (current) {
      void Promise.all([askWorker(current, 'ce:version'), askWorker(worker, 'ce:version')]).then(
        ([now, next]) => {
          if (waiting !== worker || typeof now !== 'string' || typeof next !== 'string') return
          notice.querySelector<HTMLElement>('[data-current-version]')!.textContent = now
          notice.querySelector<HTMLElement>('[data-next-version]')!.textContent = next
          versions.hidden = now === next
        }
      )
    }
    observer.observe(document.querySelector('main')!, {
      subtree: true,
      childList: true,
      attributeFilter: ['data-sim-phase', 'aria-busy']
    })
    show()
  }

  const unlock = () => {
    clearTimeout(timer)
    if (locked) document.body.inert = false
    locked = false
  }
  // 全タブの回答を待つ間に別の実習が始まらないよう、一時的に操作を止める。
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.data === 'ce:cancel-update') unlock()
    if (event.data !== 'ce:prepare-update') return
    const ready = _safe() && !document.body.inert
    if (ready) {
      locked = true
      document.body.inert = true
      timer = window.setTimeout(unlock, 8000)
    }
    event.ports[0]?.postMessage(ready)
  })
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    unlock()
    waiting = null
    observer.disconnect()
    notice.hidden = true
    if (applying && _safe()) location.replace('/')
  })

  notice.querySelector('[data-update-later]')!.addEventListener('click', () => {
    dismissed = waiting
    notice.hidden = true
  })
  const requestUpdate = async () => {
    if (!waiting || !_safe() || applying) return
    applying = apply.disabled = true
    busy.hidden = failed.hidden = true
    const result = await askWorker(waiting, 'ce:apply', 7500)
    if (!waiting || result === 'updating') return
    applying = apply.disabled = false
    unlock()
    busy.hidden = result !== 'busy'
    failed.hidden = result === 'busy'
  }
  apply.addEventListener('click', () => void requestUpdate())
  return watch
}
