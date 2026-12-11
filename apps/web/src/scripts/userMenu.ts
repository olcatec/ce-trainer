/**
 * ヘッダーのログイン・記録・ログアウト(Vue を使わない。ページを軽く保つ)。
 * MANAMED のアプリを登録するまで(client_id が空)は何も出さない。
 */
import { loginAvailable } from '@/auth/oidc'
import { maybeSignedIn } from '@/auth/session'

export function startUserMenu(): void {
  const root = document.querySelector<HTMLElement>('[data-user-menu]')
  if (!root || !loginAvailable()) return
  const signedIn = maybeSignedIn()
  for (const element of root.querySelectorAll<HTMLElement>('[data-when]')) {
    element.hidden = element.dataset.when !== (signedIn ? 'in' : 'out')
  }
  root.hidden = false
  const login = root.querySelector<HTMLButtonElement>('[data-login]')
  login?.addEventListener('click', () => {
    // MANAMED へ移るまでの間、押したことが分かるように読み込みの印を出す
    login.disabled = true
    login.querySelector<HTMLElement>('[data-spinner]')?.removeAttribute('hidden')
    const label = login.querySelector<HTMLElement>('[data-label]')
    if (label && login.dataset.loadingText) label.textContent = login.dataset.loadingText
    void import('@/auth/oidc').then(module =>
      module.startLogin(location.pathname + location.search)
    )
  })
  // 戻るボタンでこのページに戻ったとき(bfcache)は、読み込みの印を消すために読み直す
  addEventListener('pageshow', event => {
    if (event.persisted) location.reload()
  })
  root.querySelector('[data-logout]')?.addEventListener('click', () => {
    void import('@/auth/session')
      .then(module => module.signOutUser())
      .then(() => location.assign('/'))
  })
}
