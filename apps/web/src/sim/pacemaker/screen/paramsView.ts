/**
 * 恒久の設定の画面。ホームから開く(閾値テストの画面とは別の動線)。波形は 1 つにして、広く使う。
 * 左: 分類の一覧。中: 分類ごとの項目と、説明・図。右: まだ送っていない変更の一覧と、プログラム・取り消し・戻る。
 * 変えた値は「プログラム」を押すまで機器へ送らない。
 */
import { Container, Graphics, type Text } from 'pixi.js'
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

/**
 * 縦画面(バーチャルペースメーカプログラマの「設定」)の並べ方。幅は論理の px。
 * 分類の一覧と、選んだ分類だけの画面を切り替える(2026-12-20 オーナー決定)
 */
export interface PortraitLayout {
  width: number
  /** 中身か画面の空きが変わって高さが変わったとき(キャンバスの高さを合わせる) */
  onResize(height: number): void
}

const _GAP = 12
const _PORTRAIT_LINES = 6
/** 縦画面の「まだ送っていない変更」の高さ: 見出し・行・ボタン */
const _PORTRAIT_SIDE = 52 + _PORTRAIT_LINES * 22 + 12 + 44 + 16
/** 縦画面の 1 画面の上の段(「‹ 一覧」と題のドロップダウン) */
const _HEAD = 56
/** 縦画面の 1 画面の下の段(変更の数・取り消し・プログラム) */
const _FOOT = 68
/** 縦画面の分類の一覧と、題から開く一覧の並べ方(2 列) */
const _DROPDOWN = { columns: 2, itemHeight: 60 }

export class ParamsView extends Container {
  private readonly _fields: Field[]
  private readonly _nav: ParamsNav
  /** 縦画面: 1 画面の題から開く一覧(2 列にして、1 画面の高さに収める。2026-12-20 オーナー指示) */
  private readonly _dropNav: ParamsNav | null = null
  private readonly _pages = new Map<Category, Container>()
  private readonly _extras: Record<Category, Extra>
  private readonly _lines: Text[]
  private readonly _program: Button
  private readonly _cancel: Button
  private readonly _back: Button | null
  private readonly _side: Container
  /** 縦画面: 1 画面の上の段・下の段・ドロップダウンの地 */
  private readonly _head = new Container()
  private readonly _foot = new Container()
  private readonly _shade = new Graphics()
  private _title: Button | null = null
  private _footCount: Text | null = null
  private readonly _titles = new Map<Category, string>()
  /** 縦画面: 一覧を出しているか(false なら選んだ分類の 1 画面)・1 画面の上に一覧を重ねているか */
  private _menu = true
  private _dropdown = false
  /** 縦画面: 画面の空きの高さ(論理の px。0 なら中身の高さだけ) */
  private _available = 0
  private _height = 0
  private readonly _t: Translate
  private readonly _portrait: PortraitLayout | null
  /** 縦画面: 分類ごとのページの高さと地(説明の行数が変わったら敷き直す) */
  private readonly _pageHeights = new Map<Category, number>()
  private readonly _cards = new Map<Category, Container>()
  private readonly _cardHeights = new Map<Category, number>()
  /** 縦画面: ページの幅と、分類の一覧の高さ */
  private _pageWidth = 0
  private _navHeight = 0
  private _selected: Category | null = null
  private _permanent: Settings
  private _view: View

