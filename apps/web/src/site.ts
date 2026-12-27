import type { MessageKey } from '@/i18n'

/**
 * 運営者(このサイトについて・プライバシーポリシー・構造化データ)。臨床工学技士.com の運営者と同じ。
 * メールアドレスは出さない(お問い合わせはフォームだけ。2026-12-16 オーナー指示)
 */
export const OPERATOR = {
  legalName: '株式会社オルカテック',
  nameEn: 'OLCATEC Inc.'
} as const

export const REPOSITORY_URL = 'https://github.com/olcatec/ce-trainer'
export const ISSUES_URL = `${REPOSITORY_URL}/issues`
export const CE_SITE_URL = 'https://clinicalengineer.jp/'

/** 利用条件を変えたら更新する(個人情報の取り扱いはプライバシーポリシー。src/privacy.ts の PRIVACY_DATES) */
export const POLICY_UPDATED = '2026年12月11日'

export interface PolicySection {
  title: MessageKey
  items: readonly MessageKey[]
}

/** このサイトについてのページの「利用条件」 */
export const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    title: '利用条件',
    items: [
      '学習のために、どなたでも無料で使えます。',
      'モデルは学習のために単純化しています。実際の機器・患者の反応とは異なります。',
      '内容の正確さには注意していますが、保証はしません。利用によって生じた損害について、運営者は法令で認められる範囲で責任を負いません。',
      '予告なく内容を変えたり、提供をやめたりすることがあります。'
    ]
  }
]
