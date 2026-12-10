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
import { categorySummary, categoryTitles, ParamsNav } from './paramsNav'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _NAV = 210
const _SIDE = 330
const _MAX_LINES = 12

export class ParamsView extends Container {
  private readonly _fields: Field[]
  private readonly _nav: ParamsNav
  private readonly _pages = new Map<Category, Container>()
  private readonly _extras: Record<Category, Extra>
  private readonly _lines: Text[]
  private readonly _program: Button
  private readonly _cancel: Button
  private readonly _back: Button
  private readonly _t: Translate
  private _permanent: Settings
  private _view: View

  constructor(view: View, t: Translate, actions: ScreenActions, onBack: () => void) {
    super()
    this._t = t
    this._view = view
    this._permanent = view.permanent
    const { pad, compact } = LAYOUT
    const height = compact.height
    const width = SCREEN.width - pad * 2 - _NAV - _SIDE - pad * 2
    this._fields = buildFields(view, t, () => this._refresh(false))
    this._extras = buildExtras(width - 40, height - 250, t)
    const titles = categoryTitles(t, view.has_a_lead)
    const shown = titles.filter(([category]) =>
      this._fields.some(field => field.category === category)
    )
    this._nav = new ParamsNav(_NAV, height, shown, category => this._select(category))
    for (const [category, title] of shown)
      this._pages.set(category, this._page(category, title, width, height))

    const side = new Container()
    side.x = _NAV + width + pad * 2
    const sideTitle = makeLabel(t('まだ送っていない変更'), 15, THEME.text, true)
    sideTitle.position.set(20, 18)
    this._lines = Array.from({ length: _MAX_LINES }, (_, index) => {
      const line = makeLabel('', 13, THEME.warn, true)
      line.position.set(20, 52 + index * 24)
      return line
    })
    const inner = _SIDE - 24
    this._cancel = new Button({
      width: 110,
      height: 44,
      text: t('取り消し'),
      onRelease: () => {
        for (const field of this._fields) field.control.setValue(field.read(this._permanent))
        this._refresh(false)
      }
    })
    this._cancel.position.set(12, height - 112)
    this._program = new Button({
      width: inner - 122,
      height: 44,
      text: t('プログラム'),
      variant: 'primary',
      onRelease: () => actions.program(this._changes())
    })
    this._program.position.set(134, height - 112)
    this._back = new Button({
      width: inner,
      height: 44,
      text: t('ホームへ戻る'),
      onRelease: onBack
    })
    this._back.position.set(12, height - 56)
    side.addChild(
      makeCard(_SIDE, height),
      sideTitle,
      ...this._lines,
      this._cancel,
      this._program,
      this._back
    )

    this.addChild(this._nav, ...this._pages.values(), side)
    this._select(shown[0]?.[0] ?? 'mode')
    this._refresh(false)
  }

  /** 分類の項目を左から並べ、入りきらなければ次の行へ。下に説明・図を置く */
  private _page(category: Category, title: string, width: number, height: number): Container {
    const page = new Container()
    page.x = _NAV + LAYOUT.pad
    const heading = makeLabel(title, 17, THEME.text, true)
    heading.position.set(20, 18)
    page.addChild(makeCard(width, height), heading)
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

  private _select(category: Category): void {
    for (const [key, page] of this._pages) page.visible = key === category
    this._nav.select(category)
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
    if (texts.length > _MAX_LINES) {
      texts.splice(
        _MAX_LINES - 1,
        texts.length,
        this._t('ほか {count} 件', { count: texts.length - _MAX_LINES + 1 })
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
