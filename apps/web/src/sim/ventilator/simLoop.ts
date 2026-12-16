/**
 * Worker の中でコアを進める仕組み(worker.ts から呼ぶ。Worker に頼らないので Node のテストでも動かせる)。
 * 実時間 × 速さを刻み(1 ms)に換えて進め、1 回の frame で進めた分の出来事・波形・view を 1 つのメッセージで送る。
 * 早送り(skip)の間は速さに関係なく、1 回の frame で時間の予算いっぱいまで進める(点検・採血・撮影の待ち)。
 * レントゲンの記録が増えたら、その中身(胸部の状態の写し)を xrays で送る(syncXrays。記録ごとに 1 回だけ)。
 */
import type { FromWorker } from './protocol'
import type { ChestView } from './questionTypes'
import type { Command, Metrics, ReplayCore, SimEvent, StepResult, View } from './types'

/** SimLoop が使うコアの口(VentilatorEngine と同じ) */
export interface LoopEngine {
  apply(command: Command): void
  step(ticks: number): StepResult
  tick(): number
  view(): View
  metrics(): Metrics
  replay(): ReplayCore
  stateHash(): string
  chestView(): ChestView | null
  chestRecord(index: number): ChestView
  free(): void
}

export type Post = (message: FromWorker, transfer?: Transferable[]) => void

/** 1 回の frame で進める刻みの上限(実時間。タブが止まっていた後に一気に進めない) */
const _MAX_TICKS_PER_FRAME = 400
/** 早送りの 1 回の frame で使う時間(ms)と、その中で 1 回に進める刻み */
const _SKIP_BUDGET_MS = 12
const _SKIP_CHUNK_TICKS = 500

function _concat(parts: Float32Array[]): Float32Array {
  if (parts.length === 1) return parts[0]!
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function _message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class SimLoop {
  private _speed = 1
  private _due = 0
  private _last: number
  private _skip: { id: number; untilTick: number } | null = null
  private _stopped = false
  /** 中身を送ったレントゲンの記録の数 */
  private _xraysSent = 0

  constructor(
    private readonly _engine: LoopEngine,
    private readonly _post: Post,
    private readonly _now: () => number
  ) {
    this._last = _now()
  }

  get stopped(): boolean {
    return this._stopped
  }

  /** 決まった間隔で呼ぶ */
  frame(): void {
    if (this._stopped) return
    const now = this._now()
    const elapsed = now - this._last
    this._last = now
    try {
      if (this._skip) this._skipFrame(now)
      else this._realtimeFrame(elapsed)
    } catch (error) {
      this._stopped = true
      this._post({ type: 'failed', error: _message(error) })
    }
  }

  setSpeed(speed: number): void {
    this.frame()
    this._speed = Math.max(0, speed)
  }

  command(id: number, command: Command): void {
    if (this._stopped) return
    let error: string | undefined
    try {
      this._engine.apply(command)
    } catch (caught) {
      error = _message(caught)
    }
    const view = this._engine.view()
    const result: FromWorker = { type: 'command_result', id, view }
    if (error !== undefined) result.error = error
    this._post(result)
    this.syncXrays(view)
  }

  /** view のレントゲンの記録が、送った数より多ければ、増えた分の中身を送る(始めたとき・フレーム・操作の後に呼ぶ) */
  syncXrays(view: View): void {
    const count = view.chest_xrays.length
    if (count <= this._xraysSent) return
    const records: { index: number; chest: ChestView }[] = []
    for (const summary of view.chest_xrays.slice(this._xraysSent)) {
      records.push({ index: summary.index, chest: this._engine.chestRecord(summary.index) })
    }
    this._xraysSent = count
    this._post({ type: 'xrays', records })
  }

  /** untilTick まで早送りする。もう過ぎていれば、すぐ skipped を返す */
  skip(id: number, untilTick: number): void {
    if (this._skip) this._post({ type: 'skipped', id: this._skip.id, tick: this._engine.tick() })
    this._skip = { id, untilTick }
    if (this._engine.tick() >= untilTick || this._stopped) this._endSkip()
  }

  /**
   * 終える(この後は進めない)。コアに finish を送り(採点に使う先読みの値 settled_* はここで出る)、
   * 指標とリプレイを送ってコアを捨てる
   */
  finish(meta: { engineVersion: string; wasmSha256: string }): void {
    if (this._stopped) return
    if (this._skip) this._endSkip()
    this._stopped = true
    try {
      if (!this._engine.view().finished) this._engine.apply({ type: 'finish' })
    } catch (error) {
      this._post({ type: 'failed', error: _message(error) })
      this._engine.free()
      return
    }
    this._post({
      type: 'finished',
      metrics: this._engine.metrics(),
      replay: this._engine.replay(),
      stateHash: this._engine.stateHash(),
      chestView: this._engine.chestView(),
      ...meta
    })
    this._engine.free()
  }

  private _realtimeFrame(elapsed: number): void {
    this._due += elapsed * this._speed
    const ticks = Math.min(Math.floor(this._due), _MAX_TICKS_PER_FRAME * Math.max(1, this._speed))
    this._due = Math.min(this._due - ticks, 1)
    if (ticks > 0) this._send([this._engine.step(ticks)])
  }

  private _skipFrame(start: number): void {
    const target = this._skip!.untilTick
    const results: StepResult[] = []
    let stuck = false
    while (this._engine.tick() < target) {
      const before = this._engine.tick()
      results.push(this._engine.step(Math.min(_SKIP_CHUNK_TICKS, target - before)))
      // 早送りの途中で終わった(気胸・片肺挿管を正しく報告した)ときは、刻みが進まないので待つのをやめる
      if (this._engine.tick() === before) {
        stuck = true
        break
      }
      if (this._now() - start >= _SKIP_BUDGET_MS) break
    }
    if (results.length > 0) this._send(results)
    if (stuck || this._engine.tick() >= target) this._endSkip()
  }

  private _endSkip(): void {
    const skip = this._skip
    this._skip = null
    this._due = 0
    this._last = this._now()
    if (skip) this._post({ type: 'skipped', id: skip.id, tick: this._engine.tick() })
  }

  private _send(results: StepResult[]): void {
    const events: SimEvent[] = results.flatMap(result => result.events)
    const samples = _concat(results.map(result => result.samples))
    const tick = results[results.length - 1]!.tick
    const view = this._engine.view()
    this._post({ type: 'frame', tick, events, samples, view }, [samples.buffer])
    this.syncXrays(view)
  }
}
