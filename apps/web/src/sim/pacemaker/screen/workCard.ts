/** 閾値テストの画面のまん中のカード: テストの条件(テストの間のモード・出力の下げ方)と、段の帯 */
import { Container, Graphics, type Text } from 'pixi.js'
import { formatPulseWidth, formatVolts } from '../format'
import {
  isDual,
  SINGLE_CHAMBER_MODES,
  TEST_MODES,
  type Chamber,
  type Mode,
  type Settings,
  type TestParams,
  type View
} from '../types'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeCard, makeLabel, Stepper, Tabs } from './widgets'

type Range = readonly [min: number, max: number, step: number]

const _STEPPER = 188
const _COLUMN = 208
const _TOP = 66
const _millis = (value: number) => `${value} ms`

export class WorkCard extends Container {
  private readonly _title: Text
  private readonly _modeTabs: Tabs
  private readonly _start: Stepper
  private readonly _step: Stepper
  private readonly _beats: Stepper
  private readonly _rate: Stepper
  private readonly _pulseWidth: Stepper
  private readonly _avDelay: Stepper
  private readonly _ladder = new Graphics()
  private readonly _ladderValue: Text
  private readonly _width: number
  private readonly _hasALead: boolean
  private readonly _t: Translate
  private _chamber: Chamber = 'v'
  /** テストの間のモード(`_modes()` の中の位置) */
  private _modeIndex = 0
  private _permanent: Settings
  /** 最後に離した段(条件を変えるまで、帯に枠で残す) */
  private _stoppedAt: number | null = null

  constructor(
    width: number,
    height: number,
    view: View,
    t: Translate,
    /** テストの条件が変わった */
    onChange: () => void,
    onStepChange: (step: number) => void
  ) {
    super()
    this._width = width
    this._t = t
    this._permanent = view.permanent
    this._hasALead = view.has_a_lead
    const perMinute = (value: number) => t('{value} /分', { value })
    const stepper = (
      title: string,
      value: number,
      range: Range,
      format: (value: number) => string,
      onStep: (value: number) => void = () => {}
    ) =>
      new Stepper({
        title,
        width: _STEPPER,
        value,
        min: range[0],
        max: range[1],
        step: range[2],
        format,
        onChange: onStep
      })

    this._title = makeLabel('', 17, THEME.text, true)
    this._title.position.set(20, 20)

    // テストの間のモード。測る部屋を刺激するモードだけを並べる
    const modeLabel = makeLabel(t('テストのモード'), 12, THEME.dim)
    modeLabel.position.set(20, _TOP + 10)
    this._modeTabs = new Tabs([...this._modes()], 64, index => {
      this._modeIndex = index
      this._syncMode()
      onChange()
    })
    this._modeTabs.position.set(120, _TOP)

    this._start = stepper(t('開始の出力'), 250, [25, 750, 25], formatVolts, () => this._clear())
    this._step = stepper(t('下げ幅'), 25, [5, 50, 5], formatVolts, value => {
      this._clear()
      onStepChange(value)
    })
    this._beats = stepper(t('1 段の拍数'), 2, [1, 10, 1], String)
    this._rate = stepper(t('テストのレート'), 80, [30, 150, 5], perMinute)
    this._pulseWidth = stepper(
      t('パルス幅'),
      view.permanent.v_pulse_width_us,
      [100, 1500, 100],
      formatPulseWidth
    )
    this._avDelay = stepper(
      t('房室遅延'),
      Math.min(view.permanent.av_delay_ms, 120),
      [30, 350, 10],
      _millis
    )
    const grid = [this._start, this._step, this._beats, this._rate, this._pulseWidth, this._avDelay]
    grid.forEach((item, index) =>
      item.position.set(20 + (index % 3) * _COLUMN, _TOP + 48 + Math.floor(index / 3) * 70)
    )

    const ladderTitle = makeLabel(t('テストの段'), 12, THEME.dim)
    ladderTitle.position.set(20, _TOP + 192)
    this._ladderValue = makeLabel('', 13, THEME.warn, true)
    this._ladderValue.anchor.set(1, 0)
    this._ladderValue.position.set(width - 20, _TOP + 191)
    this.addChild(makeCard(width, height), this._title, modeLabel, this._modeTabs, ...grid)
    this.addChild(ladderTitle, this._ladderValue, this._ladder)
    this.setChamber('v')
    this.update(view)
  }

  /** いまの部屋のテストに使えるモード。心房リードが無ければ、心室だけのモード */
  private _modes(): readonly Mode[] {
    return this._hasALead ? TEST_MODES[this._chamber] : SINGLE_CHAMBER_MODES
  }

  private _mode(): Mode {
    return this._modes()[this._modeIndex] ?? 'VVI'
  }

  /** 測る部屋を決める(ホームの画面から入るとき)。モードは、恒久のモードが使えればそれにする */
  setChamber(chamber: Chamber): void {
    this._chamber = chamber
    this._modeIndex = Math.max(0, this._modes().indexOf(this._permanent.mode))
    this._pulseWidth.setValue(this._permanent[`${chamber}_pulse_width_us`])
    this._title.text = chamber === 'a' ? this._t('心房の閾値テスト') : this._t('心室の閾値テスト')
    this._syncMode()
    this._clear()
  }

  /** モードの選択肢を出し直す */
  private _syncMode(): void {
    this._modes().forEach((mode, index) => this._modeTabs.setLabel(index, mode))
    this._modeTabs.select(this._modeIndex)
    this._avDelay.setEnabled(isDual(this._mode()))
  }

  /** 離した段の跡を消す */
  private _clear(): void {
    this._stoppedAt = null
    this._drawLadder(null)
  }

  testParams(): TestParams {
    return {
      chamber: this._chamber,
      mode: this._mode(),
      rate_bpm: this._rate.value,
      av_delay_ms: this._avDelay.value,
      start_amplitude_cv: this._start.value,
      pulse_width_us: this._pulseWidth.value,
      step_cv: this._step.value,
      beats_per_step: this._beats.value
    }
  }

  update(view: View): void {
    const test = view.test
    this._permanent = view.permanent
    if (test) this._stoppedAt = test.amplitude_cv
    for (const item of [this._start, this._step, this._beats, this._rate, this._pulseWidth]) {
      item.setEnabled(!test)
    }
    this._avDelay.setEnabled(!test && isDual(this._mode()))
    this._modeTabs.setEnabled(!test)
    this._ladderValue.text = test
      ? `${formatVolts(test.amplitude_cv)}  ·  ${test.paces_in_step} / ${test.params.beats_per_step}`
      : ''
    this._drawLadder(test?.amplitude_cv ?? null)
  }

  /** 開始の出力から 0 に向かって、段を左から並べる */
  private _drawLadder(current: number | null): void {
    const g = this._ladder.clear()
    const start = this._start.value
    const step = this._step.value
    const count = Math.ceil(start / step)
    const cell = (this._width - 40) / count
    for (let i = 0; i < count; i++) {
      const amplitude = start - i * step
      const active = current !== null && amplitude === current
      const passed = current !== null && amplitude > current
      const x = 20 + i * cell + 1
      const width = Math.max(1, cell - 2)
      const radius = Math.min(6, cell / 3)
      g.roundRect(x, _TOP + 212, width, 26, radius).fill({
        color: active || passed ? THEME.warn : THEME.cardRaised,
        alpha: passed ? 0.35 : 1
      })
      if (current === null && this._stoppedAt === amplitude) {
        g.roundRect(x, _TOP + 212, width, 26, radius).stroke({ width: 2, color: THEME.warn })
      }
    }
  }
}
