/** ホームの中のカード: 電池(状態・電圧・推定の寿命・マグネットレート)と、前回のチェックからのイベント */
import { Container, Graphics } from 'pixi.js'
import { formatVolts } from '../format'
import type { DeviceHistory, EpisodeKind } from '../scenarioDoc'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeCard, makeLabel } from './widgets'

/** 年と月(例: 4 年 4 か月) */
function _yearsMonths(months: number, t: Translate): string {
  return t('{years} 年 {months} か月', { years: Math.floor(months / 12), months: months % 12 })
}

/** 電池の 4 つの値を、横に並べたタイルで出す */
function _battery(
  card: Container,
  width: number,
  battery: DeviceHistory['battery'],
  t: Translate
): void {
  const status = {
    ok: { text: t('良好'), color: THEME.accentText },
    eri: { text: t('交換の目安(ERI)'), color: THEME.warn },
    eos: { text: t('寿命(EOS)'), color: THEME.danger }
  }[battery.status]
  const tiles: [string, string, number][] = [
    [t('電池の状態'), status.text, status.color],
    [t('電池の電圧'), formatVolts(battery.voltage_cv), THEME.text],
    [
      t('推定の寿命'),
      t('約 {value}', { value: _yearsMonths(battery.remaining_months, t) }),
      THEME.text
    ],
    [t('マグネットレート'), t('{value} /分', { value: battery.magnet_rate_bpm }), THEME.text]
  ]
  const tile = (width - 40 - 18) / tiles.length
  const plates = new Graphics()
  tiles.forEach(([label, value, color], index) => {
    const x = 20 + index * (tile + 6)
    plates.roundRect(x, 46, tile, 52, 10).fill(THEME.cardRaised)
    const name = makeLabel(label, 11, THEME.dim)
    name.position.set(x + 10, 52)
    const text = makeLabel(value, 14, color, true)
    text.position.set(x + 10, 70)
    card.addChild(name, text)
  })
  card.addChildAt(plates, 1)
  const implanted = makeLabel(
    t('植込みから {value}', { value: _yearsMonths(battery.implanted_months_ago, t) }),
    12,
    THEME.dim
  )
  implanted.position.set(20, 104)
  card.addChild(implanted)
}

const _COUNTERS = [
  ['as_vs', 'AS–VS'],
  ['as_vp', 'AS–VP'],
  ['ap_vs', 'AP–VS'],
  ['ap_vp', 'AP–VP'],
  ['vs', 'VS'],
  ['vp', 'VP']
] as const

/** 刺激と感知の割合・エピソード・電池 */
export function buildEventsCard(
  width: number,
  height: number,
  history: DeviceHistory | null,
  t: Translate
): Container {
  const card = new Container()
  const title = makeLabel(t('電池とイベント(前回のチェックから)'), 15, THEME.text, true)
  title.position.set(20, 16)
  card.addChild(makeCard(width, height), title)
  if (!history) {
    const none = makeLabel(t('記録がありません'), 14, THEME.faint)
    none.position.set(20, 56)
    card.addChild(none)
    return card
  }

  _battery(card, width, history.battery, t)
  const bars = new Graphics()
  const shown = _COUNTERS.filter(([key]) => history.counters[key] !== undefined)
  shown.forEach(([key, label], index) => {
    const percent = history.counters[key] ?? 0
    const y = 130 + index * 22
    const name = makeLabel(label, 13, THEME.dim, true)
    name.position.set(20, y)
    const value = makeLabel(`${percent} %`, 13, THEME.text, true)
    value.anchor.set(1, 0)
    value.position.set(width - 20, y)
    bars.roundRect(96, y + 3, width - 176, 12, 6).fill(THEME.cardRaised)
    if (percent > 0) {
      bars
        .roundRect(96, y + 3, Math.max(6, ((width - 176) * percent) / 100), 12, 6)
        .fill(THEME.accent)
    }
    card.addChild(name, value)
  })
  card.addChild(bars)

  const top = 130 + shown.length * 22 + 8
  const episodes = makeLabel(t('エピソード'), 13, THEME.dim)
  episodes.position.set(20, top)
  card.addChild(episodes)
  const names: Record<EpisodeKind, string> = {
    atrial_high_rate: t('心房の高いレート'),
    ventricular_high_rate: t('心室の高いレート')
  }
  const lines = history.episodes.map(episode =>
    t('{days} 日前  {kind}  {rate} /分  {seconds} 秒', {
      days: episode.days_ago,
      kind: names[episode.kind],
      rate: episode.rate_bpm,
      seconds: episode.duration_s
    })
  )
  ;(lines.length > 0 ? lines : [t('なし')]).forEach((text, index) => {
    const line = makeLabel(text, 13, lines.length > 0 ? THEME.text : THEME.faint)
    line.position.set(20, top + 20 + index * 20)
    card.addChild(line)
  })

  return card
}
