/** 閾値テストの画面のまん中のカード: テストの条件(テストの間のモード・出力の下げ方)と、段の帯 */
import { Container, type Text } from 'pixi.js'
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
import { Ladder } from './ladder'
import { THEME } from './theme'
import { makeCard, makeLabel } from './widgets'
import { Stepper } from './stepper'
import { Tabs } from './tabs'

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
  private readonly _ladder: Ladder
  private readonly _ladderValue: Text
  private readonly _hasALead: boolean
  private readonly _t: Translate
  private _chamber: Chamber = 'v'
  private readonly _conditionsTitle: boolean
  /** テストの間のモード(`_modes()` の中の位置) */
  private _modeIndex = 0
  private _permanent: Settings

  constructor(
    width: number,
    height: number,
    view: View,
    t: Translate,
    /** テストの条件が変わった */
    onChange: () => void,
    onStepChange: (step: number) => void,
    /** 条件の並べ方の列の数(横画面は 3。縦画面は 2 にして、高さは heightFor で測る) */
    columns = 3,
    /** 題を「テストの条件」にする(縦画面。部屋とテストの名前は上の段に出す) */
    conditionsTitle = false
  ) {
    super()
    this._t = t
    this._conditionsTitle = conditionsTitle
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
      item.position.set(
        20 + (index % columns) * _COLUMN,
        _TOP + 48 + Math.floor(index / columns) * 70
      )
    )
    // 段の帯は、条件の最後の行の下に置く
    const ladderTop = _TOP + 52 + Math.ceil(grid.length / columns) * 70

    const ladderTitle = makeLabel(t('テストの段'), 12, THEME.dim)
    ladderTitle.position.set(20, ladderTop)
    this._ladderValue = makeLabel('', 13, THEME.warn, true)
    this._ladderValue.anchor.set(1, 0)
    this._ladderValue.position.set(width - 20, ladderTop - 1)
    this.addChild(makeCard(width, height), this._title, modeLabel, this._modeTabs, ...grid)
    this._ladder = new Ladder(width - 40)
    this._ladder.position.set(20, ladderTop + 20)
    this.addChild(ladderTitle, this._ladderValue, this._ladder)
    this.setChamber('v')
    this.update(view)
  }

  /** 列の数に合わせたカードの高さ(縦画面で使う) */
  static heightFor(columns: number): number {
    return _TOP + 52 + Math.ceil(6 / columns) * 70 + 20 + 26 + 20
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
    this._title.text = this._conditionsTitle
      ? this._t('テストの条件')
      : chamber === 'a'
        ? this._t('心房の閾値テスト')
        : this._t('心室の閾値テスト')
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
    this._ladder.forget()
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

  private _drawLadder(current: number | null): void {
    this._ladder.draw(this._start.value, this._step.value, current)
  }
}
