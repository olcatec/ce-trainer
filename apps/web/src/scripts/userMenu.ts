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
  root.querySelector('[data-login]')?.addEventListener('click', () => {
    void import('@/auth/oidc').then(module =>
      module.startLogin(location.pathname + location.search)
    )
  })
  root.querySelector('[data-logout]')?.addEventListener('click', () => {
    void import('@/auth/session')
      .then(module => module.signOutUser())
      .then(() => location.assign('/'))
  })
}
