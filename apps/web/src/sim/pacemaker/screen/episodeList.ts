/** エピソードの画面の左の一覧(押すと右に保存波形)。下にホームへ戻る */
import { Container, Graphics, Rectangle } from 'pixi.js'
import type { Episode } from '../scenarioDoc'
import type { Translate } from './actions'
import { episodeKindName, formatDuration } from './homeEvents'
import { THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _ROW_HEIGHT = 76

export class EpisodeList extends Container {
  private readonly _rows: Graphics[] = []
  private readonly _width: number

  constructor(
    width: number,
    height: number,
    episodes: Episode[],
    t: Translate,
    onSelect: (index: number) => void,
    onBack: () => void
  ) {
    super()
    this._width = width
    const title = makeLabel(t('エピソード'), 16, THEME.text, true)
    title.position.set(20, 14)
    this.addChild(makeCard(width, height), title)
    episodes.forEach((episode, index) => {
      const row = new Container()
      row.position.set(12, 48 + index * (_ROW_HEIGHT + 8))
      const plate = new Graphics()
      this._rows.push(plate)
      const name = makeLabel(
        `${index + 1}. ${episodeKindName(episode.kind, t)}`,
        15,
        THEME.text,
        true
      )
      name.position.set(12, 10)
      const when = makeLabel(
        t('{days} 日前・持続 {duration}', {
          days: episode.days_ago,
          duration: formatDuration(episode.duration_s, t)
        }),
        12,
        THEME.dim
      )
      when.position.set(12, 34)
      const rate = makeLabel(t('最大 {rate} /分', { rate: episode.rate_bpm }), 12, THEME.dim)
      rate.position.set(12, 52)
      row.addChild(plate, name, when, rate)
      row.eventMode = 'static'
      row.cursor = 'pointer'
      row.hitArea = new Rectangle(0, 0, width - 24, _ROW_HEIGHT)
      row.on('pointertap', () => onSelect(index))
      this.addChild(row)
    })
    if (episodes.length === 0) {
      const none = makeLabel(t('記録されたエピソードはありません'), 13, THEME.faint)
      none.position.set(20, 52)
      this.addChild(none)
    }
    const back = new Button({
      width: width - 24,
      height: 40,
      text: t('ホームへ戻る'),
      onRelease: onBack
    })
    back.position.set(12, height - 52)
    this.addChild(back)
    this.highlight(-1)
  }

  /** 選んでいる行に色と枠を付ける */
  highlight(index: number): void {
    this._rows.forEach((plate, row) => {
      plate
        .clear()
        .roundRect(0, 0, this._width - 24, _ROW_HEIGHT, 10)
        .fill(row === index ? THEME.buttonDown : THEME.cardRaised)
      if (row === index) plate.stroke({ width: 2, color: THEME.accentText })
    })
  }
}
