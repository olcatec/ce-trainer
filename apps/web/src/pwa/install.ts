/** ホーム冒頭の吹き出しと、シミュレータ一覧の下にある追加ボタンを同期する。 */
const _dismissedKey = 'cet:install-tip-dismissed'

function _dismissed(): boolean {
  try {
    return localStorage.getItem(_dismissedKey) === '1'
  } catch {
    return false
  }
}

export function setupInstall(panel: HTMLElement): void {
  const install = panel.querySelector<HTMLElement>('[data-install]')!
  const button = install.querySelector<HTMLButtonElement>('[data-install-prompt]')!
  const hint = install.querySelector('details')!
  const tip = document.querySelector<HTMLElement>('[data-install-tip]')!
  const steps = tip.querySelector<HTMLElement>('[data-install-steps]')!
  const action = tip.querySelector<HTMLButtonElement>('[data-install-action]')!
  const standalone = matchMedia('(display-mode: standalone)')
  const mobile = matchMedia('(pointer: coarse), (max-width: 767px)')
  // iPad がデスクトップの Safari と同じ UA を送る場合も共有メニューを案内する。
  const apple =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
  tip.querySelector<HTMLElement>('[data-install-share]')!.hidden = !apple
  tip.querySelector<HTMLElement>('[data-install-menu]')!.hidden = apple

  let dismissed = _dismissed()
  let installed = 'standalone' in navigator && navigator.standalone === true
  let atIntro = false
  let prompt: (() => Promise<unknown>) | undefined

  const render = () => {
    install.hidden = installed || standalone.matches
    button.hidden = action.hidden = !prompt
    hint.hidden = steps.hidden = !!prompt
    tip.hidden = install.hidden || dismissed || !atIntro || !(mobile.matches || apple || prompt)
  }
  const dismiss = () => {
    dismissed = true
    render()
    try {
      localStorage.setItem(_dismissedKey, '1')
    } catch {
      // 端末に保存できない場合も、この画面では閉じたままにする。
    }
  }
  const add = () => {
    const showPrompt = prompt
    if (!showPrompt) return
    // ブラウザが発行するイベントは一度だけ、利用者の操作中に使える。
    prompt = undefined
    dismiss()
    void showPrompt().catch(() => {})
  }

  button.addEventListener('click', add)
  action.addEventListener('click', add)
  tip.querySelector('[data-install-dismiss]')!.addEventListener('click', dismiss)
  // メニューが Esc で閉じて吹き出しが再表示される前に、表示中かを判定する。
  document.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape' && tip.getClientRects().length) dismiss()
    },
    { capture: true }
  )
  standalone.addEventListener('change', render)
  mobile.addEventListener('change', render)
  window.addEventListener('appinstalled', () => {
    installed = true
    dismiss()
  })
  window.addEventListener('beforeinstallprompt', event => {
    if (!('prompt' in event) || typeof event.prompt !== 'function') return
    event.preventDefault()
    prompt = (event.prompt as () => Promise<unknown>).bind(event)
    render()
  })
  const observer = new IntersectionObserver(
    ([entry]) => {
      atIntro = !!entry?.isIntersecting
      render()
    },
    { rootMargin: '-56px 0px 0px' }
  )
  observer.observe(document.querySelector('[data-install-intro]')!)
  render()
}
