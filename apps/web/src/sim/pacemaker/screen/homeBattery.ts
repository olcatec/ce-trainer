/**
 * ホームの電池のカード。BOL(植込み)から EOL(寿命)までのバーに、ERI(交換の目安)の印といまの位置を出す。
 * ERI から EOL までは約 3 か月とする(機種によって 3〜6 か月。docs/research/pacemaker-episodes.md)
 */
import { Container, Graphics } from 'pixi.js'
import { formatVolts } from '../format'
import type { DeviceHistory } from '../scenarioDoc'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeCard, makeLabel } from './widgets'

/** バーの上の ERI の位置(左端 BOL = 0・右端 EOL = 1) */
const _ERI_AT = 0.88

type Battery = DeviceHistory['battery']

function _yearsMonths(months: number, t: Translate): string {
  return t('{years} 年 {months} か月', { years: Math.floor(months / 12), months: months % 12 })
}

/** いまの位置(0〜1)。ERI の前は、植込みからの月数と ERI までの残りの月数の割合 */
export function batteryPosition(battery: Battery): number {
  if (battery.status === 'eos') return 1
  if (battery.status === 'eri') return _ERI_AT + (1 - _ERI_AT) * 0.3
  const total = battery.implanted_months_ago + battery.remaining_months
  return total > 0 ? (_ERI_AT * battery.implanted_months_ago) / total : 0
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

  // バー: BOL → ERI → EOL。ERI より右は交換の時期の色
  const [left, right, y] = [20, width - 20, 52]
  const span = right - left
  const eriX = left + span * _ERI_AT
  const bar = new Graphics()
    .roundRect(left, y, span, 14, 7)
    .fill(THEME.cardRaised)
    .roundRect(eriX, y, right - eriX, 14, 7)
    .fill({ color: THEME.warn, alpha: 0.25 })
  const position = batteryPosition(battery)
  bar
    .roundRect(left, y, Math.max(14, span * position), 14, 7)
    .fill({ color: status.color, alpha: 0.85 })
  // いまの位置の印
  const at = left + span * position
  bar.poly([at - 7, y - 10, at + 7, y - 10, at, y - 1]).fill(THEME.text)
  bar
    .moveTo(eriX, y - 4)
    .lineTo(eriX, y + 20)
    .stroke({ width: 2, color: THEME.warn })
  card.addChild(bar)
  const ticks: [string, number, number][] = [
    ['BOL', left, 0],
    ['ERI', eriX, 0.5],
    ['EOL', right, 1]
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
