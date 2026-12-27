import type { MessageKey } from '@/i18n'

export function rankError(
  error: unknown,
  action: string
): { message: MessageKey; discard?: boolean } {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  if (
    action === 'joinResult' &&
    (code === 'functions/out-of-range' ||
      code === 'functions/failed-precondition' ||
      code === 'functions/invalid-argument')
  )
    return {
      discard: true,
      message: '今回の得点は登録できませんでした。次のプレイから参加できます。'
    }
  if (code === 'functions/unauthenticated' || code === 'functions/permission-denied')
    return { message: 'ランキングの認証に失敗しました。ページを開き直してお試しください。' }
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return { message: 'オフラインです。接続後に再読み込みしてください。' }
  return {
    message:
      action === 'read'
        ? 'ランキング設定を読み込めませんでした。少し待ってから再読み込みしてください。'
        : 'ランキング設定の変更を確認できませんでした。再読み込みして設定をご確認ください。'
  }
}
