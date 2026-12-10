/**
 * ホームの画面(インテロゲートの後)。機器が覚えている記録を出す。
 * 左: リードの測定値(自動測定の値と推移・今回の手動の閾値)と、閾値テストへの入口
 * 中: イベント(刺激と感知の割合・エピソード・電池)
 * 右: いまの設定と、設定の変更・終了への入口
 */
import { Container, Graphics, type Text } from 'pixi.js'
import { formatMillivolts, formatPulseWidth, formatVolts } from '../format'
import type { DeviceHistory, EpisodeKind } from '../scenarioDoc'
import { isDual, type Chamber, type View } from '../types'
import type { Translate } from './actions'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

export interface HomeActions {
  openTest(chamber: Chamber): void
  openParams(): void
  finish(): void
}

const _CHAMBERS: readonly Chamber[] = ['a', 'v']
const _COUNTERS = [
  ['as_vs', 'AS–VS'],
  ['as_vp', 'AS–VP'],
  ['ap_vs', 'AP–VS'],
  ['ap_vp', 'AP–VP'],
  ['vs', 'VS'],
  ['vp', 'VP']
] as const

/** 値の推移の小さな折れ線。最後の点に印を付ける */
function _sparkline(values: number[], width: number, height: number, color: number): Graphics {
  const g = new Graphics()
  if (values.length < 2) return g
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const point = (index: number): [number, number] => [
    (index * width) / (values.length - 1),
    height - ((values[index] ?? min) - min) * (height / span)
  ]
  values.forEach((_, index) => {
    const [x, y] = point(index)
    if (index === 0) g.moveTo(x, y)
    else g.lineTo(x, y)
  })
  g.stroke({ width: 1.5, color, alpha: 0.9 })
  const [x, y] = point(values.length - 1)
  return g.circle(x, y, 2.5).fill(color)
}

export class HomeView extends Container {
  private readonly _t: Translate
  private readonly _manual: Partial<Record<Chamber, Text>> = {}
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _lines: Text[]

  constructor(view: View, history: DeviceHistory | null, t: Translate, actions: HomeActions) {
    super()
    this._t = t
    const { pad, cards } = LAYOUT
    const widths = [520, 436, SCREEN.width - pad * 4 - 520 - 436]
    const leads = this._buildLeads(widths[0] ?? 0, cards.height, view, history, actions)
    const events = this._buildEvents(widths[1] ?? 0, cards.height, history)
    events.x = (widths[0] ?? 0) + pad

    const settings = new Container()
    settings.x = (widths[0] ?? 0) + (widths[1] ?? 0) + pad * 2
    const width = widths[2] ?? 0
    const title = makeLabel(t('いまの設定'), 13, THEME.dim)
    title.position.set(20, 16)
    this._mode = makeLabel('', 36, THEME.text, true)
    this._mode.position.set(18, 34)
    this._rate = makeLabel('', 18, THEME.text, true)
    this._rate.position.set(126, 46)
    this._lines = [0, 1, 2].map(index => {
      const line = makeLabel('', 14, THEME.dim)
      line.position.set(20, 96 + index * 26)
      return line
    })
    const params = new Button({
      width: width - 24,
      height: 44,
      text: t('設定を変える'),
      onRelease: () => actions.openParams()
    })
    params.position.set(12, cards.height - 112)
    const finish = new Button({
      width: width - 24,
      height: 44,
      text: t('終了して結果を見る'),
      onRelease: () => actions.finish()
    })
    finish.position.set(12, cards.height - 56)
    settings.addChild(
      makeCard(width, cards.height),
      title,
      this._mode,
      this._rate,
      ...this._lines,
      params,
      finish
    )

    this.addChild(leads, events, settings)
    this.update(view)
  }

