/** 閾値テスト・波高テストの画面の左のカード: いま働いている設定と、部屋ごとの測定値 */
import { Container, Graphics, type Text } from 'pixi.js'
import { formatPulseWidth, formatVolts } from '../format'
import { isDual, modeLabel, pacesChamber, type Chamber, type View } from '../types'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeCard, makeLabel } from './widgets'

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
    'amplitude' | 'width' | 'impedance' | 'reported' | 'reportedWidth' | 'ratio',
    Text[]
  >
  private readonly _t: Translate
  private readonly _width: number

  constructor(width: number, height: number, view: View, t: Translate) {
    super()
    this._t = t
    this._width = width
    const title = makeLabel(t('いまの設定'), 13, THEME.dim)
    title.position.set(20, 16)
    this._mode = makeLabel('', 38, THEME.text, true)
    this._mode.position.set(18, 32)
    this._rate = makeLabel('', 20, THEME.text, true)
    this._rate.position.set(132, 40)
    this._av = makeLabel('', 13, THEME.dim)
    this._av.position.set(132, 66)
    // 作動中の設定(恒久・一時)の印は、カードの右上に置く(下の表の高さを空けるため)
    this._pillText = makeLabel('', 11, THEME.text, true)
    this._pillText.anchor.set(1, 0)
    this._pillText.position.set(width - 26, 15)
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
      head.position.set(columns[index] ?? 0, 110)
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
      amplitude: row(t('出力'), 136),
      width: row(t('パルス幅'), 170),
      impedance: row(t('リード抵抗'), 204),
      reported: row(t('閾値(保存)'), 238),
      reportedWidth: columns.map((x, index) => {
        // 保存した閾値の下に、測ったパルス幅を小さく並べる(閾値はパルス幅と必ず併記する)
        const label = makeLabel('', 10, THEME.dim)
        label.anchor.set(1, 0)
        label.position.set(x, 258)
        label.visible = index === 1 || view.has_a_lead
        this.addChild(label)
        return label
      }),
      ratio: row(t('出力 ÷ 閾値'), 284)
    }
    this.update(view)
  }

  update(view: View): void {
    const { output, permanent, test } = view
    const temporary = test !== null || view.sensing !== null
    const color = temporary ? THEME.warn : THEME.accentText
    this._mode.text = modeLabel(output.mode, output.rate_response)
    this._mode.style.fill = temporary ? THEME.warn : THEME.text
    this._rate.text = this._t('{value} /分', { value: output.rate_bpm })
    this._av.text = output.atrial_priority
      ? this._t('心房優先(心室は感知だけ)')
      : !isDual(output.mode)
        ? ''
        : output.av_extended
          ? this._t('AV ディレイ {value} ms(延長中)', { value: output.av_delay_ms })
          : this._t('房室遅延 {value} ms', { value: output.av_delay_ms })
    this._pillText.text = temporary ? this._t('一時設定(テスト中)') : this._t('恒久の設定で作動中')
    this._pillText.style.fill = color
    this._pill
      .clear()
      .roundRect(this._width - 38 - this._pillText.width, 10, this._pillText.width + 24, 24, 12)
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
      const reportedWidth = view[`reported_${chamber}_pulse_width_us`]
      set(
        'reportedWidth',
        reported === null || reportedWidth === null ? '' : formatPulseWidth(reportedWidth),
        THEME.dim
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
