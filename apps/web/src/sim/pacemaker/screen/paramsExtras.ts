/** 恒久の設定の画面の、分類ごとの説明と図。まだ送っていない値(pending)で描き直す */
import { Container, type Text } from 'pixi.js'
import type { MessageKey } from '@/i18n'
import { formatMillivolts } from '../format'
import { modeLabel, type Chamber, type Mode, type Settings, type View } from '../types'
import type { Translate } from './actions'
import type { Category } from './fieldKit'
import { RateChart } from './rateChart'
import { THEME } from './theme'
import { TimingDiagram } from './timingDiagram'
import { makeLabel } from './widgets'

const _MODE_TEXT: Record<Mode, MessageKey> = {
  AAI: '心房を感知・刺激します。心室は見ません。',
  VVI: '心室を感知・刺激します。心房は見ません。',
  DDD: '心房と心室を感知・刺激し、心房に追従して心室を刺激します。',
  DDI: '心房と心室を感知・刺激しますが、心房に追従しません。',
  AOO: '心房を決まった間隔で刺激します(感知しません)。',
  VOO: '心室を決まった間隔で刺激します(感知しません)。',
  DOO: '心房と心室を決まった間隔で刺激します(感知しません)。',
  ADI: '心房を感知・刺激し、心室は感知だけします(心室ペーシング抑制の中だけ)。'
}

const _VP_TEXT: Record<Settings['vp_min'], [MessageKey, MessageKey]> = {
  off: ['心室ペーシング抑制を使いません。', 'AV/PV ディレイはいつも設定のとおりです。'],
  av_search: [
    'AV 延長サーチ: ときどき AV/PV ディレイを延ばして、自己の房室伝導を探します。',
    '延ばした中で心室を感知すれば延ばしたまま。延ばしても心室を刺激する拍が 2 つ続けば元に戻します。'
  ],
  atrial_priority: [
    '心房優先: 心房を刺激・感知し、心室は感知だけします(ADI)。',
    '心室に伝わらない心房の拍が直近 4 拍のうち 2 拍あれば DDD に切り替え、決まった時間ごとに心房優先を試します。'
  ]
}

export interface Extra {
  node: Container
  update(pending: Settings, view: View): void
}

interface Lines {
  node: Container
  texts: Text[]
  /** 折り返したときに、行を上から詰め直す */
  stack(): void
}

/** wrap を渡すと、その幅で折り返す(縦画面)。渡さなければ 1 行ずつ決まった間隔で並べる */
function _lines(count: number, size = 13, wrap?: number): Lines {
  const node = new Container()
  const texts = Array.from({ length: count }, (_, index) => {
    const text = makeLabel('', size, THEME.text)
    text.y = index * (size + 12)
    if (wrap !== undefined) {
      text.style.wordWrap = true
      text.style.breakWords = true
      text.style.wordWrapWidth = wrap
    }
    node.addChild(text)
    return text
  })
  const stack = () => {
    if (wrap === undefined) return
    let y = 0
    for (const text of texts) {
      text.y = y
      if (text.text) y += text.height + 8
    }
  }
  return { node, texts, stack }
}

/**
 * 分類ごとの説明と図。portrait は縦画面(バーチャルペースメーカプログラマ): 文を幅で折り返し、
 * レート応答の図は幅いっぱいにして、説明を図の下に置く
 */
