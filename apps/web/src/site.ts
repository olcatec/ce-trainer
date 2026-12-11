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
      'お問い合わせでは、お名前(任意)・メールアドレス・内容を受け取ります。お返事と、サイトの改善のためだけに使い、Google Cloud(東京)に保管します。',
      'MANAMED ID でログインすると、このサイト用の番号(ID)だけを受け取ります。氏名・メールアドレスなどは受け取りません。ログインしたまま終えた練習の結果の概要をその ID と結びつけて保管し、「記録」のページからいつでも消せます。',
      '練習の終わりのアンケートは匿名です。答えと一緒に、症例の番号と結果の概要(診断は含みません)を保管します。',
      'お問い合わせとアンケートのフォームでは、ボットの書き込みを防ぐために Google の reCAPTCHA を使います。reCAPTCHA には Google のプライバシーポリシーと利用規約が適用されます。',
      'シミュレーションの操作と結果はお使いの端末の中だけで計算し、アンケートに答えたとき以外はサーバーへ送りません。',
      'サイトの改善のために Google アナリティクスを使っています。Cookie を使って、見たページ・押したボタン・症例を始めたこと・終えたことなどを、個人を特定しない形で集めます。臨床工学技士.com と同じ設定で集計します。',
      'Google アナリティクスによる収集は、ブラウザの設定で Cookie を断るか、Google アナリティクス オプトアウト アドオンで止められます。',
      '配信に使う Firebase Hosting(Google)が、配信のためにアクセスの記録(IP アドレスなど)を残します。'
    ]
  }
]
