/** コア(WebAssembly)の薄い包み。Worker と Node(テスト・検証)の両方から使う。 */
import {
  channels,
  engine_version,
  initSync,
  PacemakerSim,
  replay_run
} from '@/wasm/sim-pacemaker/sim_pacemaker'
import type {
  Command,
  Metrics,
  ReplayCore,
  ReplayOutcome,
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

export function channelCount(): number {
  return channels()
}

export class PacemakerEngine {
  private readonly _sim: PacemakerSim

  /** `seed` は 64 ビットの整数を 10 進の文字列で渡す */
  constructor(scenarioJson: string, seed: string) {
    this._sim = new PacemakerSim(scenarioJson, seed)
  }

  /** 操作を送る。受け付けられなければ例外(理由が message に入る) */
  apply(command: Command): void {
    this._sim.apply(JSON.stringify(command))
  }

  step(ticks: number): StepResult {
    const events = JSON.parse(this._sim.step(ticks)) as SimEvent[]
    return { tick: this._sim.tick(), events, samples: this._sim.take_samples() }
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

  free(): void {
    this._sim.free()
  }
}

/** リプレイを最初から流し、指標を計算し直す */
export function runReplay(scenarioJson: string, replay: ReplayCore): ReplayOutcome {
  return JSON.parse(replay_run(scenarioJson, JSON.stringify(replay))) as ReplayOutcome
}