  /**
   * onBack が null なら「ホームへ戻る」を出さない。portrait を渡すと縦画面の並べ方にする:
   * 初めは分類の一覧(1 列)と「まだ送っていない変更」・取り消し・プログラム。分類を押すと、その分類の項目と
   * 説明・図だけを画面いっぱいに出し、上に「‹ 一覧」と題のドロップダウン、下に取り消し・プログラムを置く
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
      ? _DROPDOWN
      : { columns: 1, itemHeight: fitItemHeight(shown.length, height) }
    const navH = portrait ? navHeight(shown.length, navLayout) : height
    this._pageWidth = width
    this._navHeight = navH
    for (const [category, title] of shown) this._titles.set(category, title)
    this._nav = new ParamsNav(
      portrait ? portrait.width : _NAV,
      navH,
      shown,
      category => this._select(category),
      navLayout
    )
    if (portrait) {
      this._dropNav = new ParamsNav(
        portrait.width,
        navHeight(shown.length, _DROPDOWN),
        shown,
        category => this._select(category),
        _DROPDOWN
      )
    }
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
    // 縦画面は、1 画面の下の段にも左に変更の数を出すので、短くして右に寄せる
    this._program = new Button({
      width: portrait ? 196 : inner - 122,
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

    if (portrait) this._buildPortraitFrame(portrait.width, t)
    this.addChild(...this._pages.values(), side)
    if (portrait) this.addChild(this._head, this._foot, this._shade)
    this.addChild(this._nav)
    if (this._dropNav) this.addChild(this._dropNav)
    this._refresh(false)
    this._select(shown[0]?.[0] ?? 'mode')
    // 縦画面は一覧から始める
    if (portrait) this._showMenu()
  }

  /** 縦画面の 1 画面の上の段(「‹ 一覧」・題のドロップダウン)と下の段(変更の数・取り消し・プログラム) */
  private _buildPortraitFrame(width: number, t: Translate): void {
    const back = new Button({
      width: 104,
      height: 44,
      text: t('‹ 一覧'),
      onRelease: () => this._showMenu()
    })
    back.position.set(0, 4)
    this._title = new Button({
      width: width - 116,
      height: 44,
      text: '',
      onRelease: () => this._setDropdown(!this._dropdown)
    })
    this._title.position.set(116, 4)
    this._head.addChild(back, this._title)
    this._footCount = makeLabel('', 14, THEME.faint, true)
    this._footCount.anchor.set(0, 0.5)
    this._footCount.position.set(16, _FOOT / 2)
    this._foot.addChild(makeCard(width, _FOOT), this._footCount)
    // ドロップダウンを開いている間は、ページを暗くし、押すと閉じる
    this._shade.eventMode = 'static'
    this._shade.on('pointertap', () => this._setDropdown(false))
  }

  /** 縦画面: 分類の一覧を出す */
  private _showMenu(): void {
    this._menu = true
    this._dropdown = false
    this._layoutPortrait()
  }

  private _setDropdown(open: boolean): void {
    this._dropdown = open
    this._layoutPortrait()
  }

  /** 縦画面: 画面の空きの高さ(論理の px)。1 画面は、空きいっぱいに広げる */
  setAvailableHeight(height: number): void {
    if (!this._portrait || Math.abs(height - this._available) < 1) return
    this._available = height
    this._layoutPortrait()
  }

  /** 分類の項目を左から並べ、入りきらなければ次の行へ。下に説明・図を置く */
  private _page(category: Category, title: string, width: number, height: number): Container {
    const page = new Container()
    if (!this._portrait) page.x = _NAV + LAYOUT.pad
    // 縦画面は題を上の段のドロップダウンに出すので、ページには題を置かない。中身を並べてから高さを測って地を敷く
    const top = this._portrait ? 20 : 56
    if (!this._portrait) {
      const heading = makeLabel(title, 17, THEME.text, true)
      heading.position.set(20, 18)
      page.addChild(makeCard(width, height), heading)
    }
    let x = 20
    let y = top
    const fields = this._fields.filter(item => item.category === category)
    const atrial = fields.filter(field => field.prefix === 'A ')
    const ventricular = fields.filter(field => field.prefix === 'V ')
    if (this._portrait && atrial.length && ventricular.length) {
      // 縦画面: 心房と心室の両方がある分類(出力と感度)は、左の列に心房、右の列に心室を同じ順で並べる
      const rows = Math.max(atrial.length, ventricular.length)
      for (let row = 0; row < rows; row++) {
        for (const [column, field] of [atrial[row], ventricular[row]].entries()) {
          if (!field) continue
          field.control.position.set(20 + column * (field.control.width + 16), y + row * 84)
          page.addChild(field.control)
        }
      }
      y += (rows - 1) * 84
      for (const field of fields.filter(
        item => !atrial.includes(item) && !ventricular.includes(item)
      )) {
        y += 84
        field.control.position.set(20, y)
        page.addChild(field.control)
      }
    } else {
      for (const field of fields) {
        if (x > 20 && x + field.control.width > width - 20) {
          x = 20
          y += 84
        }
        field.control.position.set(x, y)
        page.addChild(field.control)
        x += field.control.width + 16
      }
    }
    const extra = this._extras[category]
    extra.node.position.set(20, y + 96)
    page.addChild(extra.node)
    return page
  }

