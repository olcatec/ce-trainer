/** ホーム(ランディングページ)の文言と並び。文はすべて i18n のキー */
import { mdiChartBoxOutline, mdiEyeOffOutline, mdiHeartPulse, mdiStethoscope } from '@mdi/js'
import type { MessageKey } from '@/i18n'
import { MODES } from '@/sim/pacemaker/modes'
import { RHYTHM_QUESTIONS } from '@/sim/pacemaker/rhythmOptions'

export const HIGHLIGHTS: readonly MessageKey[] = [
  '無料',
  '登録不要',
  'ブラウザで動く',
  'オープンソース'
]

export function stats(caseCount: number): { label: MessageKey; value: string }[] {
  return [
    { label: '症例', value: String(caseCount) },
    { label: '選べるモード', value: String(MODES.length) },
    { label: '見分ける所見', value: String(RHYTHM_QUESTIONS.length) },
    { label: '料金', value: '0 円' }
  ]
}

export const FEATURES: readonly { icon: string; title: MessageKey; body: MessageKey }[] = [
  {
    icon: mdiEyeOffOutline,
    title: '診断を伏せた、未知の症例',
    body: '一覧は番号だけ。診断や課題は終わるまで出ません。インテロゲートの結果と心内心電図から、自分で見分けます。'
  },
  {
    icon: mdiStethoscope,
    title: '実機に近い作業の流れ',
    body: 'インテロゲート → 推移とイベントの確認 → 閾値・波高のテスト → 設定の変更。複数のメーカーの画面構成を調べ、どの 1 社にも似せずに作りました。'
  },
  {
    icon: mdiHeartPulse,
    title: '設定に応じて動く心臓のモデル',
    body: '洞結節・房室結節・補充調律・逆行性伝導を 1 ms 刻みで動かします。捕捉不全・アンダー/オーバーセンシング・PMT・モードスイッチが、設定に応じて起こります。'
  },
  {
    icon: mdiChartBoxOutline,
    title: '採点と、出典つきの解説',
    body: '所見・閾値・安全域・テスト中の心停止を採点し、症例報告などの出典をつけて解説します。'
  }
]

export const STEPS: readonly { title: MessageKey; body: MessageKey }[] = [
  { title: '症例を選ぶ', body: '番号だけの一覧から選びます。' },
  { title: 'インテロゲート', body: '電池・リードの推移・イベントを確かめます。' },
  { title: '見分ける', body: 'フリーズとキャリパーで波形を測り、所見を記録します。' },
  { title: 'テストする', body: '刺激閾値と波高を測り、閾値を保存します。' },
  { title: '設定して終える', body: '出力や感度を決めて終了すると、採点と解説が出ます。' }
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
      'パソコンかタブレットの新しいブラウザで動きます。機器の画面が大きいので、幅の広い画面をおすすめします。'
  },
  {
    question: '症例はどのように作っていますか?',
    answer:
      '学会の症例報告などを参考に、心臓とペースメーカーのモデルの数値として作っています。終了後の解説に、参考にした出典を示します。'
  },
  {
    question: '結果は保存されますか?',
    answer:
      'いまは保存しません。結果はその場で表示するだけです。今後、記録を残せるようにする予定です。'
  },
  {
    question: '誤りを見つけたら?',
    answer: '「このサイトについて」のお問い合わせ先か、GitHub の issue でお知らせください。'
  }
]
