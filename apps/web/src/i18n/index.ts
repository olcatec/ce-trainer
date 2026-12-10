import { createI18n, useI18n } from 'vue-i18n'
import { MESSAGE_KEYS, type MessageKey } from './keys'

const _ja = Object.fromEntries(MESSAGE_KEYS.map(key => [key, key])) as Record<MessageKey, string>

export const i18n = createI18n({
  legacy: false,
  locale: 'ja',
  fallbackLocale: 'ja',
  messages: { ja: _ja }
})

/** 一覧にあるキーだけを受け付ける `t`(書き間違いを型で見つける) */
export function useT() {
  const { t } = useI18n()
  return (key: MessageKey, params: Record<string, string | number> = {}) => t(key, params)
}

export type { MessageKey }
