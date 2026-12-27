/**
 * 波高(感度)テストの画面。ホームの「波高を測る」から開く(左に「いまの設定」のカードが並ぶ)。
 * 低いレートの一時設定にして自己の拍を出し、決まった数の拍を測ると自動で終わる。
 * stacked を渡すと、条件のカードの下に開始と結果のカードを積む(バーチャルペースメーカプログラマの縦画面)
 */
import { Container, type Text } from 'pixi.js'
import { formatMillivolts } from '../format'
import {
  isDual,
  SENSING_MODES,
  type Chamber,
  type Mode,
  type SensingParams,
  type View
} from '../types'
import type { ScreenActions, Translate } from './actions'
import { Stepper } from './stepper'
import { Tabs } from './tabs'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

/** コアが自動で終える拍の数(engine/sensing.rs の SENSING_BEATS) */
const _BEATS = 3
const _SIDE = 300
/** 積んだとき: 条件のカードと、開始・結果のカードの高さ */
const _STACKED_MAIN = 220
const _STACKED_SIDE = 196

/** 縦画面の並べ方(幅と、カードを縦に積むこと) */
export interface SensingStacked {
  width: number
}

export class SensingView extends Container {
  private readonly _title: Text
  private readonly _modeTabs: Tabs
  private readonly _rate: Stepper
  private readonly _avDelay: Stepper
  private readonly _toggle: Button
  private readonly _back: Button | null
  private readonly _progress: Text
  private readonly _result: Text
  private readonly _t: Translate
  private readonly _hasALead: boolean
  private _chamber: Chamber = 'v'
  private readonly _stacked: boolean
  private _modeIndex = 0
  private _running = false
  /** 走っている間に見た、測った拍の数 */
  private _beats = 0

  /** 積んだときの高さ */
  static stackedHeight(): number {
    return _STACKED_MAIN + LAYOUT.pad + _STACKED_SIDE
  }

  constructor(
    view: View,
    t: Translate,
    actions: Pick<ScreenActions, 'startSensing' | 'stopSensing'>,
    /** null なら「ホームへ戻る」を出さない */
    onBack: (() => void) | null,
    stacked: SensingStacked | null = null
  ) {
    super()
    this._t = t
    this._stacked = stacked !== null
    this._hasALead = view.has_a_lead
    const { pad, cards } = LAYOUT
    const width = stacked ? stacked.width : SCREEN.width - pad * 3 - cards.left
    const mainWidth = stacked ? width : width - _SIDE - pad
    const sideWidth = stacked ? width : _SIDE
    const main = new Container()
    this._title = makeLabel('', 17, THEME.text, true)
    this._title.position.set(20, 20)
    const note = makeLabel(
      t('低いレートの一時設定にして、自己の拍を {beats} 拍測ると自動で終わります。', {
        beats: _BEATS
      }),
      13,
      THEME.dim
    )
    note.style.wordWrap = true
    note.style.breakWords = true
    note.style.wordWrapWidth = mainWidth - 40
    note.position.set(20, 50)
    const modeLabel = makeLabel(t('テストのモード'), 12, THEME.dim)
    modeLabel.position.set(20, 96)
    // 心房リードが無ければ、モードは VVI だけで、房室遅延も使わない
    const singleMode = makeLabel('VVI', 16, THEME.text, true)
    singleMode.position.set(120, 93)
    singleMode.visible = !view.has_a_lead
    this._modeTabs = new Tabs(['VVI', 'DDD'], 64, index => {
      this._modeIndex = index
      this._avDelay.setEnabled(isDual(this._mode()))
    })
    this._modeTabs.position.set(120, 86)
    const perMinute = (value: number) => t('{value} /分', { value })
    this._rate = new Stepper({
      title: t('テストのレート'),
      width: 188,
      value: 30,
      min: 30,
      max: 90,
      step: 5,
      format: perMinute
    })
    this._rate.position.set(20, 140)
    this._avDelay = new Stepper({
      title: t('房室遅延'),
      width: 188,
      value: 300,
      min: 30,
      max: 350,
      step: 10,
      format: value => `${value} ms`
    })
    this._avDelay.position.set(228, 140)
    this._avDelay.visible = view.has_a_lead
    main.addChild(
      makeCard(mainWidth, stacked ? _STACKED_MAIN : cards.height),
      this._title,
      note,
      modeLabel,
      singleMode,
      this._modeTabs
    )
    main.addChild(this._rate, this._avDelay)

    const side = new Container()
    if (stacked) side.y = _STACKED_MAIN + pad
    else side.x = width - _SIDE
    this._toggle = new Button({
      width: sideWidth - 24,
      height: 72,
      text: '',
      variant: 'primary',
      fontSize: 19,
      onRelease: () => (this._running ? actions.stopSensing() : actions.startSensing(this.params()))
    })
    this._toggle.position.set(12, 12)
    this._progress = makeLabel('', 13, THEME.dim)
    this._progress.position.set(20, 100)
    const resultTitle = makeLabel(t('測定した波高'), 12, THEME.dim)
    resultTitle.position.set(20, 134)
    this._result = makeLabel('', 30, THEME.text, true)
    this._result.position.set(20, 152)
    this._back = onBack
      ? new Button({
          width: sideWidth - 24,
          height: 44,
          text: t('ホームへ戻る'),
          onRelease: onBack
        })
      : null
    this._back?.position.set(12, cards.height - 56)
    side.addChild(
      makeCard(sideWidth, stacked ? _STACKED_SIDE : cards.height),
      this._toggle,
      this._progress,
      resultTitle,
      this._result
    )
    if (this._back) side.addChild(this._back)
    this.addChild(main, side)
    this.setChamber('v')
    this.update(view)
  }

