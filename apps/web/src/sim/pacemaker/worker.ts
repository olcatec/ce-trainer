/** コアを Web Worker で動かす。実時間を刻みに換えて進め、1 フレームごとに結果を送る。 */
import wasmUrl from '@/wasm/sim-pacemaker/sim_pacemaker_bg.wasm?url'
import { channelCount, coreVersion, loadCore, PacemakerEngine } from './engine'
import { runRecording } from './episodes'
import type { FromWorker, ToWorker } from './protocol'

interface WorkerScope {
  postMessage(message: FromWorker, transfer?: Transferable[]): void
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
}

const _scope = self as unknown as WorkerScope
const _FRAME_MS = 16
/** 1 フレームで進める刻みの上限(タブが止まっていた後に一気に進めない) */
const _MAX_TICKS_PER_FRAME = 400

let _engine: PacemakerEngine | null = null
let _wasmSha256 = ''
let _speed = 1
let _due = 0
let _last = 0
let _timer: ReturnType<typeof setInterval> | null = null

function _hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function _message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function _frame(): void {
  if (!_engine) return
  const now = performance.now()
  _due += (now - _last) * _speed
  _last = now
  const ticks = Math.min(Math.floor(_due), _MAX_TICKS_PER_FRAME * Math.max(1, _speed))
  _due = Math.min(_due - ticks, 1)
  if (ticks <= 0) return
  const result = _engine.step(ticks)
  _scope.postMessage({ type: 'frame', ...result, view: _engine.view() }, [result.samples.buffer])
}

async function _init(scenarioJson: string, seed: string): Promise<void> {
  const bytes = await (await fetch(wasmUrl)).arrayBuffer()
  _wasmSha256 = _hex(await crypto.subtle.digest('SHA-256', bytes))
  loadCore(bytes)
  _engine = new PacemakerEngine(scenarioJson, seed)
  _last = performance.now()
  _timer = setInterval(_frame, _FRAME_MS)
  _scope.postMessage({
    type: 'ready',
    view: _engine.view(),
    channels: channelCount(),
    engineVersion: coreVersion()
  })
}

function _finish(): void {
  if (!_engine) return
  if (_timer !== null) clearInterval(_timer)
  _timer = null
  _scope.postMessage({
    type: 'finished',
    metrics: _engine.metrics(),
    replay: _engine.replay(),
    stateHash: _engine.stateHash(),
    engineVersion: coreVersion(),
    wasmSha256: _wasmSha256
  })
  _engine.free()
  _engine = null
}

/** エピソードの保存波形: 別のエンジンで早回しし、波形と出来事をまとめて返す(episodes.ts) */
function _record(message: Extract<ToWorker, { type: 'record' }>): void {
  const engine = new PacemakerEngine(message.scenarioJson, message.seed)
  try {
    const { samples, events } = runRecording(engine, message)
    _scope.postMessage(
      { type: 'recording', id: message.id, samples, events, channels: channelCount() },
      [samples.buffer]
    )
  } finally {
    engine.free()
  }
}

_scope.onmessage = event => {
  const message = event.data
  switch (message.type) {
    case 'record':
      try {
        _record(message)
      } catch (error) {
        _scope.postMessage({ type: 'recording_failed', id: message.id, error: _message(error) })
      }
      break
    case 'init':
      _init(message.scenarioJson, message.seed).catch((error: unknown) => {
        _scope.postMessage({ type: 'failed', error: _message(error) })
      })
      break
    case 'command': {
      if (!_engine) break
      let error: string | undefined
      try {
        _engine.apply(message.command)
      } catch (caught) {
        error = _message(caught)
      }
      const result: FromWorker = { type: 'command_result', id: message.id, view: _engine.view() }
      if (error !== undefined) result.error = error
      _scope.postMessage(result)
      break
    }
    case 'speed':
      _frame()
      _speed = Math.max(0, message.speed)
      break
    case 'finish':
      _finish()
      break
  }
}
