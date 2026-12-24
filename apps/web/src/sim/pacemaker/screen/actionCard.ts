/**
 * 閾値テストの画面の右のカード: 押している間テスト・閾値の保存・ホームへ戻る。
 * onBack が null なら「ホームへ戻る」を出さない(バーチャルペースメーカプログラマの縦画面。上の段の「‹ 一覧」で戻る)
 */
import { Container } from 'pixi.js'
import { clamp, formatPulseWidth, formatVolts } from '../format'
import type { TestParams, View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { Stepper } from './stepper'
import { THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

/** 押している間テスト・閾値の保存・ホームへ戻る */
export class ActionCard extends Container {
  private readonly _hold: Button
  private readonly _report: Stepper
  private readonly _reportButton: Button
  private readonly _back: Button | null
  private readonly _testParams: () => TestParams
  private readonly _t: Translate
  /** テスト中に覚えておく、いまの段と下げ幅(離した段の 1 つ上を、保存する値に入れるため) */
  private _lastTest: { amplitude: number; step: number } | null = null

  constructor(
    width: number,
    height: number,
    view: View,
    t: Translate,
    actions: Pick<ScreenActions, 'startTest' | 'stopTest' | 'report'>,
    testParams: () => TestParams,
    onBack: (() => void) | null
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
    this._back = onBack
      ? new Button({ width: inner, height: 44, text: t('ホームへ戻る'), onRelease: onBack })
      : null
    this._back?.position.set(12, height - 56)
    this.addChild(makeCard(width, height), this._hold, hint, this._report, this._reportButton)
    if (this._back) this.addChild(this._back)
    this.update(view)
  }

  /** 「押している間テスト」を押したままなら離す(縦画面でページを送って指の追いかけが切れたとき) */
  releaseHold(): void {
    this._hold.release()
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
    // 閾値は、測ったパルス幅と並べる
    const pulseWidth = view.test?.params.pulse_width_us ?? this._testParams().pulse_width_us
    this._report.setTitle(
      this._t('保存する閾値({chamber}・{width})', {
        chamber: chamber === 'a' ? this._t('心房') : this._t('心室'),
        width: formatPulseWidth(pulseWidth)
      })
    )
    this._back?.setEnabled(!testing)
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