  private _modes(): readonly Mode[] {
    return this._hasALead ? SENSING_MODES[this._chamber] : ['VVI']
  }

  private _mode(): Mode {
    return this._modes()[this._modeIndex] ?? 'VVI'
  }

  /** 測る部屋を決める(ホームの画面から入るとき) */
  setChamber(chamber: Chamber): void {
    this._chamber = chamber
    this._modeIndex = 0
    this._modes().forEach((mode, index) => this._modeTabs.setLabel(index, mode))
    this._modeTabs.select(0)
    this._modeTabs.visible = this._modes().length > 1
    this._avDelay.setEnabled(false)
    // 積んだとき(縦画面)は、部屋とテストの名前を上の段に出すので、ここは条件の題にする
    this._title.text = this._stacked
      ? this._t('テストの条件')
      : chamber === 'a'
        ? this._t('心房の波高テスト')
        : this._t('心室の波高テスト')
  }

  params(): SensingParams {
    return {
      chamber: this._chamber,
      mode: this._mode(),
      rate_bpm: this._rate.value,
      av_delay_ms: this._avDelay.value
    }
  }

  update(view: View): void {
    const running = view.sensing !== null
    if (view.sensing) this._beats = view.sensing.beats
    const justStopped = this._running && !running
    this._running = running
    this._toggle.setText(running ? this._t('テストを止める') : this._t('テスト開始'))
    this._toggle.setActive(running)
    this._modeTabs.setEnabled(!running)
    this._rate.setEnabled(!running)
    this._avDelay.setEnabled(!running && isDual(this._mode()))
    this._back?.setEnabled(!running)
    const measured = view[`measured_${this._chamber}_uv`]
    if (running) {
      this._progress.text = this._t('測定中 {beats} / {total} 拍', {
        beats: this._beats,
        total: _BEATS
      })
    } else if (justStopped && this._beats === 0) {
      this._progress.text = this._t('自己の拍が出ませんでした')
    } else if (justStopped) {
      this._progress.text = this._t('測定が終わり、恒久の設定に戻りました')
    }
    this._result.text = measured === null ? '—' : formatMillivolts(measured)
    this._result.style.fill = measured === null ? THEME.faint : THEME.warn
  }
}
