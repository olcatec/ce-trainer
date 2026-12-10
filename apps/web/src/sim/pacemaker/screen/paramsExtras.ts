/** 恒久の設定の画面の、分類ごとの説明と図。まだ送っていない値(pending)で描き直す */
import { Container, type Text } from 'pixi.js'
import type { MessageKey } from '@/i18n'
import { formatMillivolts } from '../format'
import { modeLabel, type Chamber, type Mode, type Settings, type View } from '../types'
import type { Translate } from './actions'
import type { Category } from './paramsFields'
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
  DOO: '心房と心室を決まった間隔で刺激します(感知しません)。'
}

export interface Extra {
  node: Container
  update(pending: Settings, view: View): void
}

function _lines(count: number, size = 13): { node: Container; texts: Text[] } {
  const node = new Container()
  const texts = Array.from({ length: count }, (_, index) => {
    const text = makeLabel('', size, THEME.text)
    text.y = index * (size + 12)
    node.addChild(text)
    return text
  })
  return { node, texts }
}

export function buildExtras(width: number, height: number, t: Translate): Record<Category, Extra> {
  const mode = _lines(1, 14)
  const output = _lines(2)
  const timing = new TimingDiagram(width, t)
  const rate = new Container()
  // 項目が 3 行あるので、図は残りの高さに収める
  const chart = new RateChart(width * 0.62, Math.max(120, height - 100), t)
  const caption = makeLabel('', 12, THEME.dim)
  caption.position.set(width * 0.62 + 20, 20)
  caption.style.wordWrap = true
  caption.style.breakWords = true
  caption.style.wordWrapWidth = width * 0.38 - 20
  rate.addChild(chart, caption)
  const modeSwitch = _lines(2, 14)

  const ratio = (numerator: number, denominator: number | null) =>
    denominator ? (numerator / denominator).toFixed(1) : '—'
  return {
    mode: {
      node: mode.node,
      update: pending => {
        const [text] = mode.texts
        if (text) text.text = t(_MODE_TEXT[pending.mode])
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
      }
    }
  }
}
