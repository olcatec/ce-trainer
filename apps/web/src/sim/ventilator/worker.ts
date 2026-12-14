/** コアを Web Worker で動かす。進め方は simLoop.ts(実時間を刻みに換えて進め、1 フレームごとに結果を送る)。 */
import wasmUrl from '@/wasm/sim-ventilator/sim_ventilator_bg.wasm?url'
import {
  channelCount,
  coreVersion,
  loadCore,
  sampleIntervalMs,
  settingsSpec,
  VentilatorEngine
} from './engine'
import type { FromWorker, ToWorker } from './protocol'
import { SimLoop } from './simLoop'

interface WorkerScope {
  postMessage(message: FromWorker, transfer?: Transferable[]): void
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
}

const _scope = self as unknown as WorkerScope
const _FRAME_MS = 16

let _loop: SimLoop | null = null
let _wasmSha256 = ''
let _timer: ReturnType<typeof setInterval> | null = null

function _hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function _post(message: FromWorker, transfer?: Transferable[]): void {
  _scope.postMessage(message, transfer)
}

function _stopTimer(): void {
  if (_timer !== null) clearInterval(_timer)
  _timer = null
}

async function _init(scenarioJson: string, seed: string): Promise<void> {
  const bytes = await (await fetch(wasmUrl)).arrayBuffer()
  _wasmSha256 = _hex(await crypto.subtle.digest('SHA-256', bytes))
  loadCore(bytes)
  const engine = new VentilatorEngine(scenarioJson, seed)
  _loop = new SimLoop(engine, _post, () => performance.now())
  _timer = setInterval(() => {
    _loop?.frame()
    if (_loop?.stopped) _stopTimer()
  }, _FRAME_MS)
  const view = engine.view()
  _post({
    type: 'ready',
    view,
    channels: channelCount(),
    sampleIntervalMs: sampleIntervalMs(),
    spec: settingsSpec(),
    engineVersion: coreVersion()
  })
  // 症例の前の写真(開始の時点で、もう記録がある)
  _loop.syncXrays(view)
}

_scope.onmessage = event => {
  const message = event.data
  switch (message.type) {
    case 'init':
      _init(message.scenarioJson, message.seed).catch((error: unknown) => {
        _post({ type: 'failed', error: error instanceof Error ? error.message : String(error) })
      })
      break
    case 'command':
      _loop?.command(message.id, message.command)
      break
    case 'speed':
      _loop?.setSpeed(message.speed)
      break
    case 'skip':
      _loop?.skip(message.id, message.untilTick)
      break
    case 'finish':
      _stopTimer()
      _loop?.finish({ engineVersion: coreVersion(), wasmSha256: _wasmSha256 })
      break
  }
}
