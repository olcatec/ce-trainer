/**
 * ホームのイベントのカード: 前回のチェックからの刺激と感知の割合と、エピソード(押すと一覧と保存波形へ)。
 * 電池は別のカード(homeBattery.ts)
 */
import { Container, Graphics, Rectangle } from 'pixi.js'
import type { DeviceHistory, EpisodeKind } from '../scenarioDoc'
import type { Translate } from './actions'
import { THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _COUNTERS = [
  ['as_vs', 'AS–VS'],
  ['as_vp', 'AS–VP'],
  ['ap_vs', 'AP–VS'],
  ['ap_vp', 'AP–VP'],
  ['vs', 'VS'],
  ['vp', 'VP']
] as const

/** エピソードの種類の名前(一覧と保存波形でも使う) */
export function episodeKindName(kind: EpisodeKind, t: Translate): string {
  return kind === 'atrial_high_rate' ? t('心房の高いレート') : t('心室の高いレート')
}

/** 持続時間(秒)を読みやすく(例: 46 秒・6 分 20 秒・24 時間 0 分) */
export function formatDuration(seconds: number, t: Translate): string {
  if (seconds < 60) return t('{value} 秒', { value: seconds })
  if (seconds < 3600) {
    return t('{minutes} 分 {seconds} 秒', {
      minutes: Math.floor(seconds / 60),
      seconds: seconds % 60
    })
  }
  return t('{hours} 時間 {minutes} 分', {
    hours: Math.floor(seconds / 3600),
    minutes: Math.floor((seconds % 3600) / 60)
  })
}

/** 押せるエピソードの行 */
function _episodeRow(width: number, text: string, onTap: () => void): Container {
  const row = new Container()
  const plate = new Graphics().roundRect(0, 0, width, 24, 8).fill(THEME.cardRaised)
  const label = makeLabel(text, 13, THEME.text)
  label.position.set(10, 4)
  const more = makeLabel('›', 16, THEME.accentText, true)
  more.anchor.set(1, 0)
  more.position.set(width - 10, 1)
  row.addChild(plate, label, more)
  row.eventMode = 'static'
  row.cursor = 'pointer'
  row.hitArea = new Rectangle(0, 0, width, 24)
  row.on('pointertap', onTap)
  return row
}

export function buildEventsCard(
  width: number,
  height: number,
  history: DeviceHistory | null,
  t: Translate,
  openEpisodes: (index: number) => void
): Container {
  const card = new Container()
  const title = makeLabel(t('イベント(前回のチェックから)'), 15, THEME.text, true)
  title.position.set(20, 14)
  card.addChild(makeCard(width, height), title)
  if (!history) {
    const none = makeLabel(t('記録がありません'), 14, THEME.faint)
    none.position.set(20, 50)
    card.addChild(none)
    return card
  }

  const bars = new Graphics()
  const shown = _COUNTERS.filter(([key]) => history.counters[key] !== undefined)
  shown.forEach(([key, label], index) => {
    const percent = history.counters[key] ?? 0
    const y = 46 + index * 22
    const name = makeLabel(label, 13, THEME.dim, true)
    name.position.set(20, y)
    const value = makeLabel(`${percent} %`, 13, THEME.text, true)
    value.anchor.set(1, 0)
    value.position.set(width - 20, y)
    bars.roundRect(96, y + 3, width - 176, 12, 6).fill(THEME.cardRaised)
    if (percent > 0) {
      bars
        .roundRect(96, y + 3, Math.max(6, ((width - 176) * percent) / 100), 12, 6)
        .fill(THEME.accent)
    }
    card.addChild(name, value)
  })
  card.addChild(bars)

  const top = 46 + shown.length * 22 + 12
  const count = history.episodes.length
  const heading = makeLabel(t('エピソード({count} 件)', { count }), 13, THEME.dim)
  heading.position.set(20, top)
  card.addChild(heading)
  if (count === 0) {
    const none = makeLabel(t('なし'), 13, THEME.faint)
    none.position.set(20, top + 24)
    card.addChild(none)
    return card
  }
  // 1 行ずつ押せる(押すと、一覧と保存波形の画面でそのエピソードを開く)
  history.episodes.forEach((episode, index) => {
    const text = t('{days} 日前  {kind}  {rate} /分  {duration}', {
      days: episode.days_ago,
      kind: episodeKindName(episode.kind, t),
      rate: episode.rate_bpm,
      duration: formatDuration(episode.duration_s, t)
    })
    const row = _episodeRow(width - 24, text, () => openEpisodes(index))
    row.position.set(12, top + 22 + index * 28)
    card.addChild(row)
  })
  const list = new Button({
    width: 140,
    height: 28,
    text: t('エピソード一覧'),
    fontSize: 13,
    onRelease: () => openEpisodes(0)
  })
  list.position.set(width - 152, top - 6)
  card.addChild(list)
  return card
}
