import {
  channelCount,
  sampleIntervalMs,
  settingsSpec,
  VentilatorEngine
} from '@/sim/ventilator/engine'
import type { FromWorker } from '@/sim/ventilator/protocol'
import { SimLoop } from '@/sim/ventilator/simLoop'
import type { Command, SettingsSpec, StepResult, VentSettings, View } from '@/sim/ventilator/types'

export type SetVent = Extract<Command, { type: 'set_settings' }>
export type RunRequest =
  { type: 'init'; scenario: string } | { type: 'speed'; speed: 0 | 1 } | SetVent

export interface LungFrame extends StepResult {
  lungMl: Float32Array
  view: Pick<View, 'phase' | 'backup' | 'trend' | 'last_breath'>
}

export interface LungReady {
  type: 'ready'
  spec: SettingsSpec
  stride: number
  intervalMs: number
  settings: VentSettings
  frame: LungFrame
}

export type RunResult =
  | LungReady
  | { type: 'frame'; frame: LungFrame }
  | { type: 'settings'; settings: VentSettings; tick: number; error?: string }
  | { type: 'failed' }

// 最も遅い強制換気（15 秒周期）でも開始時に 2 呼吸分の観察履歴を用意する。
const _HISTORY_MS = 35000

/** 1 つの肺に 1 つのコア。運転中の設定操作と実時間の進め方はマスターと共通。 */
export class LungRun {
  private readonly _engine: VentilatorEngine
  private readonly _loop: SimLoop

  constructor(
    scenario: string,
    private readonly _post: (result: RunResult) => void,
    now: () => number
  ) {
    this._engine = new VentilatorEngine(scenario, '1')
    try {
      this._engine.startLungTrace()
      const step = this._engine.step(_HISTORY_MS)
      const view = this._engine.view()
      _post({
        type: 'ready',
        spec: settingsSpec(),
        stride: channelCount(),
        intervalMs: sampleIntervalMs(),
        settings: view.settings,
        frame: this._collect(step, view)
      })
      this._loop = new SimLoop(this._engine, message => this._handle(message), now)
    } catch (error) {
      this._engine.free()
      throw error
    }
  }

  frame(): void {
    this._loop.frame()
  }

  receive(request: Exclude<RunRequest, { type: 'init' }>): void {
    if (request.type === 'speed') this._loop.setSpeed(request.speed)
    else {
      // 操作直前までを前の設定で進める。停止中なら刻みは変わらない。
      this.frame()
      this._loop.command(0, request)
    }
  }

  free(): void {
    this._engine.free()
  }

  private _collect({ tick, events, samples }: StepResult, view: View): LungFrame {
    const lungMl = this._engine.takeLungTraceMl()
    this._engine.startLungTrace()
    const { phase, backup, trend, last_breath } = view
    return { tick, events, samples, lungMl, view: { phase, backup, trend, last_breath } }
  }

  private _handle(message: FromWorker): void {
    if (message.type === 'frame') {
      this._post({ type: 'frame', frame: this._collect(message, message.view) })
    } else if (message.type === 'command_result') {
      const { tick, settings } = message.view
      const result: RunResult = { type: 'settings', tick, settings }
      if (message.error !== undefined) result.error = message.error
      this._post(result)
    } else if (message.type === 'failed') this._post({ type: 'failed' })
  }
}
