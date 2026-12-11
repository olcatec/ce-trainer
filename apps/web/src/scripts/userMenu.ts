/**
 * ヘッダーのログイン・記録・ログアウト(Vue を使わない。ページを軽く保つ)。
 * MANAMED のアプリを登録するまで(client_id が空)は何も出さない。
 */
import { loginAvailable } from '@/auth/oidc'
import { maybeSignedIn } from '@/auth/session'
import { readProfileCache } from '@/gamification/cache'
import { testLoginAvailable } from '@/auth/testLogin'

export function startUserMenu(): void {
  const root = document.querySelector<HTMLElement>('[data-user-menu]')
  if (!root || !loginAvailable()) return
  const signedIn = maybeSignedIn()
  for (const element of root.querySelectorAll<HTMLElement>('[data-when]')) {
    element.hidden = element.dataset.when !== (signedIn ? 'in' : 'out')
  }
  const testLogin = root.querySelector<HTMLButtonElement>('[data-test-login]')
  if (testLogin) {
    testLogin.hidden = signedIn || !testLoginAvailable()
    testLogin.addEventListener('click', () => {
      testLogin.disabled = true
      void import('@/auth/session')
        .then(module => module.signInForTesting())
        .then(() => location.reload())
        .catch(() => (testLogin.disabled = false))
    })
  }
  root.hidden = false
  // レベルの札(記録したとき・記録のページを開いたときの要約。Firestore は読まない)
  const level = root.querySelector<HTMLElement>('[data-level]')
  const cache = signedIn ? readProfileCache() : null
  if (level && cache) {
    level.textContent = `Lv ${cache.level}`
    level.hidden = false
  }
  const login = root.querySelector<HTMLButtonElement>('[data-login]')
  if (login) _bindLogin(login)
  root.querySelector('[data-logout]')?.addEventListener('click', () => {
    void import('@/auth/session')
      .then(module => module.signOutUser())
      .then(() => location.assign('/'))
  })
}

/** ログインのボタン。MANAMED へ移るまでの間、押したことが分かるように読み込みの印を出す */
function _bindLogin(login: HTMLButtonElement): void {
  const spinner = login.querySelector<HTMLElement>('[data-spinner]')
  const label = login.querySelector<HTMLElement>('[data-label]')
  const idleText = label?.textContent ?? ''
  const setLoading = (loading: boolean) => {
    login.disabled = loading
    spinner?.toggleAttribute('hidden', !loading)
    if (label) label.textContent = loading ? (login.dataset.loadingText ?? idleText) : idleText
  }
  login.addEventListener('click', () => {
    setLoading(true)
    import('@/auth/oidc')
      .then(module => module.startLogin(location.pathname + location.search))
      .catch(() => setLoading(false))
  })
  // 戻るボタンでこのページに戻ったとき(bfcache)は、読み込みの印を消す
  addEventListener('pageshow', event => {
    if (event.persisted && login.disabled) setLoading(false)
  })
}
