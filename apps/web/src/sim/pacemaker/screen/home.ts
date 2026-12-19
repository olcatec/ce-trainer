/**
 * ホームの画面(インテロゲートの後)。機器が覚えている記録を出す。
 * 左: リードの測定値と、閾値・波高のテストへの入口(homeLeads.ts)
 * 中: 電池(homeBattery.ts)とイベント(homeEvents.ts。エピソードを押すと一覧と保存波形へ)
 * 右: いまの設定・設定の変更・チェックを終える(所見は終えた後に HTML のページで選ぶ)
 */
import { Container, type Text } from 'pixi.js'
import { formatPulseWidth, formatVolts } from '../format'
import type { DeviceHistory } from '../scenarioDoc'
import { isDual, modeLabel, type Chamber, type View } from '../types'
import type { MessageKey } from '@/i18n'
import type { Translate } from './actions'
import { buildBatteryCard } from './homeBattery'
import { buildEventsCard } from './homeEvents'
import { LeadsCard, type LeadsActions } from './homeLeads'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

export interface HomeActions extends LeadsActions {
  openParams(): void
  /** エピソードの一覧と保存波形を、index 番目を選んで開く */
  openEpisodes(index: number): void
  finish(): void
  finishLabel?: MessageKey
}

export class HomeView extends Container {
  private readonly _t: Translate
  private readonly _leads: LeadsCard
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _lines: Text[]

  constructor(view: View, history: DeviceHistory | null, t: Translate, actions: HomeActions) {
    super()
    this._t = t
    const { pad } = LAYOUT
    // ホームは波形を少し低くして、カードを高くする(LAYOUT.home)
    const cards = { height: LAYOUT.home.height }
    const [leadsWidth, eventsWidth, batteryHeight] = [520, 436, 136]
    const width = SCREEN.width - pad * 4 - leadsWidth - eventsWidth
    this._leads = new LeadsCard(leadsWidth, cards.height, view, history, t, actions)
    const battery = buildBatteryCard(eventsWidth, batteryHeight, history?.battery ?? null, t)
    battery.x = leadsWidth + pad
    const events = buildEventsCard(
      eventsWidth,
      cards.height - batteryHeight - pad,
      history,
      t,
      index => actions.openEpisodes(index)
    )
    events.position.set(leadsWidth + pad, batteryHeight + pad)

    const settings = new Container()
    settings.x = leadsWidth + eventsWidth + pad * 2
    const title = makeLabel(t('いまの設定'), 13, THEME.dim)
    title.position.set(20, 16)
    this._mode = makeLabel('', 32, THEME.text, true)
    this._mode.position.set(18, 32)
    this._rate = makeLabel('', 17, THEME.text, true)
    this._rate.position.set(118, 42)
    this._lines = [0, 1, 2, 3].map(index => {
      const line = makeLabel('', 13, THEME.dim)
      line.position.set(20, 78 + index * 20)
      return line
    })
    const settingsButton = new Button({
      width: width - 24,
      height: 40,
      text: t('設定を変える'),
      onRelease: () => actions.openParams()
    })
    settingsButton.position.set(12, cards.height - 116)
    // チェックを終えるは、目立たせる(色を付けて少し高く)
    const finishButton = new Button({
      width: width - 24,
      height: 48,
      text: t(actions.finishLabel ?? 'チェックを終える'),
      variant: 'primary',
      fontSize: 16,
      onRelease: () => actions.finish()
    })
    finishButton.position.set(12, cards.height - 64)
    settings.addChild(makeCard(width, cards.height), title, this._mode, this._rate, ...this._lines)
    settings.addChild(settingsButton, finishButton)
    this.addChild(this._leads, battery, events, settings)
    this.update(view)
  }

  update(view: View): void {
    const t = this._t
    const s = view.permanent
    this._leads.update(view)
    this._mode.text = modeLabel(s.mode, s.rate_response)
    this._rate.text = t('{value} /分', { value: s.lower_rate_bpm })
    const output = (chamber: Chamber) =>
      `${formatVolts(s[`${chamber}_amplitude_cv`])} / ${formatPulseWidth(s[`${chamber}_pulse_width_us`])}`
    const lines = [
      ...(view.has_a_lead ? [`${t('心房')}  ${output('a')}`] : []),
      `${t('心室')}  ${output('v')}`,
      ...(isDual(s.mode) ? [t('房室遅延 {value} ms', { value: s.av_delay_ms })] : []),
      ...(s.vp_min === 'av_search'
        ? [t('心室ペーシング抑制: AV 延長サーチ')]
        : s.vp_min === 'atrial_priority'
          ? [t('心室ペーシング抑制: 心房優先')]
          : [])
    ]
    this._lines.forEach((line, index) => (line.text = lines[index] ?? ''))
  }
}
