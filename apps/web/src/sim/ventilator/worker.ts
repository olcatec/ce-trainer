/**
 * コアを Web Worker で動かす。進め方は simLoop.ts(実時間を刻みに換えて進め、1 フレームごとに結果を送る)。
 * 準備(wasm の読み込み)の間に届いた操作・速さ・早送り・終えるは捨てずにためておき、準備ができたら順に流す(workerQueue.ts)
 */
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
import { ReadyQueue } from './workerQueue'

interface WorkerScope {
  postMessage(message: FromWorker, transfer?: Transferable[]): void
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
}

const _scope = self as unknown as WorkerScope
const _FRAME_MS = 16

let _loop: SimLoop | null = null
let _wasmSha256 = ''
let _timer: ReturnType<typeof setInterval> | null = null
/** 準備ができるまでの操作・速さ・早送り・終える(できたら順に流す) */
const _queue = new ReadyQueue<ToWorker>()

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
  _queue.open(_handle)
}

/** 準備ができた後のメッセージ(_loop はある) */
function _handle(message: ToWorker): void {
  const loop = _loop
  if (!loop) return
  switch (message.type) {
    case 'command':
      loop.command(message.id, message.command)
      break
    case 'speed':
      loop.setSpeed(message.speed)
      break
    case 'skip':
      loop.skip(message.id, message.untilTick)
      break
    case 'finish':
      _stopTimer()
      loop.finish({ engineVersion: coreVersion(), wasmSha256: _wasmSha256 })
      break
    case 'init':
      break
  }
}

_scope.onmessage = event => {
  const message = event.data
  switch (message.type) {
    case 'init':
      _init(message.scenarioJson, message.seed).catch((error: unknown) => {
        _post({ type: 'failed', error: error instanceof Error ? error.message : String(error) })
      })
      break
    default:
      _queue.push(message)
  }
}
