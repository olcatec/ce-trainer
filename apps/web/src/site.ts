import type { MessageKey } from '@/i18n'

/** 運営者(このサイトについてのページで出す)。臨床工学技士.com の運営者と同じ */
export const OPERATOR = {
  name: '株式会社オルカテック(OLCATEC Inc.)',
  email: 'contact@olcatec.jp'
} as const

export const REPOSITORY_URL = 'https://github.com/olcatec/ce-trainer'
export const ISSUES_URL = `${REPOSITORY_URL}/issues`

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
      '操作と結果はお使いの端末の中だけで計算し、サーバーへ送りません。',
      'Cookie・広告・アクセス解析のツールは使っていません。',
      '配信に使う Firebase Hosting(Google)が、配信のためにアクセスの記録(IP アドレスなど)を残します。'
    ]
  }
]
