/** ホーム(ランディングページ)の文言と並び。文はすべて i18n のキー。情報は絞る(2026-12-11 オーナー指示) */
import { mdiChartBoxOutline, mdiEyeOffOutline, mdiStethoscope } from '@mdi/js'
import type { MessageKey } from '@/i18n'

export const HIGHLIGHTS: readonly MessageKey[] = ['無料', '登録不要', 'インストール不要']

export const FEATURES: readonly { icon: string; title: MessageKey; body: MessageKey }[] = [
  {
    icon: mdiEyeOffOutline,
    title: '未知の症例を見分ける',
    body: '診断を伏せたまま、心内心電図・造影の動画・呼吸器の波形から判断します。'
  },
  {
    icon: mdiStethoscope,
    title: '実機に近い作業の流れ',
    body: 'プログラマの操作・C アームの角度・呼吸器の設定など、実機と同じ手順で。'
  },
  {
    icon: mdiChartBoxOutline,
    title: '採点と解説',
    body: '終わったら、出典つきの解説で振り返ります。'
  }
]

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
      'パソコン・タブレット・スマホの新しいブラウザで動きます。ペースメーカーマスターはスマホでは機器の画面を横向きの全画面で表示します。画面の大きいパソコンかタブレットがおすすめです。'
  }
]
