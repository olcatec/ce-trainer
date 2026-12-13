/**
 * 呼吸器の操作パネル(PixiJS)。上に「設定 / アラーム」の切り替えと知らせの行、中に調整の区画と測定・アラームの操作、
 * 下の辺に設定値の列。状態は panelModel.ts(DOM の操作と同じものを使う)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { MessageKey, Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { FRAME, type VentLayout } from './layout'
import { PanelAdjust } from './panelAdjust'
import type { PanelModel, PanelSection } from './panelModel'
import { PanelTiles } from './panelTiles'
import { VENT_THEME } from './ventTheme'

const _SECTIONS: { id: PanelSection; label: MessageKey }[] = [
  { id: 'settings', label: '設定' },
  { id: 'alarms', label: 'アラーム' }
]

export class PanelView extends Container {
  private readonly _tabs: Button[]
  private readonly _message: Text
  private readonly _adjust: PanelAdjust
  private readonly _tiles: PanelTiles
  private readonly _o2: Button
  private readonly _silence: Button
  private readonly _holds: Button[]
  private readonly _off: () => void
  private _view: View | null = null

  constructor(
    spec: VentLayout,
    private readonly _model: PanelModel,
    private readonly _t: Translate
  ) {
    super()
    const boxes = spec.panelBoxes
    const font = spec.font
    const p = spec.panel
    this.addChild(
      new Graphics()
        .roundRect(p.x, p.y, p.width, p.height, 10)
        .fill(FRAME.panelFill)
        .stroke({ width: 1, color: FRAME.border })
    )
    const tw = (boxes.tabs.width - 8) / 2
    this._tabs = _SECTIONS.map((section, i) => {
      const button = new Button({
        width: tw,
        height: boxes.tabs.height,
        text: _t(section.label),
        fontSize: font.label + 2,
        onPress: () => _model.setSection(section.id)
      })
      button.position.set(boxes.tabs.x + i * (tw + 8), boxes.tabs.y)
      this.addChild(button)
      return button
    })
    this._message = makeLabel('', font.label, VENT_THEME.dim, true)
    this._message.position.set(boxes.message.x, boxes.message.y + boxes.message.height / 2)
    this._message.anchor.set(0, 0.5)
    this._message.style.wordWrap = true
    this._message.style.wordWrapWidth = boxes.message.width
    this._adjust = new PanelAdjust(boxes.adjust, spec.kind, font, _model, _t)
    const tileFont = { label: font.small, value: spec.kind === 'wide' ? 21 : 24 }
    this._tiles = new PanelTiles(boxes.tiles, boxes.maxColumns, tileFont, _t, field =>
      _model.select(_model.selected === field ? null : field)
    )
    this.addChild(this._message, this._adjust, this._tiles)
    const actions = this._actions(spec)
    this._holds = actions.slice(0, 2)
    this._silence = actions[3]!
    this._o2 = actions[4]!
    this._off = _model.onChange(() => this.refresh())
    this.refresh()
  }

  /** ホールド(押している間だけ)・P0.1・消音・酸素 100 %。wide は 3 + 2 の 2 行、compact は 1 行 */
  private _actions(spec: VentLayout): Button[] {
    const box = spec.panelBoxes.actions
    const m = this._model
    const defs: Array<[MessageKey, () => void, (() => void)?]> = [
      ['吸気ホールド', () => void m.hold('insp_hold', true), () => void m.hold('insp_hold', false)],
      ['呼気ホールド', () => void m.hold('exp_hold', true), () => void m.hold('exp_hold', false)],
      ['P0.1', () => void m.measureP01()],
      ['消音 2 分', () => void m.silence()],
      ['酸素 100 % 2 分', () => void m.o2Boost(this._view?.o2_boost_left_ms === null)]
    ]
    const wide = spec.kind === 'wide'
    return defs.map(([label, onPress, onRelease], i) => {
      const row = wide ? (i < 3 ? 0 : 1) : 0
      const perRow = wide ? (row === 0 ? 3 : 2) : 5
      const col = wide ? (row === 0 ? i : i - 3) : i
      const h = wide ? (box.height - 10) / 2 : box.height
      const w = (box.width - 8 * (perRow - 1)) / perRow
      const button = new Button({
        width: w,
        height: h,
        text: this._t(label),
        fontSize: spec.font.small + 1,
        onPress,
        onRelease
      })
      button.position.set(box.x + col * (w + 8), box.y + row * (h + 10))
      this.addChild(button)
      return button
    })
  }

  /** 確定した設定・上下限・消音と酸素 100 % の状態を受け取る */
  setView(view: View): void {
    this._view = view
    this._model.sync(view)
    this._silence.setActive(view.silence_left_ms !== null)
    this._o2.setActive(view.o2_boost_left_ms !== null)
    this._holds[0]!.setActive(view.maneuver === 'insp_hold')
    this._holds[1]!.setActive(view.maneuver === 'exp_hold')
  }

  refresh(): void {
    const m = this._model
    this._tabs.forEach((tab, i) => tab.setActive(_SECTIONS[i]!.id === m.section))
    const nppvType = String(
      m.items('settings').find(i => i.spec.field === 'nppv_type')?.value ?? ''
    )
    this._tiles.update(m.items(), m.selected, nppvType)
    this._adjust.update(nppvType)
    const pending = m.pendingCount()
    if (m.error) {
      this._message.text = this._t('受け付けられませんでした: {reason}(設定は元のままです)', {
        reason: m.error
      })
      this._message.style.fill = VENT_THEME.alarmHigh
    } else if (pending > 0) {
      this._message.text = this._t('未確定の変更 {count} 件。「確定」で呼吸器に送ります', {
        count: pending
      })
      this._message.style.fill = VENT_THEME.pending
    } else {
      this._message.text = this._t('項目を選ぶ → 調整する → 確定する')
      this._message.style.fill = VENT_THEME.dim
    }
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this._off()
    super.destroy(options)
  }
}
