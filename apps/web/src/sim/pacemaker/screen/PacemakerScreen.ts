/**
 * 機器の画面の全体。ボタンや設定のカードも含めて PixiJS でキャンバスに描く。
 * 上に波形(常に出ている)。下は作業の流れに沿って切り替わる:
 * インテロゲートの前 → ホーム(機器の記録)→ 閾値テスト / 恒久の設定 → ホーム。
 * 構成の考え方は docs/research/pacemaker-programmer-ui.md。
 */
import { Application, Container, Graphics, type Text } from 'pixi.js'
import { formatClock } from '../format'
import type { FrameMessage } from '../protocol'
import type { DeviceHistory } from '../scenarioDoc'
import { pacesChamber, type Chamber, type TestParams, type View } from '../types'
import type { ScreenActions, Translate } from './actions'
import { ActionCard, OutputCard } from './cards'
import { HomeView } from './home'
import { ParamsView } from './paramsView'
import { StripView, type StripChannel } from './StripView'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'
import { WorkCard } from './workCard'

const _SPEEDS = [1, 2, 4] as const
/** インテロゲートにかかる時間(実時間) */
const _READ_MS = 1600

/** 下の領域に出しているもの */
export type Stage = 'before' | 'reading' | 'home' | 'test' | 'params'

export class PacemakerScreen {
  private readonly _app: Application
  private readonly _strips: StripView
  private readonly _gate = new Container()
  private readonly _gateBar = new Graphics()
  private readonly _gateButton: Button
  private readonly _home: HomeView
  private readonly _work = new Container()
  private readonly _output: OutputCard
  private readonly _workCard: WorkCard
  private readonly _action: ActionCard
  private readonly _params: ParamsView
  private readonly _clock: Text
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _channels: number
  private readonly _t: Translate
  private _stage: Stage = 'before'
  private _readStarted = 0
  private _dirty = true
  private _view: View
  private _togglePause: () => void = () => {}

