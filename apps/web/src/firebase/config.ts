/**
 * Firebase の Web アプリの設定(公開してよい値)。ホスト名で本番とテスト系を分ける。
 * App Check は reCAPTCHA Enterprise(スコア型)。キーはプロジェクトごと(docs/operations/firebase.md)
 */
export interface FirebaseEnv {
  config: {
    apiKey: string
    authDomain: string
    projectId: string
    appId: string
    messagingSenderId: string
  }
  /** App Check の reCAPTCHA Enterprise のサイトキー */
  recaptchaSiteKey: string
}

const _PRODUCTION: FirebaseEnv = {
  config: {
    apiKey: 'AIzaSyCBtUIWiDgk3KeXuFHnrcx2WrZ_dwlLl5c',
    authDomain: 'ce-trainer-prod.firebaseapp.com',
    projectId: 'ce-trainer-prod',
    appId: '1:559069394822:web:e35dbc9ddfd34912d8de07',
    messagingSenderId: '559069394822'
  },
  recaptchaSiteKey: '6Le1eUQuAAAAAF3lrNnbQIam0j5YqynPjgVWf7di'
}

const _DEVELOPMENT: FirebaseEnv = {
  config: {
    apiKey: 'AIzaSyCtnNDq7V-UyUItD241lUYVuOaPXBUtHAs',
    authDomain: 'ce-trainer-dev-6e2b8.firebaseapp.com',
    projectId: 'ce-trainer-dev-6e2b8',
    appId: '1:219341425616:web:0cfb4709b3afb5bbd2c7d5',
    messagingSenderId: '219341425616'
  },
  recaptchaSiteKey: '6Lc4mkQuAAAAABpKoY-F7dhrJcIiPhdp8w_v0TXb'
}

const _PRODUCTION_HOSTS = [
  'apps.clinicalengineer.jp',
  'ce-trainer-prod.web.app',
  'ce-trainer-prod.firebaseapp.com'
]

/** 本番のホストなら本番、それ以外(テスト系・手元)はテスト系のプロジェクトに書く */
export function firebaseEnv(hostname: string): FirebaseEnv {
  return _PRODUCTION_HOSTS.includes(hostname) ? _PRODUCTION : _DEVELOPMENT
}