  /** リードの測定値の表。行ごとに、部屋の列へ値と推移を置く */
  private _buildLeads(
    width: number,
    height: number,
    view: View,
    history: DeviceHistory | null,
    actions: HomeActions
  ): Container {
    const t = this._t
    const card = new Container()
    const title = makeLabel(t('リードの測定値'), 15, THEME.text, true)
    title.position.set(20, 16)
    card.addChild(makeCard(width, height), title)
    const columns: Record<Chamber, number> = { a: 196, v: 358 }
    const rows = [t('閾値(自動測定)'), t('波高'), t('リード抵抗'), t('今回の閾値(手動)')]
    rows.forEach((label, index) => {
      const name = makeLabel(label, 13, THEME.dim)
      name.position.set(20, 84 + index * 40)
      card.addChild(name)
    })

    for (const chamber of _CHAMBERS) {
      if (chamber === 'a' && !view.has_a_lead) continue
      const x = columns[chamber]
      const trend = history?.leads[chamber]
      const head = makeLabel(chamber === 'a' ? t('心房') : t('心室'), 13, THEME.text, true)
      head.position.set(x, 52)
      card.addChild(head)
      const cell = (
        row: number,
        text: string,
        values: number[] = [],
        color: number = THEME.text
      ): Text => {
        const value = makeLabel(text, 16, color, true)
        value.position.set(x, 82 + row * 40)
        const line = _sparkline(values, 54, 18, THEME.accentText)
        line.position.set(x + 84, 84 + row * 40)
        card.addChild(value, line)
        return value
      }
      const threshold = trend?.threshold_cv ?? []
      const sensing = trend?.sensing_uv ?? []
      const impedance = trend?.impedance_ohm ?? []
      const last = (values: number[]) => values[values.length - 1]
      const lastThreshold = last(threshold)
      const lastSensing = last(sensing)
      cell(
        0,
        lastThreshold === undefined ? t('なし') : formatVolts(lastThreshold),
        threshold,
        lastThreshold === undefined ? THEME.faint : THEME.text
      )
      cell(
        1,
        lastSensing === undefined ? t('測定なし') : formatMillivolts(lastSensing),
        sensing,
        lastSensing === undefined ? THEME.faint : THEME.text
      )
      cell(2, `${last(impedance) ?? view[`${chamber}_impedance_ohm`] ?? '—'} Ω`, impedance)
      this._manual[chamber] = cell(3, '')
      const button = new Button({
        width: 150,
        height: 48,
        text: chamber === 'a' ? t('心房の閾値を測る') : t('心室の閾値を測る'),
        variant: 'primary',
        onRelease: () => actions.openTest(chamber)
      })
      button.position.set(x - 4, height - 72)
      card.addChild(button)
    }
    const note = makeLabel(t('折れ線は自動測定の推移(古い順)'), 11, THEME.faint)
    note.position.set(20, height - 54)
    card.addChild(note)
    return card
  }

  /** 刺激と感知の割合・エピソード・電池 */
  private _buildEvents(width: number, height: number, history: DeviceHistory | null): Container {
    const t = this._t
    const card = new Container()
    const title = makeLabel(t('イベント(前回のチェックから)'), 15, THEME.text, true)
    title.position.set(20, 16)
    card.addChild(makeCard(width, height), title)
    if (!history) {
      const none = makeLabel(t('記録がありません'), 14, THEME.faint)
      none.position.set(20, 56)
      card.addChild(none)
      return card
    }

    const bars = new Graphics()
    const shown = _COUNTERS.filter(([key]) => history.counters[key] !== undefined)
    shown.forEach(([key, label], index) => {
      const percent = history.counters[key] ?? 0
      const y = 54 + index * 26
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

    const top = 54 + shown.length * 26 + 14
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
      line.position.set(20, top + 24 + index * 22)
      card.addChild(line)
    })

    const battery = makeLabel(
      t('電池 {volts}・残り 約 {years} 年', {
        volts: formatVolts(history.battery.voltage_cv),
        years: (history.battery.remaining_months / 12).toFixed(1)
      }),
      13,
      THEME.dim
    )
    battery.position.set(20, height - 34)
    card.addChild(battery)
    return card
  }

  update(view: View): void {
    const t = this._t
    const s = view.permanent
    for (const chamber of _CHAMBERS) {
      const cell = this._manual[chamber]
      if (!cell) continue
      const reported = view[`reported_${chamber}_threshold_cv`]
      cell.text = reported === null ? t('未測定') : formatVolts(reported)
      cell.style.fill = reported === null ? THEME.faint : THEME.warn
    }
    this._mode.text = s.mode
    this._rate.text = t('{value} /分', { value: s.lower_rate_bpm })
    const output = (chamber: Chamber) =>
      `${formatVolts(s[`${chamber}_amplitude_cv`])} / ${formatPulseWidth(s[`${chamber}_pulse_width_us`])}`
    const lines = [
      ...(view.has_a_lead ? [`${t('心房')}  ${output('a')}`] : []),
      `${t('心室')}  ${output('v')}`,
      ...(isDual(s.mode) ? [t('房室遅延 {value} ms', { value: s.av_delay_ms })] : [])
    ]
    this._lines.forEach((line, index) => (line.text = lines[index] ?? ''))
  }
}
