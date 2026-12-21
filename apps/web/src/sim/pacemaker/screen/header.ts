/**
 * 上の帯: モード・心拍・時計・患者・速さ・ペーパースピード・フリーズ・一時停止・(共有)・緊急 VVI。
 * 速さは患者の右に置く(2026-12-20 オーナー指示)
 */
import { Container, type Text } from 'pixi.js'
import { formatClock } from '../format'
import { modeLabel, pacesChamber, type View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { Dropdown } from './dropdown'
import { PatientButton } from './patientButton'
import { BASE_PAPER_SPEED, PAPER_SPEEDS, VIRTUAL_SPEEDS } from './speeds'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeLabel } from './widgets'

const _SPEEDS = [1, 2, 4] as const

export class Header extends Container {
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _clock: Text
  private readonly _freeze: Button
  private readonly _patient: PatientButton
  private readonly _t: Translate
  private _togglePause: () => void = () => {}
  private _syncSpeed: (value: number) => void = () => {}
  /** ペーパースピードのドロップダウン(actions.setPaperSpeed があるとき) */
  private readonly _paper: Dropdown<number> | null = null

  /**
   * virtual(バーチャルペースメーカプログラマ)では、速さを ×1/4・×1/2・×1・×2 のドロップダウンにする(2026-12-20 オーナー指示)。
   * ペーパースピードは、actions.setPaperSpeed があれば置く(バーチャルと症例の練習。2026-12-20 オーナー決定)。
   * 共有のボタンは、actions.share があれば置く(バーチャルペースメーカプログラマだけ)
   */
  constructor(t: Translate, actions: ScreenActions, onFreeze: () => void, virtual = false) {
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
    // 患者(押すと、顔と安静・歩行・速歩のダイアログ。レート応答の確かめに使う)
    this._patient = new PatientButton(t, () => actions.openPatient())
    this._patient.position.set(478, 10)

    this._freeze = new Button({ width: 96, height: 36, text: t('フリーズ'), onRelease: onFreeze })

    let paused = false
    let speed = 1
    const speedButtons = (virtual ? [] : _SPEEDS).map(value => {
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
      width: 92,
      height: 36,
      text: t('一時停止'),
      onRelease: () => this._togglePause()
    })
    const speedDropdown = virtual
      ? new Dropdown<number>({
          width: 80,
          height: 36,
          options: VIRTUAL_SPEEDS,
          value: 1,
          fontSize: 14,
          onChange: value => {
            speed = value
            paused = false
            apply()
          }
        })
      : null
    const render = () => {
      pause.setText(paused ? t('再開') : t('一時停止'))
      pause.setActive(paused)
      for (const item of speedButtons) item.button.setActive(!paused && item.value === speed)
      speedDropdown?.setValue(speed)
    }
    const apply = () => {
      actions.setSpeed(paused ? 0 : speed)
      render()
    }
    // 画面の外(縦画面の帯)で変えた速さを、ボタンの見た目にだけ映す
    this._syncSpeed = value => {
      paused = value === 0
      if (value > 0) speed = value
      render()
    }
    this._togglePause = () => {
      paused = !paused
      apply()
    }
    // 患者の右から、速さ・ペーパースピード・フリーズ・一時停止・共有の順に並べる
    let x = this._patient.x + this._patient.width + 10
    speedButtons.forEach((item, index) => item.button.position.set(x + index * 56, 10))
    speedButtons[0]?.button.setActive(true)
    if (speedButtons.length > 0) x += speedButtons.length * 56 + 4
    if (speedDropdown) {
      speedDropdown.position.set(x, 10)
      x += 80 + 8
    }
    if (actions.setPaperSpeed) {
      this._paper = new Dropdown<number>({
        width: 92,
        height: 36,
        options: PAPER_SPEEDS,
        value: BASE_PAPER_SPEED,
        fontSize: 13,
        listWidth: 132,
        onChange: value => actions.setPaperSpeed?.(value),
        footer: actions.openScreenScale
          ? { label: t('縮尺を合わせる'), onSelect: () => actions.openScreenScale?.() }
          : undefined
      })
      this._paper.position.set(x, 10)
      x += 92 + 10
    }
    this._freeze.position.set(x, 10)
    x += 96 + 8
    pause.position.set(x, 10)
    x += 92 + 8
    const share = actions.share
      ? new Button({
          width: 56,
          height: 36,
          text: t('共有'),
          fontSize: 14,
          onRelease: () => actions.share?.()
        })
      : null
    share?.position.set(x, 10)

    // 緊急 VVI は、どの状態からも押せる場所に置く(インテロゲートの前でも押せる)
    const emergency = actions.emergency
      ? new Button({
          width: 126,
          height: 36,
          text: t('緊急 VVI'),
          variant: 'danger',
          onRelease: () => actions.emergency?.()
        })
      : null
    emergency?.position.set(SCREEN.width - LAYOUT.pad - 126, 10)

    this.addChild(this._mode, rateTitle, this._rate, this._clock, this._patient)
    this.addChild(this._freeze, pause)
    if (emergency) this.addChild(emergency)
    if (share) this.addChild(share)
    // PixiJS の addChild は、引数が無いと落ちる(バーチャルペースメーカプログラマでは速さのボタンが無い)
    if (speedButtons.length > 0) this.addChild(...speedButtons.map(item => item.button))
    if (speedDropdown) this.addChild(speedDropdown)
    if (this._paper) this.addChild(this._paper)
  }

  /** 画面の外で変えたペーパースピードを、ドロップダウンに映す */
  syncPaperSpeed(mmPerSecond: number): void {
    this._paper?.setValue(mmPerSecond)
  }

  togglePause(): void {
    this._togglePause()
  }

  /** 速さ(0 は一時停止)をボタンに映す。コアへは送らない */
  syncSpeed(value: number): void {
    this._syncSpeed(value)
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
    this._patient.setActivity(view.activity)
  }
}

/** 心拍の間隔を数える部屋。心室を刺激しないモード(AAI・AOO)では心室のマーカーが出ないので、心房 */
export function intervalChamber(view: View): 'a' | 'v' {
  return pacesChamber(view.output.mode, 'v') ? 'v' : 'a'
}
