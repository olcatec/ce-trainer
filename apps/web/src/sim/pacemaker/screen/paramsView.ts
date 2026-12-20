/**
 * 恒久の設定の画面。ホームから開く(閾値テストの画面とは別の動線)。波形は 1 つにして、広く使う。
 * 左: 分類の一覧。中: 分類ごとの項目と、説明・図。右: まだ送っていない変更の一覧と、プログラム・取り消し・戻る。
 * 変えた値は「プログラム」を押すまで機器へ送らない。
 */
import { Container, type Text } from 'pixi.js'
import type { Settings, SettingsChange, View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { buildExtras, type Extra } from './paramsExtras'
import type { Category, Field } from './fieldKit'
import { buildFields } from './paramsFields'
import { categorySummary, categoryTitles, fitItemHeight, navHeight, ParamsNav } from './paramsNav'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _NAV = 210
const _SIDE = 330
const _MAX_LINES = 12

/** 縦画面(バーチャルペースメーカーの「設定」)の並べ方。幅は論理の px */
export interface PortraitLayout {
  width: number
  /** 分類を選び直して高さが変わったとき(キャンバスの高さを合わせる) */
  onResize(height: number): void
}

const _GAP = 12
const _PORTRAIT_LINES = 6
/** 縦画面の「まだ送っていない変更」の高さ: 見出し・行・ボタン */
const _PORTRAIT_SIDE = 52 + _PORTRAIT_LINES * 22 + 12 + 44 + 16

export class ParamsView extends Container {
  private readonly _fields: Field[]
  private readonly _nav: ParamsNav
  private readonly _pages = new Map<Category, Container>()
  private readonly _extras: Record<Category, Extra>
  private readonly _lines: Text[]
  private readonly _program: Button
  private readonly _cancel: Button
  private readonly _back: Button | null
  private readonly _side: Container
  private readonly _t: Translate
  private readonly _portrait: PortraitLayout | null
  /** 縦画面: 分類ごとのページの高さと地(説明の行数が変わったら敷き直す) */
  private readonly _pageHeights = new Map<Category, number>()
  private readonly _cards = new Map<Category, Container>()
  /** 縦画面: ページの幅と、ページを置く高さ(分類の一覧の下) */
  private _pageWidth = 0
  private _pageTop = 0
  private _selected: Category | null = null
  private _permanent: Settings
  private _view: View

  /**
   * onBack が null なら「ホームへ戻る」を出さない。portrait を渡すと縦画面の並べ方にする:
   * 上に分類(2 列)、その下に項目と説明・図、いちばん下に「まだ送っていない変更」と取り消し・プログラム
   */
  constructor(
    view: View,
    t: Translate,
    actions: Pick<ScreenActions, 'program'>,
    onBack: (() => void) | null,
    portrait: PortraitLayout | null = null
  ) {
    super()
    this._t = t
    this._view = view
    this._permanent = view.permanent
    this._portrait = portrait
    const { pad, compact } = LAYOUT
    const height = portrait ? 0 : compact.height
    const width = portrait ? portrait.width : SCREEN.width - pad * 2 - _NAV - _SIDE - pad * 2
    this._fields = buildFields(
      view,
      t,
      () => this._refresh(false),
      portrait ? { modeTabWidth: 60 } : {}
    )
    this._extras = buildExtras(width - 40, portrait ? 260 : height - 250, t, portrait !== null)
    const titles = categoryTitles(t, view.has_a_lead)
    const shown = titles.filter(([category]) =>
      this._fields.some(field => field.category === category)
    )
    const navLayout = portrait
      ? { columns: 2, itemHeight: 60 }
      : { columns: 1, itemHeight: fitItemHeight(shown.length, height) }
    const navH = portrait && navLayout ? navHeight(shown.length, navLayout) : height
    this._pageWidth = width
    this._pageTop = navH + _GAP
    this._nav = new ParamsNav(
      portrait ? portrait.width : _NAV,
      navH,
      shown,
      category => this._select(category),
      navLayout
    )
    for (const [category, title] of shown)
      this._pages.set(category, this._page(category, title, width, height))

    const side = new Container()
    this._side = side
    const sideWidth = portrait ? portrait.width : _SIDE
    const sideHeight = portrait ? _PORTRAIT_SIDE : height
    if (!portrait) side.x = _NAV + width + pad * 2
    const sideTitle = makeLabel(t('まだ送っていない変更'), 15, THEME.text, true)
    sideTitle.position.set(20, 18)
    const maxLines = portrait ? _PORTRAIT_LINES : _MAX_LINES
    this._lines = Array.from({ length: maxLines }, (_, index) => {
      const line = makeLabel('', 13, THEME.warn, true)
      line.position.set(20, 52 + index * (portrait ? 22 : 24))
      return line
    })
    const inner = sideWidth - 24
    this._cancel = new Button({
      width: 110,
      height: 44,
      text: t('取り消し'),
      onRelease: () => {
        for (const field of this._fields) field.control.setValue(field.read(this._permanent))
        this._refresh(false)
      }
    })
    this._program = new Button({
      width: inner - 122,
      height: 44,
      text: t('プログラム'),
      variant: 'primary',
      onRelease: () => actions.program(this._changes())
    })
    // 縦画面は「ホームへ戻る」が無いので、取り消し・プログラムをいちばん下に置く
    const buttonsY = portrait ? sideHeight - 56 : height - 112
    this._cancel.position.set(12, buttonsY)
    this._program.position.set(134, buttonsY)
    this._back = onBack
      ? new Button({ width: inner, height: 44, text: t('ホームへ戻る'), onRelease: onBack })
      : null
    this._back?.position.set(12, height - 56)
    side.addChild(makeCard(sideWidth, sideHeight), sideTitle, ...this._lines, this._cancel)
    side.addChild(this._program)
    if (this._back) side.addChild(this._back)

    this.addChild(this._nav, ...this._pages.values(), side)
    this._refresh(false)
    this._select(shown[0]?.[0] ?? 'mode')
  }

  /** 分類の項目を左から並べ、入りきらなければ次の行へ。下に説明・図を置く */
  private _page(category: Category, title: string, width: number, height: number): Container {
    const page = new Container()
    if (!this._portrait) page.x = _NAV + LAYOUT.pad
    const heading = makeLabel(title, 17, THEME.text, true)
    heading.position.set(20, 18)
    // 縦画面は、中身を並べてから高さを測って地を敷く(_measure)
    if (!this._portrait) page.addChild(makeCard(width, height))
    page.addChild(heading)
    let x = 20
    let y = 56
    for (const field of this._fields.filter(item => item.category === category)) {
      if (x > 20 && x + field.control.width > width - 20) {
        x = 20
        y += 84
      }
      field.control.position.set(x, y)
      page.addChild(field.control)
      x += field.control.width + 16
    }
    const extra = this._extras[category]
    extra.node.position.set(20, y + 96)
    page.addChild(extra.node)
    return page
  }

  /**
   * 縦画面: ページごとに、説明・図の下端まで測って地を敷き、ページを分類の下に置く。
   * 値を変えると説明の行数が変わるので、そのたびに測り直す(図は上が空いているので、大きさではなく下端で測る)
   */
  private _measure(): void {
    let changed = false
    for (const [category, page] of this._pages) {
      const extra = this._extras[category].node
      const pageHeight = Math.ceil(extra.y + extra.getLocalBounds().maxY + 24)
      page.y = this._pageTop
      if (this._pageHeights.get(category) === pageHeight) continue
      this._pageHeights.set(category, pageHeight)
      this._cards.get(category)?.destroy()
      const card = makeCard(this._pageWidth, pageHeight)
      this._cards.set(category, card)
      page.addChildAt(card, 0)
      changed = true
    }
    if (changed) this._placeSide()
  }

  /** 縦画面: 「まだ送っていない変更」を、いま出しているページの下に置き、キャンバスの高さを合わせる */
  private _placeSide(): void {
    const portrait = this._portrait
    const category = this._selected
    if (!portrait || !category) return
    this._side.y = this._pageTop + (this._pageHeights.get(category) ?? 0) + _GAP
    portrait.onResize(this._side.y + _PORTRAIT_SIDE)
  }

  private _select(category: Category): void {
    for (const [key, page] of this._pages) page.visible = key === category
    this._nav.select(category)
    this._selected = category
    this._placeSide()
  }

  /** まだ送っていない値を当てた設定 */
  private _pending(): Settings {
    const pending = { ...this._permanent }
    Object.assign(pending, this._changes())
    return pending
  }

  /** 恒久の設定と違う項目だけを集める */
  private _changes(): SettingsChange {
    const change: Record<string, unknown> = {}
    for (const field of this._fields) {
      if (field.control.value !== field.read(this._permanent))
        change[field.key] = field.write(field.control.value)
    }
    return change
  }

  private _refresh(testing: boolean): void {
    const changed = this._fields.filter(
      field => field.control.value !== field.read(this._permanent)
    )
    for (const field of this._fields) {
      const old = field.read(this._permanent)
      field.control.setPending(
        field.control.value !== old,
        this._t('いま {value}', { value: field.format(old) })
      )
      field.control.setEnabled(!testing)
    }
    const texts = changed.map(
      field =>
        `${field.title}   ${field.format(field.read(this._permanent))} → ${field.format(field.control.value)}`
    )
    const maxLines = this._lines.length
    if (texts.length > maxLines) {
      texts.splice(
        maxLines - 1,
        texts.length,
        this._t('ほか {count} 件', { count: texts.length - maxLines + 1 })
      )
    }
    this._lines.forEach((line, index) => {
      line.text = texts[index] ?? (index === 0 ? this._t('変更はありません') : '')
      line.style.fill = texts.length > 0 ? THEME.warn : THEME.faint
    })
    this._program.setEnabled(!testing && changed.length > 0)
    this._cancel.setEnabled(!testing && changed.length > 0)
    const pending = this._pending()
    for (const [category] of this._pages) {
      const fields = this._fields.filter(field => field.category === category)
      const count = fields.filter(field => changed.includes(field)).length
      this._nav.setStatus(
        category,
        categorySummary(category, pending, this._view.has_a_lead, this._t),
        count
      )
      this._extras[category].update(pending, this._view)
    }
    if (this._portrait) this._measure()
  }

  update(view: View): void {
    this._view = view
    // 送っていない変更はそのまま残し、変えていない項目だけ恒久の設定に合わせる
    for (const field of this._fields) {
      if (field.control.value === field.read(this._permanent))
        field.control.setValue(field.read(view.permanent))
    }
    this._permanent = view.permanent
    this._refresh(view.test !== null || view.sensing !== null)
  }
}
