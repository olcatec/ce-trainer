/**
 * 呼吸器の操作パネル(PixiJS)。区画は「設定」「アラーム」「操作」(ホールド・P0.1)。2026-12-14 オーナー指示:
 * - スマホ(compact): 上の 3 つのタブで切り替える。設定とアラームは調整の区画+値の列(アラームは上下限のバー)、操作はボタンだけ
 * - PC(wide): 「設定」「アラーム」のタブで排他的に切り替える。ホールド・P0.1 はタブの右にいつも出す
 *   (波形を見ながら押すので、区画を切り替えずに押せるように)。「閉じる」で区画を閉じ、波形を元の大きさに戻す
 * - 設定かアラームを開いている間は、呼吸器の波形と測定値を低くしてパネルを広く使う(layout.ts の open。配置は VentScreen が替える)
 * 消音と酸素 100 % は呼吸器の画面の右上(header.ts)。状態は panelModel.ts(DOM の操作と同じものを使う)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { MessageKey, Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import type { ActualBreath } from './actualBreath'
import { AlarmBarsView } from './alarmBarsView'
import { FRAME, MIN_TOUCH, type Box, type VentLayout } from './layout'
import { PanelAdjust } from './panelAdjust'
import type { PanelModel, PanelSection } from './panelModel'
import { PanelTiles } from './panelTiles'
import { SettingsDiagramView } from './settingsDiagramView'
import { widenHitArea } from './parts'
import { VENT_THEME } from './ventTheme'

const _SECTIONS: { id: PanelSection; label: MessageKey }[] = [
  { id: 'settings', label: '設定' },
  { id: 'alarms', label: 'アラーム' },
  { id: 'actions', label: '操作' }
]

export class PanelView extends Container {
  private readonly _wide: boolean
  /** この配置が区画を開いた形か(開いた形でだけ、調整の区画と値の列を描く) */
  private readonly _openLayout: boolean
  private readonly _sections: { id: PanelSection; label: MessageKey }[]
  private readonly _tabs: Button[] = []
  private readonly _close: Button | null = null
  private readonly _message: Text
  private readonly _adjust: PanelAdjust
  private readonly _tiles: PanelTiles
  private readonly _diagram: SettingsDiagramView
  /** 「設定」の見せ方の切り替え(絵・一覧) */
  private readonly _viewToggle = new Container()
  private readonly _viewButtons: Button[] = []
  private readonly _bars: AlarmBarsView
  private readonly _actions = new Container()
  private readonly _holds: Button[]
  private readonly _off: () => void
  private _view: View | null = null
  /** 絵に実際の 1 周期をまだ渡していない(作り直した・絵を出し直した) */
  private _actualStale = true

  constructor(
    spec: VentLayout,
    private readonly _model: PanelModel,
    private readonly _t: Translate
  ) {
    super()
    this._wide = spec.kind === 'wide'
    this._openLayout = spec.open
    this._sections = this._wide ? _SECTIONS.filter(s => s.id !== 'actions') : _SECTIONS
    const boxes = spec.panelBoxes
    const font = spec.font
    const p = spec.panel
    const touch = MIN_TOUCH[spec.kind]
    this.addChild(
      new Graphics()
        .roundRect(p.x, p.y, p.width, p.height, 10)
        .fill(FRAME.panelFill)
        .stroke({ width: 1, color: FRAME.border })
    )
    this._buildTabs(boxes.tabs, font.label + 2, touch)
    if (boxes.close) {
      const box = boxes.close
      this._close = new Button({
        width: box.width,
        height: box.height,
        text: this._t('閉じる'),
        fontSize: font.label,
        onPress: () => this._model.setSection('actions')
      })
      this._close.position.set(box.x, box.y)
      widenHitArea(this._close, box.width, box.height, touch)
      this.addChild(this._close)
    }
    this._message = makeLabel('', font.label, VENT_THEME.dim, true)
    this._message.position.set(boxes.message.x, boxes.message.y + boxes.message.height / 2)
    this._message.anchor.set(0, 0.5)
    this._message.style.wordWrap = true
    this._message.style.wordWrapWidth = boxes.message.width - 220
    this._adjust = new PanelAdjust(boxes.adjust, spec.kind, font, _model, _t)
    const tileFont = { label: font.small, value: this._wide ? 26 : 30, header: font.small - 2 }
    const select = (field: string) => _model.select(_model.selected === field ? null : field)
    this._tiles = new PanelTiles(boxes.tiles, boxes.maxColumns, touch, tileFont, _t, select)
    this._diagram = new SettingsDiagramView(
      boxes.tiles,
      spec.kind,
      { label: font.small, value: this._wide ? 26 : 30 },
      touch,
      _t,
      select
    )
    this._bars = new AlarmBarsView(boxes.bars, spec.kind, font, _t, select)
    this._buildViewToggle(boxes.message, font.label, touch)
    this.addChild(
      this._message,
      this._adjust,
      this._tiles,
      this._diagram,
      this._bars,
      this._viewToggle
    )
    this._holds = this._buildActions(boxes.actions, font.label, touch)
    this.addChild(this._actions)
    this._off = _model.onChange(() => this.refresh())
    this.refresh()
  }

  private _buildTabs(box: Box, fontSize: number, touch: number): void {
    const count = this._sections.length
    const tw = (box.width - 8 * (count - 1)) / count
    this._sections.forEach((section, i) => {
      const button = new Button({
        width: tw,
        height: box.height,
        text: this._t(section.label),
        fontSize,
        onPress: () => this._model.setSection(section.id)
      })
      button.position.set(box.x + i * (tw + 8), box.y)
      // キャンバスは CSS で縮むので、当たりの範囲を縦に広げる(上は枠の外・下は文の欄で、押せる物と重ならない)
      widenHitArea(button, tw, box.height, Math.min(touch, tw))
      this.addChild(button)
      this._tabs.push(button)
    })
  }

  /** 「絵」「一覧」の切り替え(文の欄の右端。設定とアラームの区画で、それぞれの見せ方を替える) */
  private _buildViewToggle(box: Box, fontSize: number, touch: number): void {
    const views: Array<['diagram' | 'list', MessageKey]> = [
      ['diagram', '絵'],
      ['list', '一覧']
    ]
    const w = 100
    const h = Math.max(box.height + 6, 40)
    views.forEach(([id, label], i) => {
      const button = new Button({
        width: w,
        height: h,
        text: this._t(label),
        fontSize,
        onPress: () => this._model.setSectionView(id)
      })
      button.position.set(
        box.x + box.width - (2 - i) * w - (1 - i) * 8,
        box.y + (box.height - h) / 2
      )
      widenHitArea(button, w, h, touch)
      this._viewToggle.addChild(button)
      this._viewButtons.push(button)
    })
  }

  /** 吸気ホールド・呼気ホールド(押している間だけ)・P0.1。横に 3 つ */
  private _buildActions(box: Box, fontSize: number, touch: number): Button[] {
    const m = this._model
    const defs: Array<[MessageKey, () => void, (() => void)?]> = [
      ['吸気ホールド', () => void m.hold('insp_hold', true), () => void m.hold('insp_hold', false)],
      ['呼気ホールド', () => void m.hold('exp_hold', true), () => void m.hold('exp_hold', false)],
      ['P0.1', () => void m.measureP01()]
    ]
    const w = (box.width - 16) / 3
    return defs.map(([label, onPress, onRelease], i) => {
      const button = new Button({
        width: w,
        height: box.height,
        text: this._t(label),
        fontSize,
        onPress,
        onRelease
      })
      button.position.set(box.x + i * (w + 8), box.y)
      widenHitArea(button, w, box.height, touch)
      this._actions.addChild(button)
      return button
    })
  }

  /** 確定した設定・上下限・ホールドの状態・実測の値を受け取る */
  setView(view: View): void {
    this._view = view
    this._model.sync(view)
    this._holds[0]!.setActive(view.maneuver === 'insp_hold')
    this._holds[1]!.setActive(view.maneuver === 'exp_hold')
    this._holds[2]!.setActive(view.maneuver === 'p01')
    if (this._bars.visible) {
      this._bars.update(this._model.items('alarms'), view, this._model.selected)
    }
  }

  /** 絵を出している(実際の 1 周期を渡す要がある) */
  get diagramVisible(): boolean {
    return this.visible && this._diagram.visible
  }

  /** 絵に渡す実際の 1 周期を、取り出し直す要がある(作り直した・絵を出し直した) */
  get actualStale(): boolean {
    return this._actualStale
  }

  setActual(breath: ActualBreath | null): void {
    this._actualStale = false
    this._diagram.setActual(breath)
  }

  refresh(): void {
    const m = this._model
    this._tabs.forEach((tab, i) => tab.setActive(this._sections[i]!.id === m.section))
    this._close?.setEnabled(m.open)
    const nppvType = String(
      m.items('settings').find(i => i.spec.field === 'nppv_type')?.value ?? ''
    )
    // 配置を替える前の 1 フレームは、開いた形の配置でだけ区画の中身を描く
    const open = this._openLayout && m.open
    const settings = open && m.section === 'settings'
    const alarms = open && m.section === 'alarms'
    const diagram = m.sectionView === 'diagram'
    this._tiles.visible = settings && !diagram
    const wasDiagram = this._diagram.visible
    this._diagram.visible = (settings || alarms) && diagram
    if (this._diagram.visible && !wasDiagram) this._actualStale = true
    this._viewToggle.visible = settings || alarms
    this._viewButtons.forEach((button, i) =>
      button.setActive((i === 0 ? 'diagram' : 'list') === m.sectionView)
    )
    this._bars.visible = alarms && !diagram
    this._adjust.visible = open
    this._message.visible = open
    this._actions.visible = this._wide || m.section === 'actions'
    if (this._tiles.visible) this._tiles.update(m.items(), m.selected, nppvType)
    if (this._diagram.visible) {
      this._diagram.update({
        badges: m.items(),
        settings: m.items('settings'),
        // 上下限はアラームの区画の絵でだけ描く(設定の絵には重ねない。2026-12-15 オーナー指示)
        limits: alarms ? m.items('alarms') : [],
        selected: m.selected,
        nppvType
      })
    }
    if (this._bars.visible) this._bars.update(m.items('alarms'), this._view, m.selected)
    this._adjust.update(nppvType)
    this._refreshMessage()
  }

  private _refreshMessage(): void {
    const m = this._model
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
