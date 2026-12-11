/**
 * エピソードの一覧と保存波形の画面(ホームのエピソードから開く)。左に一覧、右に選んだエピソードの概要と保存波形。
 * 構成は docs/research/pacemaker-episodes.md(複数のメーカーの一覧・保存波形の画面を調べて組んだ)
 */
import { Container, type Text } from 'pixi.js'
import { averageRates, type EpisodeTrace } from '../episodes'
import type { DeviceHistory } from '../scenarioDoc'
import type { Translate } from './actions'
import { EpisodeList } from './episodeList'
import { EpisodeStrip } from './episodeStrip'
import { episodeKindName, formatDuration } from './homeEvents'
import { Tabs } from './tabs'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

export interface EpisodesActions {
  /** index 番目のエピソードの保存波形を作る(同じコアを早回しする) */
  recordEpisode(index: number): Promise<EpisodeTrace>
  goHome(): void
}

const _LIST_WIDTH = 340
/** 速さ(mm/s)と、そのときに画面に出す長さ(ms) */
const _SPEEDS = [
  { label: '25 mm/s', span: 8000 },
  { label: '50 mm/s', span: 4000 }
] as const

export class EpisodesView extends Container {
  private readonly _t: Translate
  private readonly _history: DeviceHistory | null
  private readonly _actions: EpisodesActions
  private readonly _list: EpisodeList
  private readonly _title: Text
  private readonly _meta: Text
  private readonly _summary: Text
  private readonly _status: Text
  private readonly _strip: EpisodeStrip
  private _selected = -1
  private _span: number = _SPEEDS[0].span
  /** 作った保存波形(エピソードごとに 1 回だけ作る) */
  private readonly _traces = new Map<number, EpisodeTrace>()
  /** 保存波形を作っている最中のエピソード(同じものを重ねて頼まない) */
  private readonly _loading = new Set<number>()

  constructor(
    history: DeviceHistory | null,
    hasALead: boolean,
    t: Translate,
    actions: EpisodesActions
  ) {
    super()
    this._t = t
    this._history = history
    this._actions = actions
    const { height } = LAYOUT.compact
    const pad = LAYOUT.pad
    const detailWidth = SCREEN.width - pad * 3 - _LIST_WIDTH
    this._list = new EpisodeList(
      _LIST_WIDTH,
      height,
      history?.episodes ?? [],
      t,
      index => this.select(index),
      () => actions.goHome()
    )
    this.addChild(this._list)

    const detail = new Container()
    detail.x = _LIST_WIDTH + pad
    this._title = makeLabel('', 18, THEME.text, true)
    this._title.position.set(20, 14)
    this._meta = makeLabel('', 13, THEME.dim)
    this._meta.position.set(20, 42)
    this._summary = makeLabel('', 13, THEME.text)
    this._summary.position.set(20, 64)
    this._status = makeLabel('', 14, THEME.dim)
    this._status.position.set(20, 200)
    this._strip = new EpisodeStrip(
      detailWidth - 24,
      300,
      [
        ...(hasALead ? [{ index: 1, label: t('心房 心内心電図'), scaleMv: 6 }] : []),
        { index: 2, label: t('心室 心内心電図'), scaleMv: 12 }
      ],
      t('検出')
    )
    this._strip.position.set(12, 92)
    this._strip.enableDrag()
    detail.addChild(makeCard(detailWidth, height), this._title, this._meta, this._summary)
    detail.addChild(this._strip, this._status, ...this._controls(detailWidth, height))
    this.addChild(detail)
  }

  private _controls(width: number, height: number): Container[] {
    const t = this._t
    const step = (label: string, x: number, onRelease: () => void, w = 104) => {
      const button = new Button({ width: w, height: 36, text: label, fontSize: 14, onRelease })
      button.position.set(x, 404)
      return button
    }
    const move = (delta: number) => this._strip.setWindow(this._strip.start + delta, this._span)
    const speeds = new Tabs(
      _SPEEDS.map(speed => speed.label),
      92,
      index => {
        this._span = _SPEEDS[index]?.span ?? this._span
        this._strip.setWindow(this._strip.start, this._span)
      }
    )
    speeds.position.set(width - 12 - 92 * 2 - 8, 404)
    const nav = (text: string, x: number, delta: number) => {
      const button = new Button({
        width: 180,
        height: 40,
        text,
        onRelease: () => this.select(this._selected + delta)
      })
      button.position.set(x, height - 52)
      return button
    }
    const previous = nav(t('前のエピソード'), 12, -1)
    const next = nav(t('次のエピソード'), 204, 1)
    return [
      step(t('◀ 2 秒'), 12, () => move(-2000)),
      step(t('2 秒 ▶'), 124, () => move(2000)),
      step(t('検出へ'), 236, () => this._toOnset(), 120),
      speeds,
      previous,
      next
    ]
  }

  private _toOnset(): void {
    const trace = this._traces.get(this._selected)
    if (trace) this._strip.setWindow(trace.onsetTick - this._span * 0.4, this._span)
  }

  /** index 番目のエピソードを選んで、保存波形を出す(まだなら作る) */
  select(index: number): void {
    const episodes = this._history?.episodes ?? []
    const episode = episodes[index]
    if (!episode) return
    this._selected = index
    this._list.highlight(index)
    const t = this._t
    this._title.text = `${index + 1}. ${episodeKindName(episode.kind, t)}`
    this._meta.text = t('{days} 日前・持続 {duration}・記録の最大 {rate} /分', {
      days: episode.days_ago,
      duration: formatDuration(episode.duration_s, t),
      rate: episode.rate_bpm
    })
    const cached = this._traces.get(index)
    if (cached) {
      this._show(cached)
      return
    }
    this._strip.setTrace(null)
    this._summary.text = ''
    this._status.text = t('保存波形を読み込んでいます…')
    if (this._loading.has(index)) return
    this._loading.add(index)
    this._actions
      .recordEpisode(index)
      .then(trace => {
        this._traces.set(index, trace)
        if (this._selected === index) this._show(trace)
      })
      .catch(() => {
        if (this._selected === index) this._status.text = t('保存波形を読み込めませんでした。')
      })
      .finally(() => this._loading.delete(index))
  }

  private _show(trace: EpisodeTrace): void {
    const t = this._t
    this._status.text = ''
    this._strip.setTrace(trace)
    this._toOnset()
    const rates = averageRates(trace.events, trace.onsetTick)
    const perMinute = (value: number | null) => (value === null ? '—' : t('{value} /分', { value }))
    const switched = trace.events.some(e => e.type === 'mode_switch' && e.active)
    this._summary.text = t('検出の後の平均: 心房 {a}・心室 {v}  ・  モードスイッチ: {ms}', {
      a: perMinute(rates.a),
      v: perMinute(rates.v),
      ms: switched ? t('あり') : t('なし')
    })
  }
}