  /**
   * 縦画面: ページごとに、説明・図の下端までの高さを測る。
   * 値を変えると説明の行数が変わるので、そのたびに測り直す(図は上が空いているので、大きさではなく下端で測る)
   */
  private _measure(): void {
    let changed = false
    for (const [category] of this._pages) {
      const extra = this._extras[category].node
      const pageHeight = Math.ceil(extra.y + extra.getLocalBounds().maxY + 24)
      if (this._pageHeights.get(category) === pageHeight) continue
      this._pageHeights.set(category, pageHeight)
      changed = true
    }
    if (changed) this._layoutPortrait()
  }

  /**
   * 縦画面: 一覧か 1 画面かで並べ直し、キャンバスの高さを合わせる。
   * 1 画面は、画面の空きいっぱいまで地を伸ばし、下の段を下端に置く(中身のほうが長ければ中身に合わせる)
   */
  private _layoutPortrait(): void {
    const portrait = this._portrait
    const category = this._selected
    if (!portrait || !category) return
    const menu = this._menu
    for (const [key, page] of this._pages) page.visible = !menu && key === category
    this._head.visible = !menu
    this._foot.visible = !menu
    let height: number
    if (menu) {
      this._nav.y = 0
      this._side.visible = true
      this._side.addChild(this._cancel, this._program)
      this._placeButtons(_PORTRAIT_SIDE - 56)
      this._side.y = this._navHeight + _GAP
      height = Math.max(this._available, this._side.y + _PORTRAIT_SIDE)
      this._shade.clear()
      this._shade.visible = false
      this._nav.visible = true
      if (this._dropNav) this._dropNav.visible = false
    } else {
      this._side.visible = false
      const content = this._pageHeights.get(category) ?? 0
      const fill = this._available - _HEAD - _GAP - _FOOT
      const cardHeight = Math.max(content, fill)
      const page = this._pages.get(category)
      if (page) {
        page.y = _HEAD
        if (this._cardHeights.get(category) !== cardHeight) {
          this._cards.get(category)?.destroy()
          const card = makeCard(this._pageWidth, cardHeight)
          this._cards.set(category, card)
          this._cardHeights.set(category, cardHeight)
          page.addChildAt(card, 0)
        }
      }
      this._foot.y = _HEAD + cardHeight + _GAP
      this._foot.addChild(this._cancel, this._program)
      this._placeButtons((_FOOT - 44) / 2)
      height = this._foot.y + _FOOT
      this._title?.setText(`${this._titles.get(category) ?? ''}  ▾`)
      // ドロップダウン: 上の段の下に 2 列の一覧を重ね、残りを暗くする
      this._nav.visible = false
      if (this._dropNav) {
        this._dropNav.visible = this._dropdown
        this._dropNav.y = _HEAD
      }
      this._shade.visible = this._dropdown
      this._shade.clear()
      if (this._dropdown)
        this._shade.rect(0, _HEAD, this._pageWidth, height - _HEAD).fill({ color: 0, alpha: 0.7 })
    }
    if (height !== this._height) {
      this._height = height
      portrait.onResize(height)
    }
  }

  /** 縦画面: 取り消し・プログラムを右に寄せて並べる(一覧の下の札と、1 画面の下の段で同じ位置) */
  private _placeButtons(y: number): void {
    const right = this._pageWidth - 12
    this._program.position.set(right - 196, y)
    this._cancel.position.set(right - 196 - 8 - 110, y)
  }

  private _select(category: Category): void {
    this._nav.select(category)
    this._dropNav?.select(category)
    this._selected = category
    if (this._portrait) {
      this._menu = false
      this._dropdown = false
      this._layoutPortrait()
    } else for (const [key, page] of this._pages) page.visible = key === category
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
    if (this._footCount) {
      this._footCount.text =
        changed.length > 0
          ? this._t('変更 {count} 件', { count: changed.length })
          : this._t('変更はありません')
      this._footCount.style.fill = changed.length > 0 ? THEME.warn : THEME.faint
    }
    this._program.setEnabled(!testing && changed.length > 0)
    this._cancel.setEnabled(!testing && changed.length > 0)
    const pending = this._pending()
    for (const [category] of this._pages) {
      const fields = this._fields.filter(field => field.category === category)
      const count = fields.filter(field => changed.includes(field)).length
      const summary = categorySummary(category, pending, this._view.has_a_lead, this._t)
      this._nav.setStatus(category, summary, count)
      this._dropNav?.setStatus(category, summary, count)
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