  private constructor(
    app: Application,
    view: View,
    channels: number,
    t: Translate,
    actions: ScreenActions,
    history: DeviceHistory | null
  ) {
    this._app = app
    this._channels = channels
    this._t = t
    this._view = view
    const stripChannels: StripChannel[] = [
      { index: 0, label: t('体表心電図'), color: THEME.ecg, scaleMv: 2 },
      ...(view.has_a_lead
        ? [{ index: 1, label: t('心房 心内心電図'), color: THEME.egm, scaleMv: 6 }]
        : []),
      { index: 2, label: t('心室 心内心電図'), color: THEME.egm, scaleMv: 12 }
    ]
    const { strip, cards, pad } = LAYOUT
    this._strips = new StripView(strip.width, strip.height, stripChannels)
    this._strips.position.set(strip.x, strip.y)
    this._strips.setConnected(false)

    // インテロゲートの前: 機器の記録も心内心電図もまだ無い
    const gateWidth = SCREEN.width - pad * 2
    const gateTitle = makeLabel(t('機器の設定と記録を読み込みます'), 20, THEME.text, true)
    gateTitle.anchor.set(0.5, 0)
    gateTitle.position.set(gateWidth / 2, 72)
    const gateNote = makeLabel(t('読み込むまで、心内心電図とマーカーは出ません。'), 14, THEME.dim)
    gateNote.anchor.set(0.5, 0)
    gateNote.position.set(gateWidth / 2, 108)
    this._gateButton = new Button({
      width: 300,
      height: 64,
      text: t('インテロゲート'),
      variant: 'primary',
      fontSize: 22,
      onRelease: () => this.interrogate()
    })
    this._gateButton.position.set(gateWidth / 2 - 150, 160)
    this._gate.addChild(
      makeCard(gateWidth, cards.height),
      gateTitle,
      gateNote,
      this._gateButton,
      this._gateBar
    )
    this._gate.position.set(pad, cards.y)

    this._home = new HomeView(view, history, t, {
      openTest: chamber => this.openTest(chamber),
      openParams: () => this.openParams(),
      finish: () => actions.finish()
    })
    this._home.position.set(pad, cards.y)

    const middle = SCREEN.width - cards.left - cards.right - pad * 4
    this._output = new OutputCard(cards.left, cards.height, view, t)
    this._workCard = new WorkCard(
      middle,
      cards.height,
      view,
      t,
      () => this._action.update(this._view),
      step => this._action.setReportStep(step)
    )
    this._workCard.x = cards.left + pad
    this._action = new ActionCard(
      cards.right,
      cards.height,
      view,
      t,
      actions,
      () => this._workCard.testParams(),
      () => this.goHome()
    )
    this._action.x = cards.left + middle + pad * 2
    this._work.addChild(this._output, this._workCard, this._action)
    this._work.position.set(pad, cards.y)

    // 恒久の設定は、閾値テストとは別の画面。ホームから開く
    this._params = new ParamsView(view, t, actions, () => this.goHome())
    this._params.position.set(pad, cards.y)

    this._mode = makeLabel('', 22, THEME.text, true)
    this._rate = makeLabel('', 22, THEME.ecg, true)
    this._clock = makeLabel('0:00', 16, THEME.dim)
    const header = this._buildHeader(t, actions)
    app.stage.addChild(header, this._strips, this._gate, this._home, this._work, this._params)
    this._show('before')
    this.setView(view)
    app.ticker.add(() => {
      if (this._stage === 'reading') this._advanceReading()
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
    history: DeviceHistory | null
  ): Promise<PacemakerScreen> {
    const app = new Application()
    await app.init({
      canvas,
      width: SCREEN.width,
      height: SCREEN.height,
      background: THEME.bg,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: false
    })
    return new PacemakerScreen(app, view, channels, t, actions, history)
  }

  /** 上の帯: モード・心拍・時計・速さ・緊急 VVI */
  private _buildHeader(t: Translate, actions: ScreenActions): Container {
    const header = new Container()
    this._mode.position.set(20, 15)
    const rateTitle = makeLabel(t('心拍'), 12, THEME.dim)
    rateTitle.position.set(250, 21)
    this._rate.position.set(288, 14)
    this._clock.position.set(520, 19)

    let paused = false
    let speed = 1
    const speedButtons = _SPEEDS.map(value => {
      const button = new Button({
        width: 50,
        height: 36,
        text: `×${value}`,
        onRelease: () => {
          speed = value
          paused = false
          apply()
        }
      })
      return { value, button }
    })
    const pause = new Button({
      width: 104,
      height: 36,
      text: t('一時停止'),
      onRelease: () => this._togglePause()
    })
    const apply = () => {
      actions.setSpeed(paused ? 0 : speed)
      pause.setText(paused ? t('再開') : t('一時停止'))
      pause.setActive(paused)
      for (const item of speedButtons) item.button.setActive(!paused && item.value === speed)
    }
    this._togglePause = () => {
      paused = !paused
      apply()
    }
    pause.position.set(846, 10)
    speedButtons.forEach((item, index) => item.button.position.set(958 + index * 56, 10))
    speedButtons[0]?.button.setActive(true)

    // 緊急 VVI は、どの状態からも押せる場所に置く(インテロゲートの前でも押せる)
    const emergency = new Button({
      width: 126,
      height: 36,
      text: t('緊急 VVI'),
      variant: 'danger',
      onRelease: () => actions.emergency()
    })
    emergency.position.set(SCREEN.width - LAYOUT.pad - 126, 10)

    header.addChild(this._mode, rateTitle, this._rate, this._clock, pause, emergency)
    header.addChild(...speedButtons.map(item => item.button))
    return header
  }

  /** 下の領域を切り替える */
  private _show(stage: Stage): void {
    this._stage = stage
    this._gate.visible = stage === 'before' || stage === 'reading'
    this._home.visible = stage === 'home'
    this._work.visible = stage === 'test'
    this._params.visible = stage === 'params'
    this.setView(this._view)
  }

  /** 読み込みの進み具合の帯を進め、終わったらホームを出す */
  private _advanceReading(): void {
    const width = 300
    const done = Math.min(1, (performance.now() - this._readStarted) / _READ_MS)
    const x = (SCREEN.width - LAYOUT.pad * 2) / 2 - width / 2
    this._gateBar.clear().roundRect(x, 246, width, 8, 4).fill(THEME.cardRaised)
    this._gateBar.roundRect(x, 246, Math.max(8, width * done), 8, 4).fill(THEME.accentText)
    if (done < 1) return
    this._strips.setConnected(true)
    this._show('home')
  }

  get stage(): Stage {
    return this._stage
  }

  /** 機器の設定と記録を読み込む。終わるとホームの画面になる */
  interrogate(): void {
    if (this._stage !== 'before') return
    this._readStarted = performance.now()
    this._gateButton.setEnabled(false)
    this._gateButton.setText(this._t('読み込み中…'))
    this._show('reading')
  }

  /** ホームから、その部屋の閾値テストの画面へ進む */
  openTest(chamber: Chamber): void {
    if (this._stage !== 'home' || (chamber === 'a' && !this._view.has_a_lead)) return
    this._workCard.setChamber(chamber)
    this._show('test')
  }

  /** ホームから、恒久の設定の変更の画面へ進む */
  openParams(): void {
    if (this._stage !== 'home') return
    this._show('params')
  }

  /** ホームへ戻る(テスト中は戻れない) */
  goHome(): void {
    if ((this._stage !== 'test' && this._stage !== 'params') || this._view.test) return
    this._show('home')
  }

  /** コアから届いたフレームを画面に反映する */
  pushFrame(frame: FrameMessage): void {
    this._strips.push(frame.tick, frame.samples, this._channels, frame.events)
    this.setView(frame.view)
  }

  setView(view: View): void {
    const perMinute = (value: number) => this._t('{value} /分', { value })
    const connected = this._stage !== 'before' && this._stage !== 'reading'
    this._view = view
    // インテロゲートの前は、機器のモードも刺激と感知の間隔も分からない
    this._mode.text = connected ? `${view.output.mode}  ${perMinute(view.output.rate_bpm)}` : '—'
    this._mode.style.fill = view.test ? THEME.warn : THEME.text
    // 心拍は、マーカー(刺激と感知)の間隔から出す。刺激が捕捉したかどうかは反映しない。
    // 心室を刺激しないモード(AAI・AOO)では心室のマーカーが出ないので、心房の間隔を使う
    this._strips.setIntervalChamber(pacesChamber(view.output.mode, 'v') ? 'v' : 'a')
    const interval = connected ? this._strips.intervalMs : null
    this._rate.text = interval ? `${perMinute(Math.round(60_000 / interval))}  ${interval} ms` : '—'
    this._clock.text = formatClock(view.tick)
    this._home.update(view)
    this._output.update(view)
    this._workCard.update(view)
    this._params.update(view)
    this._action.update(view)
    this._dirty = true
  }

  /** 一時停止と再開を切り替える(キャンバスの外のボタンからも同じ状態を動かす) */
  togglePause(): void {
    this._togglePause()
  }

  /** テストのカードでいま指定している値 */
  testParams(): TestParams {
    return this._workCard.testParams()
  }

  reportValue(): number {
    return this._action.reportValue()
  }

  destroy(): void {
    this._app.destroy({ removeView: false }, { children: true })
  }
}
