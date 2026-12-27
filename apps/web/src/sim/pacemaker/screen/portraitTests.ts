/**
 * バーチャルペースメーカプログラマの縦画面の「テスト」(2026-12-21 オーナー決定: 4 つ目のタブ)。
 * 一覧(いまの設定と測定値・部屋ごとの「閾値を測る / 波高を測る」)と、選んだテストの 1 画面を切り替える。
 * 1 画面の部品は横画面の閾値テスト・波高テストと同じ(ActionCard・WorkCard・SensingView)を縦に積む。
 * 閾値テストは「押している間テスト」を上に置き、波形の下の空きに入るようにする(条件はその下)
 */
import { Container, type Text } from 'pixi.js'
import { formatMillivolts } from '../format'
import type { Chamber, View } from '../types'
import { ActionCard } from './actionCard'
import type { ScreenActions, Translate } from './actions'
import { OutputCard } from './outputCard'
import { SensingView } from './sensingView'
import { LAYOUT, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'
import { WorkCard } from './workCard'

export type PortraitTestActions = Pick<
  ScreenActions,
  'startTest' | 'stopTest' | 'report' | 'startSensing' | 'stopSensing'
>

type Page = 'list' | 'test' | 'sensing'

/** 上の段(「‹ 一覧」とテストの名前) */
const _HEAD = 56
const _OUTPUT_HEIGHT = 312
const _ACTION_HEIGHT = 272
/** 一覧のテストのカード: 題の下に、部屋ごとの 1 行 */
const _ROW = 80

export class PortraitTestsView extends Container {
  private readonly _t: Translate
  private readonly _width: number
  private readonly _onResize: (height: number) => void
  private readonly _list = new Container()
  private readonly _page = new Container()
  private readonly _output: OutputCard
  private readonly _waves: Partial<Record<Chamber, Text>> = {}
  private readonly _back: Button
  private readonly _title: Text
  private readonly _threshold = new Container()
  private readonly _work: WorkCard
  private readonly _action: ActionCard
  private readonly _sensing: SensingView
  private _view: View
  private _current: Page = 'list'
  private _available = 0
  private _height = 0
  /** 一覧の高さ */
  private readonly _listHeight: number

  constructor(
    view: View,
    t: Translate,
    actions: PortraitTestActions,
    width: number,
    onResize: (height: number) => void,
    /** 一覧と 1 画面を切り替えた(ページの位置を中身の頭に戻すため) */
    private readonly _onPage: () => void = () => {}
  ) {
    super()
    this._t = t
    this._view = view
    this._width = width
    this._onResize = onResize
    const { pad } = LAYOUT
    const inner = width - pad * 2

    // 一覧: いまの設定と測定値、部屋ごとのテストの入口
    this._output = new OutputCard(inner, _OUTPUT_HEIGHT, view, t)
    this._output.position.set(pad, pad)
    const chambers: Chamber[] = view.has_a_lead ? ['a', 'v'] : ['v']
    const tests = new Container()
    tests.position.set(pad, pad * 2 + _OUTPUT_HEIGHT)
    tests.addChild(makeCard(inner, 48 + chambers.length * _ROW))
    const testsTitle = makeLabel(t('テスト'), 13, THEME.dim)
    testsTitle.position.set(20, 16)
    tests.addChild(testsTitle)
    chambers.forEach((chamber, row) => {
      const y = 44 + row * _ROW
      const label = makeLabel(chamber === 'a' ? t('心房') : t('心室'), 16, THEME.text, true)
      label.position.set(20, y + 10)
      const buttons: [string, () => void][] = [
        [t('閾値を測る'), () => this._open('test', chamber)],
        [t('波高を測る'), () => this._open('sensing', chamber)]
      ]
      const buttonWidth = (inner - 88 - 20 - 12) / 2
      buttons.forEach(([text, onRelease], index) => {
        const button = new Button({ width: buttonWidth, height: 44, text, onRelease })
        button.position.set(88 + index * (buttonWidth + 12), y)
        tests.addChild(button)
      })
      // 測った波高は、その部屋の「波高を測る」の下に出す(閾値は上のいまの設定の表にある)
      const wave = makeLabel('', 12, THEME.dim)
      wave.anchor.set(1, 0)
      wave.position.set(inner - 20, y + 52)
      this._waves[chamber] = wave
      tests.addChild(label, wave)
    })
    this._list.addChild(this._output, tests)
    this._listHeight = pad * 3 + _OUTPUT_HEIGHT + 48 + chambers.length * _ROW

    // 1 画面: 上の段と、閾値テスト・波高テストの中身
    this._back = new Button({
      width: 104,
      height: 44,
      text: t('‹ 一覧'),
      onRelease: () => this._open('list')
    })
    this._back.position.set(pad, pad)
    this._title = makeLabel('', 17, THEME.text, true)
    this._title.anchor.set(0, 0.5)
    this._title.position.set(pad + 120, pad + 22)
    this._work = new WorkCard(
      inner,
      WorkCard.heightFor(2),
      view,
      t,
      () => this._action.update(this._view),
      step => this._action.setReportStep(step),
      2,
      true
    )
    this._action = new ActionCard(
      inner,
      _ACTION_HEIGHT,
      view,
      t,
      actions,
      () => this._work.testParams(),
      null
    )
    this._work.y = _ACTION_HEIGHT + pad
    this._threshold.addChild(this._action, this._work)
    this._sensing = new SensingView(view, t, actions, null, { width: inner })
    for (const item of [this._threshold, this._sensing]) item.position.set(pad, pad + _HEAD)
    this._page.addChild(this._back, this._title, this._threshold, this._sensing)

    this.addChild(this._list, this._page)
    this._open('list')
    this.update(view)
  }

  private _contentHeight(): number {
    const { pad } = LAYOUT
    switch (this._current) {
      case 'list':
        return this._listHeight
      case 'test':
        return pad + _HEAD + _ACTION_HEIGHT + pad + WorkCard.heightFor(2) + pad
      case 'sensing':
        return pad + _HEAD + SensingView.stackedHeight() + pad
    }
  }

  private _open(page: Page, chamber?: Chamber): void {
    this._current = page
    if (chamber && page === 'test') {
      this._work.setChamber(chamber)
      this._action.update(this._view)
      this._title.text = chamber === 'a' ? this._t('心房の閾値テスト') : this._t('心室の閾値テスト')
    }
    if (chamber && page === 'sensing') {
      this._sensing.setChamber(chamber)
      this._sensing.update(this._view)
      this._title.text = chamber === 'a' ? this._t('心房の波高テスト') : this._t('心室の波高テスト')
    }
    this._list.visible = page === 'list'
    this._page.visible = page !== 'list'
    this._threshold.visible = page === 'test'
    this._sensing.visible = page === 'sensing'
    this._layout()
    this._onPage()
  }

  /** いま出している画面(確かめ用) */
  get page(): Page {
    return this._current
  }

  /** 波形の下の空きの高さ(論理の px)。中身が短くても、この高さまで地を広げる */
  setAvailableHeight(height: number): void {
    if (Math.abs(height - this._available) < 1) return
    this._available = height
    this._layout()
  }

  private _layout(): void {
    const height = Math.ceil(Math.max(this._contentHeight(), this._available))
    if (height === this._height) return
    this._height = height
    this._onResize(height)
  }

  /** 「押している間テスト」を押したままなら離す(ページを送って指の追いかけが切れたとき) */
  releaseHold(): void {
    this._action.releaseHold()
  }

  update(view: View): void {
    this._view = view
    this._output.update(view)
    this._work.update(view)
    this._action.update(view)
    this._sensing.update(view)
    // テストの間は一覧へ戻らない(横画面の「ホームへ戻る」と同じ)
    this._back.setEnabled(view.test === null && view.sensing === null)
    for (const [chamber, label] of Object.entries(this._waves) as [Chamber, Text][]) {
      const measured = view[`measured_${chamber}_uv`]
      label.text = this._t('測定した波高 {value}', {
        value: measured === null ? '—' : formatMillivolts(measured)
      })
    }
  }
}
