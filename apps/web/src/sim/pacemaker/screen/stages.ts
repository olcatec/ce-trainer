/**
 * 下の領域に出す画面の組。作業の流れに沿って 1 つずつ出す:
 * インテロゲートの前 → ホーム → 閾値テスト / 波高テスト / 恒久の設定 / エピソード(一覧と保存波形) → ホーム
 * 所見は、チェックを終えた後に HTML のページで選ぶ(実機のプログラマには無いため)
 */
import { Container } from 'pixi.js'
import type { DeviceHistory } from '../scenarioDoc'
import type { Chamber, View } from '../types'
import { ActionCard } from './actionCard'
import type { ScreenActions, Translate } from './actions'
import { EpisodesView } from './episodesView'
import { InterrogateGate } from './gate'
import { HomeView } from './home'
import { OutputCard } from './outputCard'
import { ParamsView } from './paramsView'
import { SensingView } from './sensingView'
import { VirtualHomeView } from './virtualHome'
import { LAYOUT, SCREEN } from './theme'
import { WorkCard } from './workCard'

export type Stage = 'before' | 'reading' | 'home' | 'test' | 'sensing' | 'params' | 'episodes'

/** 画面の切り替え(PacemakerScreen が受け持つ) */
export interface Navigation {
  interrogate(): void
  openTest(chamber: Chamber): void
  openSensing(chamber: Chamber): void
  openParams(): void
  openEpisodes(index: number): void
  goHome(): void
}

export class StageViews extends Container {
  readonly gate: InterrogateGate
  readonly workCard: WorkCard
  readonly action: ActionCard
  readonly sensing: SensingView
  readonly episodes: EpisodesView
  private readonly _home: HomeView | VirtualHomeView
  private readonly _output: OutputCard
  private readonly _test = new Container()
  private readonly _params: ParamsView
  private _view: View

  constructor(
    view: View,
    history: DeviceHistory | null,
    t: Translate,
    actions: ScreenActions,
    nav: Navigation,
    /** バーチャルペースメーカプログラマ: ホームに電池・トレンド・イベントを出さない(virtualHome.ts) */
    virtual = false
  ) {
    super()
    this._view = view
    const { cards, pad } = LAYOUT
    const right = cards.left + pad
    this.gate = new InterrogateGate(t, () => nav.interrogate())
    const homeActions = {
      openTest: (chamber: Chamber) => nav.openTest(chamber),
      openSensing: (chamber: Chamber) => nav.openSensing(chamber),
      openParams: () => nav.openParams(),
      openEpisodes: (index: number) => nav.openEpisodes(index),
      finish: () => actions.finish(),
      finishLabel: actions.finishLabel
    }
    this._home = virtual
      ? new VirtualHomeView(view, t, homeActions)
      : new HomeView(view, history, t, homeActions)
    // 閾値テストと波高テストは、左に「いまの設定」のカードを並べる
    const middle = SCREEN.width - cards.left - cards.right - pad * 4
    this._output = new OutputCard(cards.left, cards.height, view, t)
    this.workCard = new WorkCard(
      middle,
      cards.height,
      view,
      t,
      () => this.action.update(this._view),
      step => this.action.setReportStep(step)
    )
    this.action = new ActionCard(
      cards.right,
      cards.height,
      view,
      t,
      actions,
      () => this.workCard.testParams(),
      () => nav.goHome()
    )
    this.action.x = middle + pad
    this._test.addChild(this.workCard, this.action)
    this._test.x = right
    this.sensing = new SensingView(view, t, actions, () => nav.goHome())
    this.sensing.x = right
    // 恒久の設定は、テストとは別の画面。ホームから開く
    this._params = new ParamsView(view, t, actions, () => nav.goHome())
    this._params.y = LAYOUT.compact.y - cards.y
    // ホームは波形を少し低くし、エピソードの画面は波形を 1 つにして、下を広く使う
    this._home.y = (virtual ? LAYOUT.virtualHome.y : LAYOUT.home.y) - cards.y
    this.episodes = new EpisodesView(history, view.has_a_lead, t, {
      recordEpisode: index => actions.recordEpisode(index),
      goHome: () => nav.goHome()
    })
    this.episodes.y = LAYOUT.compact.y - cards.y
    this.addChild(this.gate, this._home, this._output, this._test, this.sensing, this._params)
    this.addChild(this.episodes)
  }

  show(stage: Stage): void {
    this.gate.visible = stage === 'before' || stage === 'reading'
    this._home.visible = stage === 'home'
    this._output.visible = stage === 'test' || stage === 'sensing'
    this._test.visible = stage === 'test'
    this.sensing.visible = stage === 'sensing'
    this._params.visible = stage === 'params'
    this.episodes.visible = stage === 'episodes'
  }

  update(view: View): void {
    this._view = view
    this._home.update(view)
    this._output.update(view)
    this.workCard.update(view)
    this.action.update(view)
    this.sensing.update(view)
    this._params.update(view)
  }
}
