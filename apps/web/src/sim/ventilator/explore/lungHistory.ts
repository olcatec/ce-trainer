import { BreathRecorder } from '@/sim/ventilator/screen/actualBreath'
import type { ActualBreaths } from '@/sim/ventilator/screen/settingsDiagramView'
import type { VentSettings } from '@/sim/ventilator/types'
import type { LungFrame, LungReady } from './lungRun'

const _WINDOW_MS = 24000

function _append(history: Float32Array, next: Float32Array): void {
  if (next.length >= history.length) history.set(next.subarray(next.length - history.length))
  else {
    history.copyWithin(0, next.length)
    history.set(next, history.length - next.length)
  }
}

/** 画面の履歴。肺容積・流量・カーソルは同じ 10 ms の標本を参照する。 */
export class LungHistory {
  readonly stride: number
  readonly intervalMs: number
  readonly startTick: number
  readonly samples: Float32Array
  readonly lungMl: Float32Array
  private readonly _recorder: BreathRecorder
  private _nextDiagram = 0
  private _startedAfterChange = false
  actual: ActualBreaths = {}
  settings: VentSettings
  view: LungFrame['view']
  limited = false
  tick = 0
  changedAt: number | null = null
  updating = false

  constructor(ready: LungReady) {
    this.stride = ready.stride
    this.intervalMs = ready.intervalMs
    this.startTick = ready.frame.tick
    this.settings = ready.settings
    this.view = ready.frame.view
    this._recorder = new BreathRecorder(this.intervalMs)
    this.lungMl = new Float32Array(_WINDOW_MS / this.intervalMs)
    this.samples = new Float32Array(this.lungMl.length * this.stride)
    this.push(ready.frame)
  }

  confirm(settings: VentSettings, tick: number): void {
    this.settings = settings
    this.changedAt = tick
    this.updating = true
    this._startedAfterChange = false
  }

  push(frame: LungFrame): void {
    const { events, tick, samples, lungMl, view } = frame
    this.tick = tick
    this.view = view
    // 変更をまたいだ呼吸と、変更後に始まり終わった呼吸を区別する。
    for (const event of events) {
      if (event.type === 'breath_end') {
        this.limited = event.cycled_by === 'pressure_limit'
        if (this._startedAfterChange) this.updating = false
      }
      if (event.type === 'breath_start' && this.updating) this._startedAfterChange = true
    }
    if (lungMl.length) {
      _append(this.samples, samples)
      _append(this.lungMl, lungMl)
      this._recorder.push(samples, this.stride)
    }
    this._recorder.markBreaths(events, tick, lungMl.length)
    if (tick >= this._nextDiagram) {
      this._nextDiagram = tick + 400
      const actual: ActualBreaths = {}
      for (const part of ['all', 'mandatory', 'spontaneous'] as const) {
        actual[part] = this._recorder.latest(this.settings.mode, this.settings, part)
      }
      this.actual = actual
    }
  }

  /** 右端が最新の標本。時刻は右端を 0 とした相対時間。 */
  window(seconds: number) {
    const tick = this.tick
    const count = Math.min(this.lungMl.length, Math.round((seconds * 1000) / this.intervalMs))
    return {
      samples: this.samples.subarray(-count * this.stride),
      lungMl: this.lungMl.subarray(-count),
      stride: this.stride,
      durationMs: count * this.intervalMs,
      changeAgeMs: this.changedAt === null ? null : tick - this.changedAt
    }
  }
}

export type WaveWindow = ReturnType<LungHistory['window']>