export function buildExtras(
  width: number,
  height: number,
  t: Translate,
  portrait = false
): Record<Category, Extra> {
  const wrap = portrait ? width : undefined
  const mode = _lines(1, 14, wrap)
  const output = _lines(2, 13, wrap)
  const timing = new TimingDiagram(width, t)
  const rate = new Container()
  // 項目が 3 行あるので、図は残りの高さに収める
  const chartWidth = portrait ? width : width * 0.62
  const chart = new RateChart(chartWidth, Math.max(120, height - 100), t)
  const caption = makeLabel('', 12, THEME.dim)
  if (portrait) caption.position.set(0, Math.max(120, height - 100) + 12)
  else caption.position.set(width * 0.62 + 20, 20)
  caption.style.wordWrap = true
  caption.style.breakWords = true
  caption.style.wordWrapWidth = portrait ? width : width * 0.38 - 20
  rate.addChild(chart, caption)
  const modeSwitch = _lines(2, 14, wrap)
  const vpMin = _lines(3, 13, wrap)
  // PMT の対策の説明は長いので、横画面でも幅で折り返す
  const pmt = _lines(2, 13, wrap ?? width)

  const ratio = (numerator: number, denominator: number | null) =>
    denominator ? (numerator / denominator).toFixed(1) : '—'
  return {
    mode: {
      node: mode.node,
      update: pending => {
        const [text] = mode.texts
        if (text) text.text = t(_MODE_TEXT[pending.mode])
        mode.stack()
      }
    },
    output: {
      node: output.node,
      update: (pending, view) => {
        const chambers: Chamber[] = view.has_a_lead ? ['a', 'v'] : ['v']
        chambers.forEach((chamber, index) => {
          const text = output.texts[index]
          if (!text) return
          const threshold = view[`reported_${chamber}_threshold_cv`]
          const wave = view[`measured_${chamber}_uv`]
          text.text = t(
            '{chamber}: 出力 ÷ 保存した閾値 = {threshold} 倍 ・ 測定した波高 {wave} ÷ 感度 = {sensing} 倍',
            {
              chamber: chamber === 'a' ? t('心房') : t('心室'),
              threshold: ratio(pending[`${chamber}_amplitude_cv`], threshold),
              wave: wave === null ? '—' : formatMillivolts(wave),
              sensing: ratio(wave ?? 0, wave === null ? null : pending[`${chamber}_sensitivity_uv`])
            }
          )
        })
        output.stack()
      }
    },
    timing: { node: timing, update: pending => timing.draw(pending) },
    rate: {
      node: rate,
      update: pending => {
        chart.draw(pending)
        caption.text = pending.rate_response
          ? t(
              '反応時間 {reaction} 秒で上がり、回復時間 {recovery} 分で下がります。上の帯の「活動」で患者を歩かせて確かめられます。',
              {
                reaction: pending.reaction_time_s,
                recovery: pending.recovery_time_min
              }
            )
          : t('オフのときは、活動にかかわらず下限レートで刺激します。')
      }
    },
    vpmin: {
      node: vpMin.node,
      update: (pending, view) => {
        const [what, how, state] = vpMin.texts
        const [first, second] = _VP_TEXT[pending.vp_min]
        if (what) what.text = t(first)
        if (how) how.text = t(second)
        if (!state) return
        const { atrial_priority: priority, av_extended: extended } = view.output
        state.text = priority
          ? t('いまの状態: 心房優先(ADI)')
          : extended
            ? t('いまの状態: AV ディレイを延ばしている')
            : t('いまの状態: 設定のとおり')
        state.style.fill = priority || extended ? THEME.warn : THEME.dim
        vpMin.stack()
      }
    },
    pmt: {
      node: pmt.node,
      update: pending => {
        const [pvc, stop] = pmt.texts
        if (pvc)
          pvc.text = pending.pvc_response
            ? t(
                'PVC 応答: 心房の出来事を挟まない心室の感知(PVC)の後だけ、PVARP を 400 ms に延ばします。'
              )
            : t('PVC 応答: オフ。PVC の後の逆行性の P 波も、PVARP の外なら追従します。')
        if (stop)
          stop.text = pending.pmt_intervention
            ? t(
                'PMT の停止: 心房に追従した上限レートの心室の刺激が 8 拍続いたら、次の刺激の後の PVARP を 400 ms に延ばします。'
              )
            : t('PMT の停止: オフ。PMT が始まると、止める操作をするまで続きます。')
        pmt.stack()
      }
    },
    switch: {
      node: modeSwitch.node,
      update: (pending, view) => {
        const [target, state] = modeSwitch.texts
        if (target)
          target.text = t('切り替え先: {mode}(心房に追従しない)', {
            mode: modeLabel('DDI', pending.rate_response)
          })
        if (state) {
          state.text = view.output.mode_switched
            ? t('いまの状態: モードスイッチ中')
            : t('いまの状態: 待機中')
          state.style.fill = view.output.mode_switched ? THEME.warn : THEME.dim
        }
        modeSwitch.stack()
      }
    }
  }
}
