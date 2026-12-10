/**
 * お問い合わせ・アンケートの項目と長さの上限。firestore.rules にも同じ値を書いている(変えるときは両方)。
 */
export const INQUIRY_CATEGORIES = ['bug', 'model', 'request', 'other'] as const
export type InquiryCategory = (typeof INQUIRY_CATEGORIES)[number]

export const INQUIRY_LIMITS = { name: 50, email: 254, message: 3000, page: 200 } as const

/** 5 段階の答え(1〜5) */
export type Scale = 1 | 2 | 3 | 4 | 5

export const SURVEY_ROLES = [
  'student',
  'ce_under_1',
  'ce_1_4',
  'ce_5_9',
  'ce_10_plus',
  'other'
] as const
export type SurveyRole = (typeof SURVEY_ROLES)[number]

export const SURVEY_LIMITS = { comment: 1000, scenarioId: 40 } as const

/** メールアドレスのおおまかな形(厳密な検査はしない。返信できない形だけ弾く) */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
