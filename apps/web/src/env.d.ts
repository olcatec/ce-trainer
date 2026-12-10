interface ImportMetaEnv {
  /** production のときだけ検索エンジンに載せる(テスト系・手元は noindex) */
  readonly PUBLIC_DEPLOY_ENV?: 'production' | 'dev'
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
