/**
 * 設定の「絵」(PixiJS。2026-12-15 オーナー指示)。設定値から描いた模式の圧と流量の曲線(settingsDiagram.ts)に、
 * 各設定の札を線でつなぐ。札は曲線の上・間・下の 3 つの段に並べ、重ならないように横にずらす。
 * 札を押すと選ぶ(タイルと同じ。選んだ項目の札と飾りは色を変える)。未確定の値は別の色、いまは効かない値は薄く出す。
 * 絵に置かない項目(モード・酸素濃度・無呼吸時間・NPPV の型・マスク)は、PC は絵の左、スマホは絵の上に並べる。
 * 実際の 1 周期を白い細い線で重ねる(2026-12-15 オーナー決定)。右上に凡例。
 * アラームの区画の絵(バーと切り替え)でも同じものを使う: 札は上下限の項目(分時換気量は横に並べる)で、上下限を赤で描き、
 * 設定の飾りは描かない。設定の絵には上下限を重ねない(2026-12-15 オーナー指示で取りやめ)。
 * 強制換気と自発呼吸の両方に設定があるモード(SIMV・NPPV の S/T)は、設定の絵を 2 つの区画に分けて横に並べ、
 * それぞれの呼吸の形と設定を置く(2026-12-15 オーナー指示。実際の 1 周期もそれぞれの呼吸から)
 */
