import wasmUrl from '@/wasm/sim-ventilator/sim_ventilator_bg.wasm?url'
import { loadCore } from '@/sim/ventilator/engine'
import { LungRun, type RunRequest, type RunResult } from './lungRun'

let _run: LungRun | undefined
let _timer: ReturnType<typeof setInterval> | undefined

function _post(result: RunResult): void {
  if (result.type === 'failed') clearInterval(_timer)
  const transfer =
    'frame' in result ? [result.frame.samples.buffer, result.frame.lungMl.buffer] : []
  self.postMessage(result, { transfer })
}

async function _init(scenario: string): Promise<void> {
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error('wasm')
  loadCore(await response.arrayBuffer())
  _run = new LungRun(scenario, _post, () => performance.now())
  // 画面が ready を受け取って速さを送るまで待つ。
  _run.receive({ type: 'speed', speed: 0 })
}

self.onmessage = async ({ data }: MessageEvent<RunRequest>) => {
  try {
    if (data.type === 'init') return await _init(data.scenario)
    if (data.type === 'speed') {
      clearInterval(_timer)
      if (data.speed) _timer = setInterval(() => _run?.frame(), 32)
    }
    _run?.receive(data)
  } catch {
    _post({ type: 'failed' })
  }
}
