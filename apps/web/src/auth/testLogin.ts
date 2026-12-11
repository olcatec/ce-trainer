/**
 * テスト系だけのログイン(MANAMED ID を使わない匿名ログイン。2026-12-11 オーナー決定)。
 * 出すのはテスト系のホスト(と手元)だけ。本番の Firebase は匿名ログインを有効にしていないので、呼ばれても断られる
 */
const _TEST_HOSTS = [
  'ce-trainer-dev-6e2b8.web.app',
  'ce-trainer-dev-6e2b8.firebaseapp.com',
  'localhost',
  '127.0.0.1'
]

export function testLoginAvailable(hostname: string = location.hostname): boolean {
  return _TEST_HOSTS.includes(hostname)
}
