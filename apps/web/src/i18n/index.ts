/**
 * 画面の文言。キーは日本語の文そのもの(keys.ts)。Astro のページと Vue の部品の両方から使う。
 * ほかの言語を足すときは、キー → 訳の表を言語ごとに足し、`translate` で引く。
 */
import { MESSAGE_KEYS, type MessageKey } from './keys'

export type Params = Record<string, string | number>
export type Translate = (key: MessageKey, params?: Params) => string

const _MESSAGES: Record<'ja', Record<MessageKey, string>> = {
  ja: Object.fromEntries(MESSAGE_KEYS.map(key => [key, key])) as Record<MessageKey, string>
}

/** `{name}` を params の値に置き換える。params に無い名前はそのまま残す */
export function format(template: string, params: Params = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole
  )
}

/** 一覧にあるキーだけを受け付ける `t`(書き間違いを型で見つける) */
export const t: Translate = (key, params) => format(_MESSAGES.ja[key], params)

/** Vue の部品から使う(いまは言語が 1 つなので `t` と同じ) */
export function useT(): Translate {
  return t
}

export type { MessageKey }
