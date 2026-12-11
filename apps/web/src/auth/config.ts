/**
 * MANAMED ID(OpenID Connect)でのログインの設定。テスト系はまなメドのテスト系、本番は本番の MANAMED ID につなぐ。
 * client_id は MANAMED の開発者コンソールで登録したアプリのもの(認証方式 none・PKCE だけ。docs/specs/login.md)
 */
export interface OidcEnv {
  issuer: string
  /** まだ登録していなければ空(ログインのボタンを出さない) */
  clientId: string
  /** Firebase(Identity Platform)に登録した OIDC プロバイダの ID */
  providerId: 'oidc.manamed'
}

const _PRODUCTION: OidcEnv = {
  issuer: 'https://manamed.jp',
  // MANAMED 本番の oauthClients(組織: まなメド公式・公開・openid だけ。2026-12-11 運営が登録)
  clientId: 'f389a4b75876d4fdc2f56b497ae5abf0',
  providerId: 'oidc.manamed'
}

const _DEVELOPMENT: OidcEnv = {
  issuer: 'https://manamed-test-user.web.app',
  // MANAMED テスト系の oauthClients(組織: オルカテック・公開・openid だけ)
  clientId: '25d7a437dc9135b41e18df4d3f17bee1',
  providerId: 'oidc.manamed'
}

const _PRODUCTION_HOSTS = ['apps.clinicalengineer.jp', 'ce-trainer-prod.web.app']

export function oidcEnv(hostname: string): OidcEnv {
  return _PRODUCTION_HOSTS.includes(hostname) ? _PRODUCTION : _DEVELOPMENT
}

/** ログインの戻り先(MANAMED に登録する redirect URI と完全に一致させる) */
export function redirectUri(origin: string): string {
  return `${origin}/auth/callback/`
}
