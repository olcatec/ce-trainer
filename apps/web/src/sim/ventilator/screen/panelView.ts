/**
 * 呼吸器の操作パネル(PixiJS)。区画は「設定」「アラーム」「操作」(ホールド・P0.1)。2026-12-14 オーナー指示:
 * - スマホ(compact): 上の 3 つのタブで切り替える。設定とアラームは調整の区画+値の列、操作はボタンだけ
 * - PC(wide): タブに分けず 1 つにまとめる(調整の区画・操作のボタン・設定値の列・アラームの上下限の列を全部並べる)
 * 消音と酸素 100 % は呼吸器の画面の右上(header.ts)。状態は panelModel.ts(DOM の操作と同じものを使う)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { MessageKey, Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { FRAME, MIN_TOUCH, type Box, type VentLayout } from './layout'
import { PanelAdjust } from './panelAdjust'
import type { PanelModel, PanelSection } from './panelModel'
import { PanelTiles } from './panelTiles'
import { widenHitArea } from './parts'
import { VENT_THEME } from './ventTheme'

const _SECTIONS: { id: PanelSection; label: MessageKey }[] = [
  { id: 'settings', label: '設定' },
  { id: 'alarms', label: 'アラーム' },
  { id: 'actions', label: '操作' }
]

export class PanelView extends Container {
  private readonly _wide: boolean
  private readonly _tabs: Button[] = []
  private readonly _message: Text
  private readonly _adjust: PanelAdjust
  private readonly _tiles: PanelTiles
  private readonly _alarmTiles: PanelTiles | null = null
  private readonly _actions = new Container()
  private readonly _holds: Button[]
  private readonly _off: () => void

  constructor(
    spec: VentLayout,
    private readonly _model: PanelModel,
    private readonly _t: Translate
  ) {
    super()
    this._wide = spec.kind === 'wide'
    const boxes = spec.panelBoxes
    const font = spec.font
    const p = spec.panel
    this.addChild(
      new Graphics()
        .roundRect(p.x, p.y, p.width, p.height, 10)
        .fill(FRAME.panelFill)
        .stroke({ width: 1, color: FRAME.border })
    )
    if (boxes.tabs) this._buildTabs(boxes.tabs, font.label + 2)
    this._message = makeLabel('', font.label, VENT_THEME.dim, true)
    this._message.position.set(boxes.message.x, boxes.message.y + boxes.message.height / 2)
    this._message.anchor.set(0, 0.5)
    this._message.style.wordWrap = true
    this._message.style.wordWrapWidth = boxes.message.width
    this._adjust = new PanelAdjust(boxes.adjust, spec.kind, font, _model, _t)
    const tileFont = { label: font.small, value: this._wide ? 22 : 26 }
    this._tiles = new PanelTiles(boxes.tiles, boxes.maxColumns, tileFont, _t, field =>
      this._wide
        ? _model.selectIn('settings', field)
        : _model.select(_model.selected === field ? null : field)
    )
    this.addChild(this._message, this._adjust, this._tiles)
    if (boxes.alarmTiles) {
      this._alarmTiles = new PanelTiles(boxes.alarmTiles, boxes.maxColumns, tileFont, _t, field =>
        _model.selectIn('alarms', field)
      )
      this.addChild(this._alarmTiles)
      this._caption('設定', boxes.tiles, font.small)
      this._caption('アラーム', boxes.alarmTiles, font.small)
    }
    this._holds = this._buildActions(boxes.actions, font.label)
    this.addChild(this._actions)
    this._off = _model.onChange(() => this.refresh())
    this.refresh()
  }

  private _buildTabs(box: Box, fontSize: number): void {
    const tw = (box.width - 8 * (_SECTIONS.length - 1)) / _SECTIONS.length
    _SECTIONS.forEach((section, i) => {
      const button = new Button({
        width: tw,
        height: box.height,
        text: this._t(section.label),
        fontSize,
        onPress: () => this._model.setSection(section.id)
      })
      button.position.set(box.x + i * (tw + 8), box.y)
      // スマホは CSS で約 0.53 倍に縮むので、当たりの範囲を縦に広げる(上は枠の外・下は文の欄で、押せる物と重ならない)
      widenHitArea(button, tw, box.height, Math.min(MIN_TOUCH.compact, tw))
      this.addChild(button)
      this._tabs.push(button)
    })
  }

  /** PC の値の列の上の小さな見出し */
  private _caption(label: MessageKey, box: Box, size: number): void {
    const text = makeLabel(this._t(label), size, VENT_THEME.faint, true)
    text.position.set(box.x, box.y - size - 6)
    this.addChild(text)
  }

  /** 吸気ホールド・呼気ホールド(押している間だけ)・P0.1。PC は縦に 3 つ、スマホは横に 3 つ */
  private _buildActions(box: Box, fontSize: number): Button[] {
    const m = this._model
    const defs: Array<[MessageKey, () => void, (() => void)?]> = [
      ['吸気ホールド', () => void m.hold('insp_hold', true), () => void m.hold('insp_hold', false)],
      ['呼気ホールド', () => void m.hold('exp_hold', true), () => void m.hold('exp_hold', false)],
      ['P0.1', () => void m.measureP01()]
    ]
    const vertical = this._wide
    const w = vertical ? box.width : (box.width - 16) / 3
    const h = vertical ? (box.height - 16) / 3 : box.height
    return defs.map(([label, onPress, onRelease], i) => {
      const button = new Button({
        width: w,
        height: h,
        text: this._t(label),
        fontSize,
        onPress,
        onRelease
      })
      button.position.set(
        box.x + (vertical ? 0 : i * (w + 8)),
        box.y + (vertical ? i * (h + 8) : 0)
      )
      this._actions.addChild(button)
      return button
    })
  }

  /** 確定した設定・上下限・ホールドの状態を受け取る */
  setView(view: View): void {
    this._model.sync(view)
    this._holds[0]!.setActive(view.maneuver === 'insp_hold')
    this._holds[1]!.setActive(view.maneuver === 'exp_hold')
    this._holds[2]!.setActive(view.maneuver === 'p01')
  }

  refresh(): void {
    const m = this._model
    this._tabs.forEach((tab, i) => tab.setActive(_SECTIONS[i]!.id === m.section))
    const nppvType = String(
      m.items('settings').find(i => i.spec.field === 'nppv_type')?.value ?? ''
    )
    const fieldSection = m.section !== 'actions'
    if (this._wide) {
      this._tiles.update(
        m.items('settings'),
        m.section === 'settings' ? m.selected : null,
        nppvType
      )
      this._alarmTiles?.update(
        m.items('alarms'),
        m.section === 'alarms' ? m.selected : null,
        nppvType
      )
    } else if (fieldSection) {
      this._tiles.update(m.items(), m.selected, nppvType)
    }
    this._tiles.visible = this._wide || fieldSection
    this._adjust.visible = this._wide || fieldSection
    this._actions.visible = this._wide || !fieldSection
    this._message.visible = this._wide || fieldSection
    this._adjust.update(nppvType)
    this._refreshMessage()
  }

  private _refreshMessage(): void {
    const m = this._model
    // PC は区画を 1 つにまとめたので、設定とアラームの合計を出す(「確定」で両方を送る)
    const pending = m.pendingToConfirm()
    if (m.error) {
      this._message.text = this._t('受け付けられませんでした: {reason}(設定は元のままです)', {
        reason: m.error
      })
      this._message.style.fill = VENT_THEME.alarmHigh
    } else if (pending > 0 && m.combined) {
      this._message.text = this._t('未確定の変更 計 {count} 件。「確定」ですべて送ります', {
        count: pending
      })
      this._message.style.fill = VENT_THEME.pending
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