import { Container, Graphics, Rectangle, type Text } from 'pixi.js'
import type { MessageKey, Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { displayUnit, fieldLabel, formatField } from './fields'
import type { Box } from './layout'
import type { ActualBreath, DiagramPart } from './actualBreath'
import type { PanelItem } from './panelModel'
import {
  diagramParts,
  isAsideField,
  partFields,
  settingsDiagram,
  type DiagramMark,
  type DiagramPlot,
  type DiagramRail,
  type SettingsDiagram
} from './settingsDiagram'
import { ValueUnit } from './valueUnit'
import { VENT_THEME } from './ventTheme'

interface _Badge {
  field: string
  root: Container
  bg: Graphics
  label: Text
  value: ValueUnit
}

const _GAP = 8
const _RAILS: Array<Exclude<DiagramRail, 'left'>> = ['top', 'middle', 'bottom']
/** 実際の波形の色 */
const _ACTUAL = 0xf8fafc

/** 絵に渡すもの */
export interface DiagramState {
  /** 札にする項目(設定の区画は設定・アラームの区画は上下限) */
  badges: PanelItem[]
  /** 曲線を描く設定(調整中なら調整中の値) */
  settings: PanelItem[]
  /** アラームの上下限(赤で描く) */
  limits: PanelItem[]
  selected: string | null
  nppvType: string
  /** 強制換気と自発呼吸の両方に設定があるモードで、絵を 2 つに分ける(設定の区画。2026-12-15 オーナー指示) */
  split: boolean
}

/** 部分ごとの実際の 1 周期 */
export type ActualBreaths = Partial<Record<DiagramPart, ActualBreath | null>>

export interface DiagramFont {
  label: number
  value: number
}

/** 曲線を描く区画(絵を強制換気と自発呼吸に分けたときは 2 つを横に並べる) */
interface _Pane {
  part: DiagramPart
  d: SettingsDiagram
  plot: Record<DiagramPlot, Box>
  /** 区画の左右の端(札を並べる範囲) */
  left: number
  right: number
}

/** 区画の題(分けたときだけ) */
const _PANE_TITLE: Record<string, Partial<Record<DiagramPart, MessageKey>>> = {
  NPPV: { mandatory: '強制換気(T)', spontaneous: '自発呼吸(S)' },
  SIMV: { mandatory: '強制換気', spontaneous: '自発呼吸(PS)' }
}

export class SettingsDiagramView extends Container {
  private readonly _back = new Graphics()
  private readonly _curves = new Graphics()
  private readonly _marks = new Graphics()
  private readonly _leaders = new Graphics()
  private readonly _axisLabels = new Container()
  private readonly _legend = new Container()
  private readonly _legendItems: {
    root: Container
    key: 'setting' | 'actual' | 'limit'
    line: Graphics
    label: Text
  }[] = []
  private readonly _badgeLayer = new Container()
  private _state: DiagramState | null = null
  private _actual: ActualBreaths = {}
  private _badges = new Map<string, _Badge>()
  private _signature = ''
  /** 区画の分け方(変わったら地と名前を描き直す) */
  private _paneKey = ''
  private readonly _wide: boolean
  private _badgeWidth: number
  private readonly _badgeHeight: number
  /** 曲線の縦の場所と札の段(区画で共通) */
  private readonly _plotY: Record<DiagramPlot, { y: number; height: number }>
  private readonly _railY: Record<Exclude<DiagramRail, 'left'>, number>
  private readonly _asideBox: Box
  private readonly _diagramX: number
  private readonly _diagramWidth: number
  private _panes: _Pane[] = []
  /** 左の札の列の幅(圧の高さの設定を縦に並べる。絵全体の左端に 1 つ。無ければ 0) */
  private _leftColumn = 0
  private _asideFields = new Set<string>()

  constructor(
    private readonly _box: Box,
    kind: 'wide' | 'compact',
    private readonly _font: DiagramFont,
    private readonly _touch: number,
    private readonly _t: Translate,
    private readonly _onSelect: (field: string) => void
  ) {
    super()
    this._wide = kind === 'wide'
    const b = _box
    this._badgeHeight = this._wide ? 58 : 84
    const asideWidth = this._wide ? 160 : b.width
    this._asideBox = this._wide
      ? { x: b.x, y: b.y, width: asideWidth, height: b.height }
      : { x: b.x, y: b.y, width: b.width, height: this._badgeHeight }
    this._diagramX = this._wide ? b.x + asideWidth + _GAP * 2 : b.x
    this._diagramWidth = b.x + b.width - this._diagramX
    this._badgeWidth = this._badgeWidthFor(1)
    const top = this._wide ? b.y : b.y + this._badgeHeight + _GAP
    const bh = this._badgeHeight
    const plotsHeight = b.y + b.height - top - bh * 3 - _GAP * 4
    const hp = Math.round(plotsHeight * 0.52)
    const hf = plotsHeight - hp
    this._railY = {
      top,
      middle: top + bh + _GAP + hp + _GAP,
      bottom: top + bh + _GAP + hp + _GAP + bh + _GAP + hf + _GAP
    }
    this._plotY = {
      pressure: { y: top + bh + _GAP, height: hp },
      flow: { y: top + bh + _GAP + hp + _GAP + bh + _GAP, height: hf }
    }
    this._buildLegend()
    this.addChild(
      this._back,
      this._axisLabels,
      this._marks,
      this._curves,
      this._leaders,
      this._legend,
      this._badgeLayer
    )
  }

  /**
   * 札の幅: 1 つの絵は PC 138・スマホは 1 段に 5 つ分。2 つに分けたら、左の列と、各区画の 1 段の 2 つが収まる幅
   * (左の列に圧の高さを移したので、上・間・下の段は分けない絵で 3 つ・分けた絵で 2 つまで)
   */
  private _badgeWidthFor(panes: number): number {
    if (panes <= 1) {
      return this._wide ? 138 : Math.floor((this._diagramWidth - _GAP * 4) / 5)
    }
    return Math.min(138, Math.floor((this._diagramWidth - _GAP * 3 * panes) / (2 * panes + 1)))
  }

  /** 区画の横の場所(左の札の列の右) */
  private _paneBoxes(count: number, leftColumn: number): Array<{ x: number; width: number }> {
    const gap = _GAP * 2
    const x0 = this._diagramX + leftColumn
    const width = (this._diagramWidth - leftColumn - gap * (count - 1)) / count
    return Array.from({ length: count }, (_, i) => ({ x: x0 + i * (width + gap), width }))
  }

  /** 区画の地・曲線の名前・題・(PC は)絵の横の地 */
  private _drawFrame(mode: string): void {
    const panes = this._panes
    const key = `${panes.map(p => p.part).join(',')}|${this._leftColumn}|${mode}`
    if (key === this._paneKey) return
    this._paneKey = key
    const back = this._back.clear()
    this._axisLabels.removeChildren().forEach(child => child.destroy())
    const titles = _PANE_TITLE[mode.startsWith('SIMV') ? 'SIMV' : mode]
    for (const pane of panes) {
      const x0 = pane.left
      for (const plot of ['pressure', 'flow'] as const) {
        const { y, height } = this._plotY[plot]
        back
          .roundRect(x0, y - 4, pane.right - x0, height + 8, 8)
          .fill({ color: VENT_THEME.screen, alpha: 0.9 })
        const name = makeLabel(
          plot === 'pressure' ? 'Paw' : 'Flow',
          this._font.label,
          plot === 'pressure' ? VENT_THEME.paw : VENT_THEME.flow,
          true
        )
        name.position.set(x0 + 6, y + 2)
        this._axisLabels.addChild(name)
      }
      const titleKey = panes.length > 1 ? titles?.[pane.part] : undefined
      if (titleKey) {
        const title = makeLabel(this._t(titleKey), this._font.label, VENT_THEME.text, true)
        title.position.set(x0 + 56, this._plotY.pressure.y + 2)
        this._axisLabels.addChild(title)
      }
    }
    if (this._wide) {
      const a = this._asideBox
      back
        .roundRect(a.x, a.y, a.width, a.height, 10)
        .fill({ color: VENT_THEME.screen, alpha: 0.6 })
        .stroke({ width: 1, color: VENT_THEME.border })
    }
  }

  /** 右上の凡例(設定の形・実際・アラームの上下限) */
  private _buildLegend(): void {
    const defs = [
      { key: 'setting', color: VENT_THEME.paw, text: this._t('設定の形') },
      { key: 'actual', color: _ACTUAL, text: this._t('実際(直近の 1 周期)') },
      { key: 'limit', color: VENT_THEME.alarmHigh, text: this._t('アラームの上下限') }
    ] as const
    const size = Math.max(12, this._font.label - 4)
    for (const def of defs) {
      const root = new Container()
      const line = new Graphics().moveTo(0, 0).lineTo(22, 0).stroke({ width: 3, color: def.color })
      const label = makeLabel(def.text, size, VENT_THEME.dim, false)
      label.anchor.set(0, 0.5)
      label.position.set(28, 0)
      root.addChild(line, label)
      this._legend.addChild(root)
      this._legendItems.push({ root, key: def.key, line, label })
    }
  }

  /**
   * 凡例を、見えている物だけ右から詰めて並べる(最後の区画の右上)。
   * 実際の 1 周期がまだ無い(出始め・無呼吸)ときは、線を出さずにそう書く
   */
  private _placeLegend(): void {
    const last = this._panes[this._panes.length - 1]
    if (!last) return
    const box = last.plot.pressure
    const hasActual = this._panes.some(pane => pane.d.actual !== null)
    const shown = { setting: true, actual: true, limit: this._panes.some(p => p.d.hasLimits) }
    const split = this._panes.length > 1
    let x = box.x + box.width
    const y = box.y + 10
    for (const item of [...this._legendItems].reverse()) {
      if (item.key === 'actual') {
        const text = hasActual
          ? this._t(split ? '実際' : '実際(直近の 1 周期)')
          : this._t(split ? '実際: まだ' : '実際: 1 周期がまだそろっていません')
        if (item.label.text !== text) item.label.text = text
        item.line.visible = hasActual
        item.label.x = hasActual ? 28 : 0
      }
      // 分けたときは区画が狭いので「設定の形」は出さない(黄色の線が設定の形)
      item.root.visible = shown[item.key] && !(split && item.key === 'setting')
      if (!item.root.visible) continue
      x -= item.root.width
      item.root.position.set(x, y)
      x -= 18
    }
  }

  update(state: DiagramState): void {
    this._state = state
    this._render()
  }

  /** 実際の 1 周期を替える(部分ごと。同じ周期なら何もしない) */
  setActual(breaths: ActualBreaths): void {
    const parts: DiagramPart[] = ['all', 'mandatory', 'spontaneous']
    if (parts.every(part => (breaths[part]?.id ?? null) === (this._actual[part]?.id ?? null))) {
      return
    }
    this._actual = breaths
    if (this._state && this.visible) this._render()
  }

  private _render(): void {
    const state = this._state
    if (!state) return
    const { badges, settings, limits, selected, nppvType } = state
    const mode = String(settings.find(item => item.spec.field === 'mode')?.value ?? '')
    const values: Record<string, PanelItem['value']> = {}
    for (const item of settings) values[item.spec.field] = item.value
    const limitValues: Record<string, PanelItem['value']> = {}
    for (const item of limits) limitValues[item.spec.field] = item.value
    const fields = badges.map(i => i.spec.field)
    const parts = state.split ? diagramParts(mode, nppvType) : (['all'] as DiagramPart[])
    const badgeWidth = this._badgeWidthFor(parts.length)
    const diagrams = parts.map((part, i) =>
      settingsDiagram({
        mode,
        values,
        // 絵の横の項目は最初の区画の側で並べる
        fields:
          i === 0
            ? partFields(mode, part, fields)
            : partFields(mode, part, fields).filter(f => !isAsideField(f)),
        limits: limitValues,
        actual: this._actual[part] ?? null,
        part
      })
    )
    // 分けた絵は圧の目盛りをそろえる(左の列の札の高さが、どちらの区画でも同じ圧になるように)
    const pressureMax = Math.max(...diagrams.map(d => d.pressureMax))
    for (const d of diagrams) d.pressureMax = pressureMax
    // 左の札の列(圧の高さの設定があるとき)は絵全体の左端に 1 つ
    const hasLeft = diagrams.some(d => d.anchors.some(a => a.rail === 'left'))
    this._leftColumn = hasLeft ? badgeWidth + _GAP * 2 : 0
    const boxes = this._paneBoxes(parts.length, this._leftColumn)
    this._panes = parts.map((part, i) => {
      const pane = boxes[i]!
      // 左に曲線の名前の余白
      const x = pane.x + 40
      const width = pane.width - 48
      const plot = {
        pressure: { x, width, ...this._plotY.pressure },
        flow: { x, width, ...this._plotY.flow }
      }
      return { part, d: diagrams[i]!, plot, left: pane.x, right: pane.x + pane.width }
    })
    this._drawFrame(mode)
    this._asideFields = new Set(this._panes.flatMap(pane => pane.d.aside))
    const signature = `${fields.join(',')}|${parts.length}`
    if (signature !== this._signature) {
      this._badgeWidth = badgeWidth
      this._rebuild(badges)
    }
    this._signature = signature
    this._curves.clear()
    this._marks.clear()
    this._leaders.clear()
    for (const pane of this._panes) {
      this._drawCurves(pane)
      this._drawMarks(pane, selected)
      this._placeBadges(pane)
    }
    this._placeLeftColumn()
    this._leaders.stroke({ width: 1, color: VENT_THEME.faint, alpha: 0.8 })
    this._placeAside()
    this._placeLegend()
    for (const item of badges) {
      const badge = this._badges.get(item.spec.field)
      if (badge) this._paint(badge, item, selected, nppvType)
    }
  }

  private _rebuild(items: PanelItem[]): void {
    this._badgeLayer.removeChildren().forEach(child => child.destroy({ children: true }))
    this._badges = new Map()
    for (const item of items) {
      const field = item.spec.field
      const root = new Container()
      root.eventMode = 'static'
      root.cursor = 'pointer'
      const w = this._badgeWidth
      const h = this._badgeHeight
      root.hitArea = new Rectangle(
        0,
        Math.min(0, (h - this._touch) / 2),
        w,
        Math.max(h, this._touch)
      )
      root.on('pointertap', () => this._onSelect(field))
      const bg = new Graphics()
      const label = makeLabel('', this._font.label, VENT_THEME.dim, true)
      label.position.set(8, 4)
      const value = new ValueUnit(this._font.value)
      value.position.set(8, h - 4)
      value.setMaxWidth(w - 16)
      root.addChild(bg, label, value)
      root.visible = false
      this._badgeLayer.addChild(root)
      this._badges.set(field, { field, root, bg, label, value })
    }
  }

  /** 時間・値 → ピクセル */
  private _px(pane: _Pane, plot: DiagramPlot, t: number, v: number): { x: number; y: number } {
    const box = pane.plot[plot]
    const d = pane.d
    const x = box.x + (t / d.duration) * box.width
    const y =
      plot === 'pressure'
        ? box.y + box.height - (v / d.pressureMax) * box.height
        : box.y + box.height / 2 - (v / d.flowMax) * (box.height / 2)
    // 軸の外(上下限の輪郭が大きいときなど)は枠の端に寄せる
    return { x, y: Math.min(box.y + box.height, Math.max(box.y, y)) }
  }

  private _drawCurves(pane: _Pane): void {
    const g = this._curves
    const d = pane.d
    // 流量の 0 の線
    const zl = this._px(pane, 'flow', 0, 0)
    const zr = this._px(pane, 'flow', d.duration, 0)
    g.moveTo(zl.x, zl.y).lineTo(zr.x, zr.y).stroke({ width: 1, color: VENT_THEME.zero })
    // 実際の 1 周期(模式の曲線の下に、白い細い線で)
    if (d.actual) {
      for (const plot of ['pressure', 'flow'] as const) {
        const points = plot === 'pressure' ? d.actual.pressure : d.actual.flow
        points.forEach((pt, i) => {
          const { x, y } = this._px(pane, plot, pt.t, pt.v)
          if (i === 0) g.moveTo(x, y)
          else g.lineTo(x, y)
        })
        g.stroke({ width: 2, color: _ACTUAL, alpha: 0.6 })
      }
    }
    for (const plot of ['pressure', 'flow'] as const) {
      const points = plot === 'pressure' ? d.pressure : d.flow
      points.forEach((pt, i) => {
        const { x, y } = this._px(pane, plot, pt.t, pt.v)
        if (i === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      })
      g.stroke({ width: 3, color: plot === 'pressure' ? VENT_THEME.paw : VENT_THEME.flow })
    }
  }

  private _drawMarks(pane: _Pane, selected: string | null): void {
    // 選んだ項目の飾りを最後に(上に)描く
    const ordered = [...pane.d.marks].sort(
      (a, b) => Number(a.field === selected) - Number(b.field === selected)
    )
    for (const m of ordered) this._drawMark(this._marks, pane, m, m.field === selected)
  }

  private _drawMark(g: Graphics, pane: _Pane, m: DiagramMark, on: boolean): void {
    const limit = m.tone === 'limit'
    const color = on ? VENT_THEME.selected : limit ? VENT_THEME.alarmHigh : VENT_THEME.dim
    const width = on ? 3 : limit ? 2 : 1.5
    switch (m.kind) {
      case 'outline': {
        _dashedPath(
          g,
          m.points.map(pt => this._px(pane, m.plot, pt.t, pt.v)),
          6,
          5
        )
        g.stroke({ width, color })
        return
      }
      case 'area': {
        m.points.forEach((pt, i) => {
          const { x, y } = this._px(pane, m.plot, pt.t, pt.v)
          if (i === 0) g.moveTo(x, y)
          else g.lineTo(x, y)
        })
        g.closePath().fill({
          color: on ? VENT_THEME.selected : VENT_THEME.flow,
          alpha: on ? 0.4 : 0.22
        })
        return
      }
      case 'level': {
        const a = this._px(pane, m.plot, m.t0, m.v)
        const b = this._px(pane, m.plot, m.t1, m.v)
        if (m.solid) g.moveTo(a.x, a.y).lineTo(b.x, b.y)
        else _dashed(g, a.x, a.y, b.x, b.y)
        g.stroke({ width, color, alpha: on || limit ? 1 : 0.7 })
        return
      }
      case 'span': {
        const a = this._px(pane, m.plot, m.t0, m.v)
        const b = this._px(pane, m.plot, m.t1, m.v)
        const box = pane.plot[m.plot]
        const y = Math.max(box.y + 4, Math.min(a.y, box.y + box.height - 4))
        const head = 7
        g.moveTo(a.x, y).lineTo(b.x, y)
        g.moveTo(a.x + head, y - head / 1.6)
          .lineTo(a.x, y)
          .lineTo(a.x + head, y + head / 1.6)
        g.moveTo(b.x - head, y - head / 1.6)
          .lineTo(b.x, y)
          .lineTo(b.x - head, y + head / 1.6)
        g.moveTo(a.x, y - 9).lineTo(a.x, y + 9)
        g.moveTo(b.x, y - 9).lineTo(b.x, y + 9)
        g.stroke({ width, color })
        return
      }
      case 'dot': {
        const { x, y } = this._px(pane, m.plot, m.t, m.v)
        g.circle(x, y, on ? 8 : 6)
          .stroke({ width: 2, color })
          .fill({ color, alpha: 0.35 })
        return
      }
    }
  }

  /** 札を段に並べ、曲線の上の場所へ線を引く。重なるときは右へずらし、はみ出したら左へ戻す */
  private _placeBadges(pane: _Pane): void {
    const leaders = this._leaders
    const w = this._badgeWidth
    const h = this._badgeHeight
    const { left, right } = pane
    for (const rail of _RAILS) {
      const anchors = pane.d.anchors
        .filter(a => a.rail === rail)
        .map(a => ({ a, p: this._px(pane, a.plot, a.t, a.v) }))
        .sort((x, y) => x.p.x - y.p.x)
      const xs = anchors.map(({ p }) => p.x - w / 2)
      for (let i = 0; i < xs.length; i++) {
        xs[i] = Math.max(xs[i]!, i === 0 ? left : xs[i - 1]! + w + _GAP)
      }
      for (let i = xs.length - 1; i >= 0; i--) {
        xs[i] = Math.min(xs[i]!, i === xs.length - 1 ? right - w : xs[i + 1]! - w - _GAP)
      }
      const y = this._railY[rail]
      anchors.forEach(({ a, p }, i) => {
        const badge = this._badges.get(a.field)
        if (!badge) return
        const x = Math.max(left, xs[i]!)
        badge.root.position.set(x, y)
        badge.root.visible = true
        // 札の縁(曲線に近い側)から曲線の上の場所へ
        const edgeY = p.y < y ? y : y + h
        const edgeX = Math.min(Math.max(p.x, x + 12), x + w - 12)
        leaders.moveTo(edgeX, edgeY).lineTo(p.x, p.y)
      })
    }
  }

  /**
   * 左の列(絵全体の左端): 圧の高さの設定を、その高さに合わせて縦に並べる(高い方が上)。重なれば下へずらし、はみ出したら上へ戻す。
   * 並べる範囲は上の段の上端から間の段の下端まで。線はその設定の区画の波形の左端のその高さへ
   * (区画の圧の目盛りはそろえてあるので、自発呼吸の区画の PS・IPAP の線は強制換気の区画を水平に横切って届く)
   */
  private _placeLeftColumn(): void {
    const first = this._panes[0]
    if (this._leftColumn === 0 || !first) return
    const w = this._badgeWidth
    const h = this._badgeHeight
    const anchors = this._panes
      .flatMap(pane =>
        pane.d.anchors
          .filter(a => a.rail === 'left')
          .map(a => ({ a, p: this._px(pane, a.plot, a.t, a.v) }))
      )
      .sort((x, y) => x.p.y - y.p.y)
    const top = this._railY.top
    const bottom = this._railY.middle + h
    const ys = anchors.map(({ p }) => p.y - h / 2)
    for (let i = 0; i < ys.length; i++) {
      ys[i] = Math.max(ys[i]!, i === 0 ? top : ys[i - 1]! + h + _GAP)
    }
    for (let i = ys.length - 1; i >= 0; i--) {
      ys[i] = Math.min(ys[i]!, i === ys.length - 1 ? bottom - h : ys[i + 1]! - h - _GAP)
    }
    const x = this._diagramX
    anchors.forEach(({ a, p }, i) => {
      const badge = this._badges.get(a.field)
      if (!badge) return
      const y = Math.max(top, ys[i]!)
      badge.root.position.set(x, y)
      badge.root.visible = true
      // 札の右の縁から、波形の左端のその高さへ
      const edgeY = Math.min(Math.max(p.y, y + 10), y + h - 10)
      this._leaders
        .moveTo(x + w, edgeY)
        .lineTo(x + w + 12, p.y)
        .lineTo(p.x, p.y)
    })
  }

  /** 絵の横の項目(PC は左の列・スマホは上の行) */
  private _placeAside(): void {
    const aside = [...this._asideFields]
    const box = this._asideBox
    const h = this._badgeHeight
    aside.forEach((field, i) => {
      const badge = this._badges.get(field)
      if (!badge) return
      if (this._wide) {
        badge.root.position.set(box.x + _GAP, box.y + _GAP + i * (h + _GAP))
      } else {
        const bw = (box.width - _GAP * (aside.length - 1)) / aside.length
        badge.root.position.set(box.x + i * (bw + _GAP), box.y)
      }
      badge.root.visible = true
    })
  }

  private _paint(badge: _Badge, item: PanelItem, selected: string | null, nppvType: string): void {
    const isSelected = badge.field === selected
    const inAside = this._asideFields.has(badge.field)
    const w =
      inAside && this._wide
        ? this._asideBox.width - _GAP * 2
        : inAside
          ? this._asideWidth()
          : this._badgeWidth
    const h = this._badgeHeight
    const border = isSelected
      ? VENT_THEME.selected
      : item.pending
        ? VENT_THEME.pending
        : VENT_THEME.border
    badge.bg
      .clear()
      .roundRect(0, 0, w, h, 8)
      .fill(isSelected ? 0x0f3b3a : VENT_THEME.cardRaised)
      .stroke({ width: isSelected || item.pending ? 3 : 1, color: border })
    badge.root.hitArea = new Rectangle(
      0,
      Math.min(0, (h - this._touch) / 2),
      w,
      Math.max(h, this._touch)
    )
    const label = fieldLabel(badge.field, this._t, nppvType)
    if (badge.label.text !== label) {
      badge.label.text = label
    }
    _fitWidth(badge.label, w - 16)
    badge.value.setMaxWidth(w - 16)
    const unit = displayUnit(item.spec).unit
    const value = item.value === undefined ? '--' : formatField(item.spec, item.value, this._t)
    badge.value.set(value, item.value === undefined ? '' : unit)
    badge.value.setColor(item.pending ? VENT_THEME.pending : VENT_THEME.text)
    badge.root.alpha = item.inactive ? 0.45 : 1
  }

  private _asideWidth(): number {
    const n = Math.max(1, this._asideFields.size)
    return (this._asideBox.width - _GAP * (n - 1)) / n
  }
}

function _fitWidth(text: Text, maxWidth: number): void {
  text.scale.set(1)
  const width = text.width
  if (width > maxWidth && width > 0) text.scale.set(maxWidth / width)
}

/** 破線(PixiJS v8 に破線が無いので、短い線を並べる) */
function _dashed(
  g: Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dash = 8,
  gap = 6
): void {
  const length = Math.hypot(x1 - x0, y1 - y0)
  if (length === 0) return
  for (let s = 0; s < length; s += dash + gap) {
    const e = Math.min(length, s + dash)
    g.moveTo(x0 + ((x1 - x0) * s) / length, y0 + ((y1 - y0) * s) / length)
    g.lineTo(x0 + ((x1 - x0) * e) / length, y0 + ((y1 - y0) * e) / length)
  }
}

/** 折れ線の破線(線分をまたいで破線の調子を続ける) */
function _dashedPath(
  g: Graphics,
  points: { x: number; y: number }[],
  dash: number,
  gap: number
): void {
  let drawing = true
  let left = dash
  for (let i = 1; i < points.length; i++) {
    let { x: x0, y: y0 } = points[i - 1]!
    const { x: x1, y: y1 } = points[i]!
    let length = Math.hypot(x1 - x0, y1 - y0)
    while (length > 0) {
      const step = Math.min(left, length)
      const x = x0 + ((x1 - x0) * step) / length
      const y = y0 + ((y1 - y0) * step) / length
      if (drawing) g.moveTo(x0, y0).lineTo(x, y)
      x0 = x
      y0 = y
      length -= step
      left -= step
      if (left <= 0) {
        drawing = !drawing
        left = drawing ? dash : gap
      }
    }
  }
}
