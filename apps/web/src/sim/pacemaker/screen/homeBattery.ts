/**
 * ホームの電池のカード。残りのゲージ: 左端が EOL(寿命)、左寄りに ERI(交換の目安)、右端が BOL(植込み・満タン)。
 * バーは左から残りの分だけ伸び、電池が減ると短くなる(実機のゲージと同じ向き。docs/research/pacemaker-episodes.md)。
 * ERI から EOL までは約 3 か月とする(機種によって 3〜6 か月)
 */
import { Container, Graphics } from 'pixi.js'
import { formatVolts } from '../format'
import type { DeviceHistory } from '../scenarioDoc'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeCard, makeLabel } from './widgets'

/** バーの上の ERI の位置(左端 EOL = 0・右端 BOL = 1) */
const _ERI_AT = 0.12

type Battery = DeviceHistory['battery']

function _yearsMonths(months: number, t: Translate): string {
  return t('{years} 年 {months} か月', { years: Math.floor(months / 12), months: months % 12 })
}

/** 残り(0 = EOL・1 = BOL)。ERI の前は、ERI までの残りの月数を植込みからの全体の月数で割った割合 */
export function batteryRemaining(battery: Battery): number {
  if (battery.status === 'eos') return 0
  if (battery.status === 'eri') return _ERI_AT * 0.7
  const total = battery.implanted_months_ago + battery.remaining_months
  return total > 0 ? _ERI_AT + ((1 - _ERI_AT) * battery.remaining_months) / total : 1
}

export function buildBatteryCard(
  width: number,
  height: number,
  battery: Battery | null,
  t: Translate
): Container {
  const card = new Container()
  const title = makeLabel(t('電池'), 15, THEME.text, true)
  title.position.set(20, 14)
  card.addChild(makeCard(width, height), title)
  if (!battery) return card

  const status = {
    ok: { text: t('良好'), color: THEME.accentText },
    eri: { text: t('交換の目安(ERI)'), color: THEME.warn },
    eos: { text: t('寿命(EOL)'), color: THEME.danger }
  }[battery.status]
  const state = makeLabel(status.text, 15, status.color, true)
  state.anchor.set(1, 0)
  state.position.set(width - 20, 14)
  card.addChild(state)

  // バー: EOL ← ERI ← BOL。ERI より左は交換の時期の色。残りの分だけ左から塗る
  const [left, right, y] = [20, width - 20, 52]
  const span = right - left
  const eriX = left + span * _ERI_AT
  const bar = new Graphics()
    .roundRect(left, y, span, 14, 7)
    .fill(THEME.cardRaised)
    .roundRect(left, y, eriX - left, 14, 7)
    .fill({ color: THEME.warn, alpha: 0.25 })
  const remaining = batteryRemaining(battery)
  if (remaining > 0) {
    bar
      .roundRect(left, y, Math.max(14, span * remaining), 14, 7)
      .fill({ color: status.color, alpha: 0.85 })
  }
  // いまの位置の印
  const at = left + span * remaining
  bar.poly([at - 7, y - 10, at + 7, y - 10, at, y - 1]).fill(THEME.text)
  bar
    .moveTo(eriX, y - 4)
    .lineTo(eriX, y + 20)
    .stroke({ width: 2, color: THEME.warn })
  card.addChild(bar)
  const ticks: [string, number, number][] = [
    ['EOL', left, 0],
    ['ERI', eriX, 0.5],
    ['BOL', right, 1]
  ]
  for (const [text, x, anchor] of ticks) {
    const label = makeLabel(text, 11, text === 'ERI' ? THEME.warn : THEME.dim, true)
    label.anchor.set(anchor, 0)
    label.position.set(x, y + 20)
    card.addChild(label)
  }

  const facts: [string, string][] = [
    [t('電池の電圧'), formatVolts(battery.voltage_cv)],
    [
      t('ERI までの推定'),
      battery.status === 'ok'
        ? t('約 {value}', { value: _yearsMonths(battery.remaining_months, t) })
        : t('到達')
    ],
    [t('マグネットレート'), t('{value} /分', { value: battery.magnet_rate_bpm })],
    [t('植込みから'), _yearsMonths(battery.implanted_months_ago, t)]
  ]
  const column = (width - 40) / facts.length
  facts.forEach(([name, value], index) => {
    const label = makeLabel(name, 11, THEME.dim)
    label.position.set(20 + index * column, y + 44)
    const text = makeLabel(value, 14, THEME.text, true)
    text.position.set(20 + index * column, y + 60)
    card.addChild(label, text)
  })
  return card
}
