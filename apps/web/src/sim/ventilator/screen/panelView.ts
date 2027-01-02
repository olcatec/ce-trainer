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
import { Tabs } from '@/sim/pacemaker/screen/tabs'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { AlarmBarsView } from './alarmBarsView'
import { clock } from './format'
import { o2Icon } from './header'
import { FRAME, MIN_TOUCH, type Box, type VentLayout } from './layout'
import { PanelAdjust } from './panelAdjust'
import type { PanelModel } from './panelModel'
import { PanelTiles } from './panelTiles'
import { SettingsDiagramView, type ActualBreaths } from './settingsDiagramView'
import { widenHitArea } from './parts'
import { VENT_THEME } from './ventTheme'

export class PanelView extends Container {
  private readonly _wide: boolean
  /** この配置が区画を開いた形か(開いた形でだけ、調整の区画と値の列を描く) */
  private readonly _openLayout: boolean
  private readonly _close: Button | null = null
  private readonly _message: Text
  private readonly _adjust: PanelAdjust
  private readonly _tiles: PanelTiles
  private readonly _diagram: SettingsDiagramView
  /** 「設定」「アラーム」の見せ方の切り替え(波形・一覧。つながったボタングループ) */
  private readonly _viewToggle: Tabs
  private readonly _bars: AlarmBarsView
  private readonly _actions = new Container()
  private readonly _holds: Button[]
  private readonly _off: () => void
  private _view: View | null = null
  /** 酸素 100 % が入っている(押すと切る) */
  private _o2On = false
  /** 絵に実際の 1 周期をまだ渡していない(作り直した・絵を出し直した) */
  private _actualStale = true

  constructor(
    spec: VentLayout,
    private readonly _model: PanelModel,
    private readonly _t: Translate,
    private readonly _settingsOnly = false
  ) {
    super()
    this._wide = spec.kind === 'wide'
    this._openLayout = spec.open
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
    // 「設定」「アラーム」は呼吸器の画面の上の段のボタン(header.ts。2026-12-15 オーナー指示)。
    // パネルの区画のタブは置かない。PC の「閉じる」はタブがあった左端に
    if (boxes.close && !this._settingsOnly) {
      const box = { ...boxes.close, x: boxes.tabs.x }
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
    this._viewToggle = this._buildViewToggle(boxes.message, font.label)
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

  /**
   * 「波形」「一覧」の切り替え(文の欄の右端。設定とアラームの区画で、それぞれの見せ方を替える)。
   * つながったボタングループ(既存の Tabs。2026-12-15 オーナー指示)
   */
  private _buildViewToggle(box: Box, fontSize: number): Tabs {
    const w = 104
    const h = Math.max(box.height + 6, 44)
    const toggle = new Tabs(
      [this._t('波形'), this._t('一覧')],
      w,
      index => this._model.setSectionView(index === 0 ? 'diagram' : 'list'),
      { height: h, fontSize, border: true }
    )
    toggle.position.set(box.x + box.width - w * 2, box.y + (box.height - h) / 2)
    return toggle
  }

  /**
   * 吸気ホールド・呼気ホールド(押している間だけ)・P0.1・酸素 100 %(2 分。入っている間は残り時間。
   * 2026-12-15 オーナー指示で上の段からこの並びへ移した)。横に 4 つ
   */
  private _buildActions(box: Box, fontSize: number, touch: number): Button[] {
    const m = this._model
    const defs: Array<[MessageKey, () => void, (() => void)?]> = [
      ['吸気ホールド', () => void m.hold('insp_hold', true), () => void m.hold('insp_hold', false)],
      ['呼気ホールド', () => void m.hold('exp_hold', true), () => void m.hold('exp_hold', false)],
      ['P0.1', () => void m.measureP01()],
      ['酸素 100 %', () => void m.o2Boost(!this._o2On)]
    ]
    const w = (box.width - 8 * (defs.length - 1)) / defs.length
    const iconSize = Math.round(Math.min(box.height * 0.5, fontSize + 4))
    return defs.map(([label, onPress, onRelease], i) => {
      const button = new Button({
        width: w,
        height: box.height,
        text: this._t(label),
        fontSize,
        icon: label === '酸素 100 %' ? o2Icon(iconSize, VENT_THEME.text) : undefined,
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
    const o2 = view.o2_boost_left_ms
    this._o2On = o2 !== null
    this._holds[3]!.setText(
      o2 !== null ? this._t('O2 100 % {time}', { time: clock(o2) }) : this._t('酸素 100 %')
    )
    this._holds[3]!.setActive(o2 !== null)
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

  setActual(breaths: ActualBreaths): void {
    this._actualStale = false
    this._diagram.setActual(breaths)
  }

  refresh(): void {
    const m = this._model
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
    this._viewToggle.select(m.sectionView === 'diagram' ? 0 : 1)
    this._bars.visible = alarms && !diagram
    this._adjust.visible = open
    this._message.visible = open
    this._actions.visible = !this._settingsOnly && (this._wide || m.section === 'actions')
    if (this._tiles.visible) this._tiles.update(m.items(), m.selected, nppvType)
    if (this._diagram.visible) {
      this._diagram.update({
        badges: m.items(),
        settings: m.items('settings'),
        // 上下限はアラームの区画の絵でだけ描く(設定の絵には重ねない。2026-12-15 オーナー指示)
        limits: alarms ? m.items('alarms') : [],
        selected: m.selected,
        nppvType,
        split: settings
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
