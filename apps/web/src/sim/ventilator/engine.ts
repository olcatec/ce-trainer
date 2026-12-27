/** コア(WebAssembly)の薄い包み。Worker と Node(テスト・検証)の両方から使う。 */
import {
  channels,
  engine_version,
  initSync,
  replay_run,
  sample_interval_ms,
  settings_spec,
  VentilatorSim
} from '@/wasm/sim-ventilator/sim_ventilator'
import type { ChestView } from './questionTypes'
import type {
  Command,
  Metrics,
  ReplayCore,
  ReplayOutcome,
  SettingsSpec,
  SimEvent,
  StepResult,
  View
} from './types'

let _loaded = false

/** `.wasm` の中身を渡して読み込む。2 回目からは何もしない。 */
export function loadCore(wasmBytes: BufferSource): void {
  if (_loaded) return
  initSync({ module: wasmBytes })
  _loaded = true
}

export function coreVersion(): string {
  return engine_version()
}

/** 波形の 1 点あたりの値の数(気道内圧・流量・換気量・CO2・食道内圧・吸気努力・肺胞内圧) */
export function channelCount(): number {
  return channels()
}

/** 波形の点の間隔(ms) */
export function sampleIntervalMs(): number {
  return sample_interval_ms()
}

/** 設定とアラームの上下限の決まり(モードごとの項目・範囲・刻み・単位) */
export function settingsSpec(): SettingsSpec {
  return JSON.parse(settings_spec()) as SettingsSpec
}

export class VentilatorEngine {
  private readonly _sim: VentilatorSim

  /** `seed` は 64 ビットの整数を 10 進の文字列で渡す。中で準備の時間を進めてから刻み 0 になる */
  constructor(scenarioJson: string, seed: string) {
    this._sim = new VentilatorSim(scenarioJson, seed)
  }

  /** 操作を送る。受け付けられなければ例外(理由が message に入る) */
  apply(command: Command): void {
    this._sim.apply(JSON.stringify(command))
  }

  /** 進めて、その間の出来事と波形を返す。数値の異常で止まったときは例外 */
  step(ticks: number): StepResult {
    const events = JSON.parse(this._sim.step(ticks)) as SimEvent[]
    return { tick: this._sim.tick(), events, samples: this._sim.take_samples() }
  }

  tick(): number {
    return this._sim.tick()
  }

  startLungTrace(): void {
    this._sim.start_lung_trace()
  }

  takeLungTraceMl(): Float32Array {
    return this._sim.take_lung_trace_ml()
  }

  view(): View {
    return JSON.parse(this._sim.view()) as View
  }

  metrics(): Metrics {
    return JSON.parse(this._sim.metrics()) as Metrics
  }

  replay(): ReplayCore {
    return JSON.parse(this._sim.replay()) as ReplayCore
  }

  stateHash(): string {
    return this._sim.state_hash()
  }

  /** レントゲンの記録 index の胸部の状態の写し(撮った時点のもの。プレイ中も読める)。無ければ例外 */
  chestRecord(index: number): ChestView {
    return JSON.parse(this._sim.chest_record(index)) as ChestView
  }

  /** 終えた後の胸部の状態(解説に使う)。終える前はコアがエラーにするので null */
  chestView(): ChestView | null {
    try {
      return JSON.parse(this._sim.chest_view()) as ChestView
    } catch {
      return null
    }
  }

  free(): void {
    this._sim.free()
  }
}

/** リプレイを最初から流し、指標を計算し直す */
export function runReplay(scenarioJson: string, replay: ReplayCore): ReplayOutcome {
  return JSON.parse(replay_run(scenarioJson, JSON.stringify(replay))) as ReplayOutcome
}
