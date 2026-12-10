/** 閾値テストの画面の左右のカード: いまの設定と測定値(左)と、テストの実行・閾値の保存(右) */
import { Container, Graphics, type Text } from 'pixi.js'
import { clamp, formatPulseWidth, formatVolts } from '../format'
import { isDual, pacesChamber, type Chamber, type TestParams, type View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { THEME } from './theme'
import { Button, makeCard, makeLabel, Stepper } from './widgets'

const _CHAMBERS: readonly Chamber[] = ['a', 'v']

/** いま実際に働いているモード・出力と、部屋ごとの測定値の表 */
export class OutputCard extends Container {
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _av: Text
  private readonly _pill = new Graphics()
  private readonly _pillText: Text
  /** 表の値。行ごとに [心房, 心室] */
  private readonly _cells: Record<
    'amplitude' | 'width' | 'impedance' | 'reported' | 'ratio',
    Text[]
  >
  private readonly _t: Translate

  constructor(width: number, height: number, view: View, t: Translate) {
    super()
    this._t = t
    const title = makeLabel(t('いまの設定'), 13, THEME.dim)
    title.position.set(20, 16)
    this._mode = makeLabel('', 38, THEME.text, true)
    this._mode.position.set(18, 32)
    this._rate = makeLabel('', 20, THEME.text, true)
    this._rate.position.set(132, 40)
    this._av = makeLabel('', 13, THEME.dim)
    this._av.position.set(132, 66)
    this._pillText = makeLabel('', 12, THEME.text, true)
    this._pillText.position.set(32, 100)
    this.addChild(
      makeCard(width, height),
      title,
      this._mode,
      this._rate,
      this._av,
      this._pill,
      this._pillText
    )

    // 部屋ごとの列。心房リードが無ければ心房の列は出さない
    const columns = [width - 112, width - 20]
    _CHAMBERS.forEach((chamber, index) => {
      if (chamber === 'a' && !view.has_a_lead) return
      const head = makeLabel(chamber === 'a' ? t('心房') : t('心室'), 12, THEME.dim, true)
      head.anchor.set(1, 0)
      head.position.set(columns[index] ?? 0, 138)
      this.addChild(head)
    })
    const row = (label: string, y: number): Text[] => {
      const name = makeLabel(label, 13, THEME.dim)
      name.position.set(20, y + 2)
      this.addChild(name)
      return columns.map((x, index) => {
        const value = makeLabel('', 16, THEME.text, true)
        value.anchor.set(1, 0)
        value.position.set(x, y)
        value.visible = index === 1 || view.has_a_lead
        this.addChild(value)
        return value
      })
    }
    this._cells = {
      amplitude: row(t('出力'), 162),
      width: row(t('パルス幅'), 194),
      impedance: row(t('リード抵抗'), 226),
      reported: row(t('閾値(保存)'), 258),
      ratio: row(t('出力 ÷ 閾値'), 290)
    }
    this.update(view)
  }

  update(view: View): void {
    const { output, permanent, test } = view
    const color = test ? THEME.warn : THEME.accentText
    this._mode.text = output.mode
    this._mode.style.fill = test ? THEME.warn : THEME.text
    this._rate.text = this._t('{value} /分', { value: output.rate_bpm })
    this._av.text = isDual(output.mode)
      ? this._t('房室遅延 {value} ms', { value: output.av_delay_ms })
      : ''
    this._pillText.text = test ? this._t('一時設定(テスト中)') : this._t('恒久の設定で作動中')
    this._pillText.style.fill = color
    this._pill
      .clear()
      .roundRect(20, 94, this._pillText.width + 24, 28, 14)
      .fill({ color, alpha: 0.14 })
      .stroke({ width: 1, color, alpha: 0.6 })

    _CHAMBERS.forEach((chamber, index) => {
      const set = (key: keyof OutputCard['_cells'], text: string, fill: number = THEME.text) => {
        const cell = this._cells[key][index]
        if (!cell) return
        cell.text = text
        cell.style.fill = fill
      }
      const tested = test?.params.chamber === chamber
      // そのモードで刺激しない部屋は、出力を薄く出す
      const paced = pacesChamber(output.mode, chamber)
      const live = tested ? THEME.warn : paced ? THEME.text : THEME.faint
      set('amplitude', formatVolts(output[`${chamber}_amplitude_cv`]), live)
      set('width', formatPulseWidth(output[`${chamber}_pulse_width_us`]), live)
      const impedance = view[`${chamber}_impedance_ohm`]
      set('impedance', impedance === null ? '—' : `${impedance} Ω`)
      const reported = view[`reported_${chamber}_threshold_cv`]
      set(
        'reported',
        reported === null ? this._t('未保存') : formatVolts(reported),
        reported === null ? THEME.faint : THEME.text
      )
      const ratio = reported ? (permanent[`${chamber}_amplitude_cv`] / reported).toFixed(1) : null
      set(
        'ratio',
        ratio === null ? '—' : this._t('{value} 倍', { value: ratio }),
        ratio === null ? THEME.faint : THEME.text
      )
    })
  }
}

/** 押している間テスト・閾値の保存・ホームへ戻る */
export class ActionCard extends Container {
  private readonly _hold: Button
  private readonly _report: Stepper
  private readonly _reportButton: Button
  private readonly _back: Button
  private readonly _testParams: () => TestParams
  private readonly _t: Translate
  /** テスト中に覚えておく、いまの段と下げ幅(離した段の 1 つ上を、保存する値に入れるため) */
  private _lastTest: { amplitude: number; step: number } | null = null

  constructor(
    width: number,
    height: number,
    view: View,
    t: Translate,
    actions: ScreenActions,
    testParams: () => TestParams,
    onBack: () => void
  ) {
    super()
    this._t = t
    this._testParams = testParams
    const inner = width - 24
    this._hold = new Button({
      width: inner,
      height: 96,
      text: t('押している間テスト'),
      variant: 'primary',
      fontSize: 21,
      onPress: () => actions.startTest(testParams()),
      onRelease: () => actions.stopTest()
    })
    this._hold.position.set(12, 12)
    const hint = makeLabel(t('離すと恒久の設定に戻ります'), 12, THEME.dim)
    hint.anchor.set(0.5, 0)
    hint.position.set(width / 2, 116)

    this._report = new Stepper({
      title: '',
      width: inner,
      value: 100,
      min: 0,
      max: 750,
      step: testParams().step_cv,
      format: formatVolts
    })
    this._report.position.set(12, 146)
    this._reportButton = new Button({
      width: inner,
      height: 44,
      text: t('閾値を保存'),
      onRelease: () => actions.report(testParams().chamber, this._report.value)
    })
    this._reportButton.position.set(12, 216)
    this._back = new Button({
      width: inner,
      height: 44,
      text: t('ホームへ戻る'),
      onRelease: onBack
    })
    this._back.position.set(12, height - 56)
    this.addChild(
      makeCard(width, height),
      this._hold,
      hint,
      this._report,
      this._reportButton,
      this._back
    )
    this.update(view)
  }

  reportValue(): number {
    return this._report.value
  }

  /** 保存する値の増減の幅を、テストの下げ幅に合わせる */
  setReportStep(step: number): void {
    this._report.setStep(step)
  }

  update(view: View): void {
    const testing = view.test !== null
    const chamber = view.test?.params.chamber ?? this._testParams().chamber
    this._report.setTitle(
      chamber === 'a' ? this._t('保存する閾値(心房)') : this._t('保存する閾値(心室)')
    )
    this._back.setEnabled(!testing)
    this._hold.setActive(testing)
    this._report.setEnabled(!testing)
    this._reportButton.setEnabled(!testing)
    if (view.test) {
      this._lastTest = { amplitude: view.test.amplitude_cv, step: view.test.params.step_cv }
    } else if (this._lastTest) {
      // 離した段の 1 つ上を入れておく。捕捉が切れてすぐ離せば、これが閾値になる
      this._report.setValue(clamp(this._lastTest.amplitude + this._lastTest.step, 0, 750))
      this._lastTest = null
    }
  }
}
