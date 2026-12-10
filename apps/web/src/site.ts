import type { MessageKey } from '@/i18n'

/** 運営者(このサイトについて・構造化データ)。臨床工学技士.com の運営者と同じ */
export const OPERATOR = {
  legalName: '株式会社オルカテック',
  nameEn: 'OLCATEC Inc.',
  email: 'contact@olcatec.jp'
} as const

export const REPOSITORY_URL = 'https://github.com/olcatec/ce-trainer'
export const ISSUES_URL = `${REPOSITORY_URL}/issues`
export const CE_SITE_URL = 'https://clinicalengineer.jp/'

/** 利用条件・個人情報の取り扱いを変えたら更新する */
export const POLICY_UPDATED = '2026年12月11日'

export interface PolicySection {
  title: MessageKey
  items: readonly MessageKey[]
}

/** このサイトについてのページの「利用条件」と「個人情報の取り扱い」 */
export const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    title: '利用条件',
    items: [
      '学習のために、どなたでも無料で使えます。',
      'モデルは学習のために単純化しています。実際の機器・患者の反応とは異なります。',
      '内容の正確さには注意していますが、保証はしません。利用によって生じた損害について、運営者は法令で認められる範囲で責任を負いません。',
      '予告なく内容を変えたり、提供をやめたりすることがあります。'
    ]
  },
  {
    title: '個人情報の取り扱い',
    items: [
      'ログインはなく、氏名・メールアドレスなどの個人情報は受け取りません。',
      'シミュレーションの操作と結果はお使いの端末の中だけで計算し、サーバーへ送りません。',
      'サイトの改善のために Google アナリティクスを使っています。Cookie を使って、見たページ・押したボタン・症例を始めたこと・終えたことなどを、個人を特定しない形で集めます。臨床工学技士.com と同じ設定で集計します。',
      'Google アナリティクスによる収集は、ブラウザの設定で Cookie を断るか、Google アナリティクス オプトアウト アドオンで止められます。',
      '配信に使う Firebase Hosting(Google)が、配信のためにアクセスの記録(IP アドレスなど)を残します。'
    ]
  }
]
