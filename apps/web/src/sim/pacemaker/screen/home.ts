/**
 * ホームの画面(インテロゲートの後)。機器が覚えている記録を出す。
 * 左: リードの測定値と、閾値・波高のテストへの入口(homeLeads.ts)
 * 中: イベント(homeEvents.ts)
 * 右: いまの設定・所見の記録・設定の変更・終了
 */
import { Container, type Text } from 'pixi.js'
import { formatPulseWidth, formatVolts } from '../format'
import type { DeviceHistory } from '../scenarioDoc'
import { isDual, modeLabel, type Chamber, type View } from '../types'
import type { Translate } from './actions'
import { buildEventsCard } from './homeEvents'
import { LeadsCard, type LeadsActions } from './homeLeads'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

export interface HomeActions extends LeadsActions {
  openParams(): void
  openRhythm(): void
  finish(): void
}

export class HomeView extends Container {
  private readonly _t: Translate
  private readonly _leads: LeadsCard
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _lines: Text[]
  private readonly _rhythm: Text

  constructor(view: View, history: DeviceHistory | null, t: Translate, actions: HomeActions) {
    super()
    this._t = t
    const { pad, cards } = LAYOUT
    const [leadsWidth, eventsWidth] = [520, 436]
    const width = SCREEN.width - pad * 4 - leadsWidth - eventsWidth
    this._leads = new LeadsCard(leadsWidth, cards.height, view, history, t, actions)
    const events = buildEventsCard(eventsWidth, cards.height, history, t)
    events.x = leadsWidth + pad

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
    this._rhythm = makeLabel('', 13, THEME.dim)
    this._rhythm.position.set(20, 160)
    const button = (text: string, index: number, onRelease: () => void) => {
      const item = new Button({ width: width - 24, height: 40, text, onRelease })
      item.position.set(12, cards.height - 152 + index * 48)
      return item
    }
    settings.addChild(
      makeCard(width, cards.height),
      title,
      this._mode,
      this._rate,
      ...this._lines,
      this._rhythm
    )
    settings.addChild(
      button(t('所見を記録'), 0, () => actions.openRhythm()),
      button(t('設定を変える'), 1, () => actions.openParams()),
      button(t('終了して結果を見る'), 2, () => actions.finish())
    )
    this.addChild(this._leads, events, settings)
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
    this._rhythm.text = view.reported_rhythm ? t('所見: 記録済み') : t('所見: 未記録')
    this._rhythm.style.fill = view.reported_rhythm ? THEME.accentText : THEME.faint
  }
}
