/**
 * 機器の画面の全体。ボタンや設定のカードも含めて PixiJS でキャンバスに描く。
 * 上に波形(常に出ている)、その上に帯。下は作業の流れに沿って切り替わる(stages.ts)。構成は docs/research/pacemaker-programmer-ui.md
 */
import type { Application } from 'pixi.js'
import type { FrameMessage } from '../protocol'
import type { DeviceHistory } from '../scenarioDoc'
import type { Chamber, SensingParams, TestParams, View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { Header, intervalChamber } from './header'
import { StageViews, type Navigation, type Stage } from './stages'
import { createPixiApp, fitResolution, installRotatedPointer } from './viewportFit'
import { programmerChannels, StripView } from './StripView'
import { truthLabels } from './stripMarks'
import { LAYOUT, SCREEN } from './theme'
import { BASE_PAPER_SPEED } from './speeds'

export type { Stage } from './stages'

export interface ScreenOptions {
  /** バーチャルペースメーカプログラマ: ホームに電池・トレンド・イベントを出さず、波形を高くする */
  virtual?: boolean
}

/** バーチャルの、マーカーと札の段の高さ(札を 2 段にするので、縦画面の波形と同じ 82) */
const _VIRTUAL_MARKER_LANE = 82

export class PacemakerScreen implements Navigation {
  private readonly _app: Application
  private readonly _header: Header
  private readonly _strips: StripView
  private readonly _stages: StageViews
  private readonly _channels: number
  private _stage: Stage = 'before'
  private _dirty = true
  private _rotated = false
  /** 表示の幅(CSS の px)・CSS の 1 px の実寸(mm。null は実寸にしない)・ペーパースピード */
  private _cssWidth = 0
  private _mmPerCssPx: number | null = null
  private _mmPerSecond = BASE_PAPER_SPEED
  private _view: View
  private readonly _virtual: boolean

  private constructor(
    app: Application,
    view: View,
    channels: number,
    t: Translate,
    actions: ScreenActions,
    history: DeviceHistory | null,
    options: ScreenOptions
  ) {
    this._app = app
    this._virtual = options.virtual ?? false
    this._channels = channels
    this._view = view
    const { strip, cards, pad } = LAYOUT
    const perMinute = (value: number) => t('{value} /分', { value })
    this._strips = new StripView(
      strip.width,
      strip.height,
      programmerChannels(view.has_a_lead, t),
      perMinute,
      t('フリーズ中'),
      // ペーパースピードを遅くすると拍の間が狭くなるので、重なる文字を隠す(バーチャルと症例の練習)。
      // バーチャルは、本当に起きていることの札(捕捉・伝導など)を心房と心室で 2 段に分ける。実寸では
      // AV の間が狭く、同じ段だと心室の札が隠れる(2026-12-20 オーナー指示: PC の横画面でも札を出す)
      this._virtual
        ? { avoidOverlap: true, splitTruth: true, markerLane: _VIRTUAL_MARKER_LANE }
        : { avoidOverlap: true }
    )
    this._strips.position.set(strip.x, strip.y)
    this._strips.setConnected(false)
    this._header = new Header(t, actions, () => this.toggleFreeze(), this._virtual)
    this._stages = new StageViews(view, history, t, actions, this, this._virtual)
    this._stages.position.set(pad, cards.y)
    app.stage.addChild(this._header, this._strips, this._stages)
    this._show('before')
    app.ticker.add(() => {
      if (this._stage === 'reading' && this._stages.gate.advance()) {
        this._strips.setConnected(true)
        this._show('home')
      }
      if (!this._dirty) return
      this._dirty = false
      this._strips.redraw()
    })
  }

  static async create(
    canvas: HTMLCanvasElement,
    view: View,
    channels: number,
    t: Translate,
    actions: ScreenActions,
    history: DeviceHistory | null,
    options: ScreenOptions = {}
  ): Promise<PacemakerScreen> {
    const app = await createPixiApp(canvas)
    const screen = new PacemakerScreen(app, view, channels, t, actions, history, options)
    installRotatedPointer(app, () => screen._rotated)
    return screen
  }

  private _show(stage: Stage): void {
    this._stage = stage
    this._stages.show(stage)
    // 設定とエピソードの画面は波形を 1 つに、ホームは 3 つのまま少し低くして、下を広く使う
    const compact = stage === 'params' || stage === 'episodes'
    if (compact) this._strips.setSize(1, LAYOUT.compact.stripHeight)
    else if (stage === 'home')
      this._strips.setSize(
        this._strips.laneCount,
        this._virtual ? LAYOUT.virtualHome.stripHeight : LAYOUT.home.stripHeight
      )
    else this._strips.setSize(this._strips.laneCount, this._strips.fullHeight)
    if (compact) this._header.setFrozen(false)
    this.setView(this._view)
  }

  /** 本当に起きていること(捕捉・捕捉なし・伝導・補充・誤感知)を波形の下に出す(バーチャルペースメーカプログラマだけ) */
  showTruth(t: Translate): void {
    this._strips.setTruth(truthLabels(t))
  }

  /** 画面の外(縦画面の帯)で変えた速さを、上の帯のボタンに映す */
  syncSpeed(value: number): void {
    this._header.syncSpeed(value)
  }

  /** ペーパースピード(mm/s)を波形に当て、上の帯のドロップダウンに映す(バーチャルペースメーカプログラマ) */
  setPaperSpeed(mmPerSecond: number): void {
    this._mmPerSecond = mmPerSecond
    this._header.syncPaperSpeed(mmPerSecond)
    this._applyPaper()
  }

  /** CSS の 1 px の実寸(mm)。null で実寸にしない(症例の画面。バーチャルペースメーカプログラマは実寸) */
  setScreenScale(mmPerCssPx: number | null): void {
    this._mmPerCssPx = mmPerCssPx
    this._applyPaper()
  }

  /** 波形の 1 mm に当たる論理の px を、表示の幅と CSS の 1 px の実寸から出して、波形に当てる */
  private _applyPaper(): void {
    const pxPerMm =
      this._mmPerCssPx === null || this._cssWidth <= 0
        ? null
        : SCREEN.width / this._cssWidth / this._mmPerCssPx
    this._strips.setPaperScale(this._mmPerSecond, pxPerMm)
    this._dirty = true
  }

  /** 隠している間は描かない(縦画面と横画面の切り替え) */
  setActive(active: boolean): void {
    if (active) this._app.ticker.start()
    else this._app.ticker.stop()
  }

  get stage(): Stage {
    return this._stage
  }

  get frozen(): boolean {
    return this._strips.frozen
  }

  /** 機器の設定と記録を読み込む。終わるとホームの画面になる */
  interrogate(): void {
    if (this._stage !== 'before') return
    this._stages.gate.start()
    this._show('reading')
  }

  /** ホームから、その部屋の閾値テストの画面へ進む */
  openTest(chamber: Chamber): void {
    if (this._stage !== 'home' || (chamber === 'a' && !this._view.has_a_lead)) return
    this._stages.workCard.setChamber(chamber)
    this._show('test')
  }

  /** ホームから、その部屋の波高テストの画面へ進む */
  openSensing(chamber: Chamber): void {
    if (this._stage !== 'home' || (chamber === 'a' && !this._view.has_a_lead)) return
    this._stages.sensing.setChamber(chamber)
    this._show('sensing')
  }

  openParams(): void {
    if (this._stage === 'home') this._show('params')
  }

  /** ホームのエピソードから、一覧と保存波形の画面へ(index 番目を選ぶ) */
  openEpisodes(index: number): void {
    if (this._stage !== 'home') return
    this._stages.episodes.select(index)
    this._show('episodes')
  }

  /** ホームへ戻る(テストの最中は戻れない) */
  goHome(): void {
    const inner = this._stage !== 'before' && this._stage !== 'reading' && this._stage !== 'home'
    if (!inner || this._view.test || this._view.sensing) return
    this._show('home')
  }

  /** フリーズする・解く。シミュレーションは止めない */
  toggleFreeze(): void {
    if (this._stage === 'params' || this._stage === 'episodes') return
    const frozen = !this._strips.frozen
    this._strips.setFrozen(frozen)
    this._header.setFrozen(frozen)
  }

  togglePause(): void {
    this._header.togglePause()
  }

  /** コアから届いたフレームを画面に反映する */
  pushFrame(frame: FrameMessage): void {
    this._strips.push(frame.tick, frame.samples, this._channels, frame.events)
    this.setView(frame.view)
  }

  setView(view: View): void {
    this._view = view
    const connected = this._stage !== 'before' && this._stage !== 'reading'
    this._strips.setIntervalChamber(intervalChamber(view))
    this._header.update(view, connected, this._strips.intervalMs)
    this._stages.update(view)
    this._dirty = true
  }

  /** 閾値テストのカードでいま指定している値 */
  testParams(): TestParams {
    return this._stages.workCard.testParams()
  }

  sensingParams(): SensingParams {
    return this._stages.sensing.params()
  }

  reportValue(): number {
    return this._stages.action.reportValue()
  }
  /** 表示の幅(CSS の px)と向き(縦長の画面で 90 度回しているか)に合わせる(viewportFit.ts) */
  fitTo(cssWidth: number, rotated = false): void {
    this._rotated = rotated
    fitResolution(this._app, cssWidth)
    if (cssWidth !== this._cssWidth) {
      this._cssWidth = cssWidth
      if (this._mmPerCssPx !== null) this._applyPaper()
    }
  }

  destroy(): void {
    this._app.destroy({ removeView: false }, { children: true })
  }
}
