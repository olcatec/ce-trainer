/** お問い合わせから、Google Chat に送る文を作る(長い本文は切る) */
const _CATEGORY: Record<string, string> = {
  bug: '不具合',
  model: 'モデル・症例の誤り',
  request: 'ご要望',
  other: 'その他'
}
const _MAX_MESSAGE = 1500

export interface InquiryDoc {
  category?: unknown
  name?: unknown
  email?: unknown
  message?: unknown
  page?: unknown
  appVersion?: unknown
}

const _text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function inquiryChatText(id: string, project: string, doc: InquiryDoc): string {
  const message = _text(doc.message)
  const body =
    message.length > _MAX_MESSAGE ? `${message.slice(0, _MAX_MESSAGE)}…(続きはコンソール)` : message
  const lines = [
    `*学習シミュレータにお問い合わせ*(${_CATEGORY[_text(doc.category)] ?? _text(doc.category)})`,
    `お名前: ${_text(doc.name) || '(なし)'}`,
    `メール: ${_text(doc.email)}`,
    _text(doc.page) ? `ページ: ${_text(doc.page)}` : '',
    `版: ${_text(doc.appVersion)}`,
    '',
    body,
    '',
    `https://console.firebase.google.com/project/${project}/firestore/databases/-default-/data/~2Finquiries~2F${id}`
  ]
  return lines.filter((line, index) => line !== '' || index > 3).join('\n')
}
