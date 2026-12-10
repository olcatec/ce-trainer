/**
 * GA4(臨床工学技士.com と同じ測定 ID。サブドメインなので Cookie が共通になり、ce からの流れを追える)。
 * 本番のホストだけで送る。gtag.js は最初の操作か 5 秒の後に読む(表示を遅らせない)。
 * 確かめるとき: localStorage の cet:analytics-debug を 1 にすると、送る内容をコンソールに出す(本番以外でも)。
 */
const MEASUREMENT_ID = 'G-MWNZH033HM'
const PRODUCTION_HOST = 'apps.clinicalengineer.jp'
const _LOAD_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const

type Gtag = (...args: unknown[]) => void
declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: Gtag
  }
}

export type EventParams = Record<string, string | number | boolean>

function _enabled(): boolean {
  return location.hostname === PRODUCTION_HOST
}

function _debug(): boolean {
  try {
    return localStorage.getItem('cet:analytics-debug') === '1'
  } catch {
    return false
  }
}

/** gtag.js を読む前から使える gtag(呼び出しは dataLayer に溜まり、読んだ後に送られる) */
function _gtag(): Gtag {
  const layer = (window.dataLayer ??= [])
  window.gtag ??= function () {
    // gtag.js は arguments オブジェクトそのものを期待する
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments)
  }
  return window.gtag
}

/** イベントを送る。本番のホストでなければ送らない */
export function track(name: string, params: EventParams = {}): void {
  if (_debug()) console.info('[analytics]', name, params)
  if (_enabled()) _gtag()('event', name, params)
}

/** ページごとに 1 回呼ぶ(BaseLayout) */
export function startAnalytics(): void {
  _trackClicks()
  if (!_enabled()) return
  const gtag = _gtag()
  gtag('js', new Date())
  gtag('config', MEASUREMENT_ID)
  let loaded = false
  const load = (): void => {
    if (loaded) return
    loaded = true
    for (const name of _LOAD_EVENTS) removeEventListener(name, load)
    const script = document.createElement('script')
    script.async = true
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`
    document.head.append(script)
  }
  for (const name of _LOAD_EVENTS) addEventListener(name, load, { once: true, passive: true })
  setTimeout(load, 5000)
}

/** data-track="場所" を付けたリンク・ボタンの押下を cta_click で送る */
function _trackClicks(): void {
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return
    const element = event.target.closest<HTMLElement>('[data-track]')
    if (!element?.dataset.track) return
    const params: EventParams = { placement: element.dataset.track }
    if (element instanceof HTMLAnchorElement) params.link_url = element.pathname
    track('cta_click', params)
  })
}
