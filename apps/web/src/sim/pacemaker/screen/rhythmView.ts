/**
 * 所見の記録の画面。ホームから開く。正解は終了した後に出す。
 * 左: 心房の調律・房室伝導・自己の心室の拍(横に並んだ選択肢)。右: 機器・リードの問題(3 × 3 の選択肢)
 */
import { Container, type Text } from 'pixi.js'
import { RHYTHM_QUESTIONS } from '../rhythmOptions'
import type { Rhythm, View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { Tabs } from './tabs'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _LEFT = 620
const _GRID = { x: 660, columns: 3, width: 188, height: 40 }

export class RhythmView extends Container {
  private readonly _save: Button
  private readonly _status: Text
  private readonly _problems: Button[] = []
  private readonly _t: Translate
  /** 選んだ選択肢の位置(問いごと)。選んでいなければ -1 */
  private readonly _choice: number[] = RHYTHM_QUESTIONS.map(() => -1)
  private _saved: Rhythm | null = null

  constructor(t: Translate, actions: ScreenActions, onBack: () => void) {
    super()
    this._t = t
    const { pad, cards } = LAYOUT
    const width = SCREEN.width - pad * 2
    const title = makeLabel(t('所見の記録'), 17, THEME.text, true)
    title.position.set(20, 16)
    const note = makeLabel(
      t(
        '心電図・心内心電図・機器の記録と、テストで確かめた結果を記録します。正解は終了した後に出します。'
      ),
      12,
      THEME.dim
    )
    note.position.set(170, 21)
    this.addChild(makeCard(width, cards.height), title, note)
    const [sinus, av, intrinsic, problem] = RHYTHM_QUESTIONS
    ;[sinus, av, intrinsic].forEach((question, row) => {
      const y = 56 + row * 64
      const label = makeLabel(t(question.label), 13, THEME.dim, true)
      label.position.set(20, y)
      const options = question.options.map(option => t(option.label))
      const tabs = new Tabs(options, Math.floor((_LEFT - 20) / options.length), index => {
        this._choice[row] = index
        this._refresh()
      })
      tabs.position.set(20, y + 20)
      tabs.select(-1)
      this.addChild(label, tabs)
    })
    const problemLabel = makeLabel(t(problem.label), 13, THEME.dim, true)
    problemLabel.position.set(_GRID.x, 56)
    this.addChild(problemLabel)
    problem.options.forEach((option, index) => {
      const button = new Button({
        width: _GRID.width,
        height: _GRID.height,
        text: t(option.label),
        fontSize: 13,
        onRelease: () => {
          this._choice[3] = index
          this._refresh()
        }
      })
      button.position.set(
        _GRID.x + (index % _GRID.columns) * (_GRID.width + 8),
        76 + Math.floor(index / _GRID.columns) * (_GRID.height + 8)
      )
      this._problems.push(button)
      this.addChild(button)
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

  /** 4 つとも選んでいれば、所見にする */
  private _rhythm(): Rhythm | null {
    const [sinus, av, intrinsic, problem] = RHYTHM_QUESTIONS
    const pick = <Q extends (typeof RHYTHM_QUESTIONS)[number]>(question: Q, row: number) =>
      question.options[this._choice[row] ?? -1]?.value as Q['options'][number]['value'] | undefined
    const result = {
      sinus: pick(sinus, 0),
      av_conduction: pick(av, 1),
      intrinsic_ventricular: pick(intrinsic, 2),
      problem: pick(problem, 3)
    }
    if (
      !result.sinus ||
      !result.av_conduction ||
      !result.intrinsic_ventricular ||
      !result.problem
    ) {
      return null
    }
    return result as Rhythm
  }

  private _refresh(): void {
    this._problems.forEach((button, index) => button.setActive(index === this._choice[3]))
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
