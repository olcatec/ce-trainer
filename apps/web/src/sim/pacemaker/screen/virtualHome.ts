/**
 * バーチャルペースメーカーのホーム(2026-12-19 オーナー決定: 電池・トレンド・イベントは出さない)。
 * 波形を高くし、下の 1 段に「いまの設定」・閾値と波高のテストへの入口・設定の変更・心臓を初めに戻す を並べる。
 * 記録が無い(もとのシナリオは空)ので、リードの測定値の推移・電池・イベントは意味が無い
 */
import { Container, type Text } from 'pixi.js'
import { formatMillivolts, formatPulseWidth, formatVolts } from '../format'
import { isDual, modeLabel, type Chamber, type View } from '../types'
import type { Translate } from './actions'
import type { HomeActions } from './home'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

export type VirtualHomeActions = Pick<
  HomeActions,
  'openTest' | 'openSensing' | 'openParams' | 'finish' | 'finishLabel'
>

const _SETTINGS_WIDTH = 560
const _TESTS_WIDTH = 420

export class VirtualHomeView extends Container {
  private readonly _t: Translate
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _lines: Text[]

  constructor(view: View, t: Translate, actions: VirtualHomeActions) {
    super()
    this._t = t
    const { pad } = LAYOUT
    const height = LAYOUT.virtualHome.height
    const restWidth = SCREEN.width - pad * 4 - _SETTINGS_WIDTH - _TESTS_WIDTH

    // いまの設定
    const settings = new Container()
    const title = makeLabel(t('いまの設定'), 13, THEME.dim)
    title.position.set(20, 16)
    this._mode = makeLabel('', 32, THEME.text, true)
    this._mode.position.set(18, 34)
    this._rate = makeLabel('', 17, THEME.text, true)
    this._rate.position.set(150, 46)
    this._lines = [0, 1, 2, 3, 4, 5].map(index => {
      const line = makeLabel('', 14, THEME.dim)
      line.position.set(20 + (index % 2) * 270, 92 + Math.floor(index / 2) * 30)
      return line
    })
    settings.addChild(makeCard(_SETTINGS_WIDTH, height), title, this._mode, this._rate)
    settings.addChild(...this._lines)

    // 閾値・波高のテスト(部屋ごとに 1 行)
    const tests = new Container()
    tests.x = _SETTINGS_WIDTH + pad
    tests.addChild(makeCard(_TESTS_WIDTH, height))
    const testsTitle = makeLabel(t('テスト'), 13, THEME.dim)
    testsTitle.position.set(20, 16)
    tests.addChild(testsTitle)
    const chambers: Chamber[] = view.has_a_lead ? ['a', 'v'] : ['v']
    chambers.forEach((chamber, row) => {
      const y = 48 + row * 64
      const label = makeLabel(chamber === 'a' ? t('心房') : t('心室'), 16, THEME.text, true)
      label.position.set(20, y + 10)
      tests.addChild(label)
      const buttons: [string, () => void][] = [
        [t('閾値を測る'), () => actions.openTest(chamber)],
        [t('波高を測る'), () => actions.openSensing(chamber)]
      ]
      buttons.forEach(([text, onRelease], index) => {
        const button = new Button({
          width: 150,
          height: 44,
          text,
          variant: index === 0 ? 'primary' : 'default',
          onRelease
        })
        button.position.set(88 + index * 162, y)
        tests.addChild(button)
      })
    })

    // 設定の変更と、心臓を初めに戻す
    const rest = new Container()
    rest.x = _SETTINGS_WIDTH + _TESTS_WIDTH + pad * 2
    const settingsButton = new Button({
      width: restWidth - 24,
      height: 44,
      text: t('設定を変える'),
      onRelease: () => actions.openParams()
    })
    settingsButton.position.set(12, height - 124)
    const finishButton = new Button({
      width: restWidth - 24,
      height: 52,
      text: t(actions.finishLabel ?? 'チェックを終える'),
      variant: 'primary',
      fontSize: 16,
      onRelease: () => actions.finish()
    })
    finishButton.position.set(12, height - 68)
    rest.addChild(makeCard(restWidth, height), settingsButton, finishButton)

    this.addChild(settings, tests, rest)
    this.update(view)
  }

  update(view: View): void {
    const t = this._t
    const s = view.permanent
    this._mode.text = modeLabel(s.mode, s.rate_response)
    this._rate.text = t('{value} /分', { value: s.lower_rate_bpm })
    const output = (chamber: Chamber) =>
      `${formatVolts(s[`${chamber}_amplitude_cv`])} / ${formatPulseWidth(s[`${chamber}_pulse_width_us`])}`
    const sensitivity = (chamber: Chamber) => formatMillivolts(s[`${chamber}_sensitivity_uv`])
    const dual = isDual(s.mode)
    const lines = [
      ...(view.has_a_lead
        ? [`${t('心房 出力')}  ${output('a')}`, `${t('心房 感度')}  ${sensitivity('a')}`]
        : []),
      `${t('心室 出力')}  ${output('v')}`,
      `${t('心室 感度')}  ${sensitivity('v')}`,
      ...(dual
        ? [
            t('AV / PV ディレイ {av} / {pv} ms', { av: s.av_delay_ms, pv: s.pv_delay_ms }),
            t('上限レート {value} /分', { value: s.upper_rate_bpm })
          ]
        : [])
    ]
    this._lines.forEach((line, index) => (line.text = lines[index] ?? ''))
  }
}
