/** ホーム(ランディングページ)の文言と並び。文はすべて i18n のキー。情報は絞る(2026-12-11 オーナー指示) */
import type { MessageKey } from '@/i18n'

export const HIGHLIGHTS: readonly MessageKey[] = ['無料', '登録不要', 'インストール不要']

export const FAQ: readonly { question: MessageKey; answer: MessageKey }[] = [
  {
    question: '無料ですか? 登録は要りますか?',
    answer: '無料で、登録も要りません。ブラウザで開けばすぐに使えます。'
  },
  {
    question: '医療機器ですか?',
    answer:
      'いいえ。学習のための教材で、医療機器ではありません。モデルは単純化しており、実際の機器・患者の反応とは異なります。診療の判断には使わないでください。'
  },
  {
    question: 'どの端末で使えますか?',
    answer:
      'パソコン・タブレット・スマホの新しいブラウザで動きます。ペースメーカマスターはスマホでは機器の画面を横向きの全画面で表示します。画面の大きいパソコンかタブレットがおすすめです。'
  }
]
