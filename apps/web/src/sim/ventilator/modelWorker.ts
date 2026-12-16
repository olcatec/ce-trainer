/** 模範の操作の後の波形を作る Worker(modelWave.ts)。1 回作って返したら、呼んだ側が捨てる */
import wasmUrl from '@/wasm/sim-ventilator/sim_ventilator_bg.wasm?url'
import { loadCore, VentilatorEngine } from './engine'
import { recordModel, type ModelRun } from './modelWave'
import type { WaveSnapshot } from './waveCapture'

interface WorkerScope {
  postMessage(message: { snapshot: WaveSnapshot | null }): void
  onmessage: ((event: MessageEvent<{ scenarioJson: string; run: ModelRun }>) => void) | null
}

const _scope = self as unknown as WorkerScope

_scope.onmessage = event => {
  const { scenarioJson, run } = event.data
  void (async () => {
    let snapshot: WaveSnapshot | null
    try {
      loadCore(await (await fetch(wasmUrl)).arrayBuffer())
      const engine = new VentilatorEngine(scenarioJson, String(run.seed))
      try {
        snapshot = recordModel(engine, run)
      } finally {
        engine.free()
      }
    } catch {
      snapshot = null
    }
    _scope.postMessage({ snapshot })
  })()
}
