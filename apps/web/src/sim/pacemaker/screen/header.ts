/** 上の帯: モード・心拍・時計・フリーズ・一時停止・速さ・緊急 VVI */
import { Container, type Text } from 'pixi.js'
import { formatClock } from '../format'
import { modeLabel, pacesChamber, type View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { Tabs } from './tabs'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeLabel } from './widgets'

const _SPEEDS = [1, 2, 4] as const

export class Header extends Container {
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _clock: Text
  private readonly _freeze: Button
  private readonly _t: Translate
  private _togglePause: () => void = () => {}

  constructor(t: Translate, actions: ScreenActions, onFreeze: () => void) {
    super()
    this._t = t
    this._mode = makeLabel('', 22, THEME.text, true)
    this._mode.position.set(20, 15)
    const rateTitle = makeLabel(t('心拍'), 12, THEME.dim)
    rateTitle.position.set(236, 21)
    this._rate = makeLabel('', 20, THEME.ecg, true)
    this._rate.position.set(270, 15)
    this._clock = makeLabel('0:00', 15, THEME.dim)
    this._clock.position.set(430, 20)
    // 患者の活動(レート応答の確かめに使う)
    const activityTitle = makeLabel(t('活動'), 12, THEME.dim)
    activityTitle.position.set(484, 21)
    const activity = new Tabs([t('安静'), t('歩行'), t('速歩')], 62, level =>
      actions.setActivity(level)
    )
    activity.position.set(518, 10)

    this._freeze = new Button({ width: 112, height: 36, text: t('フリーズ'), onRelease: onFreeze })
    this._freeze.position.set(722, 10)

    let paused = false
    let speed = 1
    const speedButtons = _SPEEDS.map(value => {
      const button = new Button({
        width: 50,
        height: 36,
        text: `×${value}`,
        onRelease: () => {
          speed = value
          paused = false
          apply()
        }
      })
      return { value, button }
    })
    const pause = new Button({
      width: 104,
      height: 36,
      text: t('一時停止'),
      onRelease: () => this._togglePause()
    })
    const apply = () => {
      actions.setSpeed(paused ? 0 : speed)
      pause.setText(paused ? t('再開') : t('一時停止'))
      pause.setActive(paused)
      for (const item of speedButtons) item.button.setActive(!paused && item.value === speed)
    }
    this._togglePause = () => {
      paused = !paused
      apply()
    }
    pause.position.set(846, 10)
    speedButtons.forEach((item, index) => item.button.position.set(958 + index * 56, 10))
    speedButtons[0]?.button.setActive(true)

    // 緊急 VVI は、どの状態からも押せる場所に置く(インテロゲートの前でも押せる)
    const emergency = new Button({
      width: 126,
      height: 36,
      text: t('緊急 VVI'),
      variant: 'danger',
      onRelease: () => actions.emergency()
    })
    emergency.position.set(SCREEN.width - LAYOUT.pad - 126, 10)

    this.addChild(this._mode, rateTitle, this._rate, this._clock, activityTitle, activity)
    this.addChild(this._freeze, pause, emergency)
    this.addChild(...speedButtons.map(item => item.button))
  }

  togglePause(): void {
    this._togglePause()
  }

  setFrozen(frozen: boolean): void {
    this._freeze.setText(frozen ? this._t('フリーズ解除') : this._t('フリーズ'))
    this._freeze.setActive(frozen)
  }

  /**
   * `connected` はインテロゲートが済んだか。済む前は、機器のモードも刺激と感知の間隔も分からない。
   * 心拍は、マーカー(刺激と感知)の間隔から出す。刺激が捕捉したかどうかは反映しない
   */
  update(view: View, connected: boolean, intervalMs: number | null): void {
    const perMinute = (value: number) => this._t('{value} /分', { value })
    const temporary = view.test !== null || view.sensing !== null
    const mode = modeLabel(view.output.mode, view.output.rate_response)
    const switched = view.output.mode_switched ? ' ⇄' : ''
    this._mode.text = connected ? `${mode}${switched}  ${perMinute(view.output.rate_bpm)}` : '—'
    this._mode.style.fill = temporary || view.output.mode_switched ? THEME.warn : THEME.text
    const interval = connected ? intervalMs : null
    this._rate.text = interval ? `${perMinute(Math.round(60_000 / interval))}  ${interval} ms` : '—'
    this._clock.text = formatClock(view.tick)
  }
}

/** 心拍の間隔を数える部屋。心室を刺激しないモード(AAI・AOO)では心室のマーカーが出ないので、心房 */
export function intervalChamber(view: View): 'a' | 'v' {
  return pacesChamber(view.output.mode, 'v') ? 'v' : 'a'
}
