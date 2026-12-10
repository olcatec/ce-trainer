/** 自己調律の記録の画面。ホームから開く。3 つの問いに答えて記録する(正解は終了した後に出す) */
import { Container, type Text } from 'pixi.js'
import { RHYTHM_QUESTIONS } from '../rhythmOptions'
import type { Rhythm, View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { Tabs } from './tabs'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _TAB = 250

export class RhythmView extends Container {
  private readonly _tabs: Tabs[]
  private readonly _save: Button
  private readonly _status: Text
  private readonly _t: Translate
  /** 選んだ選択肢の位置(問いごと)。選んでいなければ -1 */
  private readonly _choice: number[] = RHYTHM_QUESTIONS.map(() => -1)
  private _saved: Rhythm | null = null

  constructor(t: Translate, actions: ScreenActions, onBack: () => void) {
    super()
    this._t = t
    const { pad, cards } = LAYOUT
    const width = SCREEN.width - pad * 2
    const title = makeLabel(t('自己調律の記録'), 17, THEME.text, true)
    title.position.set(20, 20)
    const note = makeLabel(
      t(
        '心電図・心内心電図と、波高テスト(低いレート)で確かめた結果を記録します。正解は終了した後に出します。'
      ),
      13,
      THEME.dim
    )
    note.position.set(20, 50)
    this.addChild(makeCard(width, cards.height), title, note)
    this._tabs = RHYTHM_QUESTIONS.map((question, row) => {
      const y = 92 + row * 56
      const label = makeLabel(t(question.label), 14, THEME.text, true)
      label.position.set(20, y + 9)
      const tabs = new Tabs(
        question.options.map(option => t(option.label)),
        _TAB,
        index => {
          this._choice[row] = index
          this._refresh()
        }
      )
      tabs.position.set(330, y)
      tabs.select(-1)
      this.addChild(label, tabs)
      return tabs
    })
    this._status = makeLabel('', 13, THEME.accentText, true)
    this._status.position.set(20, cards.height - 44)
    this._save = new Button({
      width: 200,
      height: 44,
      text: t('記録する'),
      variant: 'primary',
      onRelease: () => {
        const rhythm = this._rhythm()
        if (rhythm) actions.reportRhythm(rhythm)
      }
    })
    this._save.position.set(width - 412, cards.height - 56)
    const back = new Button({ width: 188, height: 44, text: t('ホームへ戻る'), onRelease: onBack })
    back.position.set(width - 200, cards.height - 56)
    this.addChild(this._status, this._save, back)
    this._refresh()
  }

  /** 3 つとも選んでいれば、所見にする */
  private _rhythm(): Rhythm | null {
    const [sinus, av, intrinsic] = RHYTHM_QUESTIONS
    const value = <Q extends (typeof RHYTHM_QUESTIONS)[number]>(question: Q, row: number) =>
      question.options[this._choice[row] ?? -1]?.value as Q['options'][number]['value'] | undefined
    const result = {
      sinus: value(sinus, 0),
      av_conduction: value(av, 1),
      intrinsic_ventricular: value(intrinsic, 2)
    }
    if (!result.sinus || !result.av_conduction || !result.intrinsic_ventricular) return null
    return result as Rhythm
  }

  private _refresh(): void {
    const rhythm = this._rhythm()
    const changed = JSON.stringify(rhythm) !== JSON.stringify(this._saved)
    this._save.setEnabled(rhythm !== null && changed)
    this._status.text = this._saved && !changed ? this._t('記録しました') : ''
  }

  update(view: View): void {
    if (JSON.stringify(view.reported_rhythm) === JSON.stringify(this._saved)) return
    this._saved = view.reported_rhythm
    this._refresh()
  }
}
