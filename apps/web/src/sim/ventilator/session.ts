/** 画面の側から Worker を使うための口 */
import type {
  FinishedMessage,
  FrameMessage,
  FromWorker,
  ReadyMessage,
  ToWorker,
  XraysMessage
} from './protocol'
import type { Command, View } from './types'
import { doneTickOf, type WaitKind } from './waits'

export interface SessionHandlers {
  onReady(ready: ReadyMessage): void
  onFrame(frame: FrameMessage): void
  /** 操作の後など、フレームとは別に状態が変わったとき */
  onView(view: View): void
  /** レントゲンの記録の中身が届いた(記録ごとに 1 回) */
  onXrays?(records: XraysMessage['records']): void
  onError(message: string): void
}

export class VentilatorSession {
  private readonly _worker: Worker
  private readonly _pending = new Map<number, (error?: string) => void>()
  private readonly _skips = new Map<number, (tick: number) => void>()
  private _nextId = 1
  private _finished: ((result: FinishedMessage) => void) | null = null
  private _view: View | null = null

  constructor(scenarioJson: string, seed: string, handlers: SessionHandlers) {
    this._worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    this._worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const message = event.data
      switch (message.type) {
        case 'ready':
          this._view = message.view
          handlers.onReady(message)
          break
        case 'frame':
          this._view = message.view
          handlers.onFrame(message)
          break
        case 'command_result':
          this._view = message.view
          handlers.onView(message.view)
          this._pending.get(message.id)?.(message.error)
          this._pending.delete(message.id)
          break
        case 'xrays':
          handlers.onXrays?.(message.records)
          break
        case 'skipped':
          this._skips.get(message.id)?.(message.tick)
          this._skips.delete(message.id)
          break
        case 'finished':
          this._finished?.(message)
          break
        case 'failed':
          handlers.onError(message.error)
          break
      }
    }
    this._worker.onerror = event => handlers.onError(event.message)
    this._post({ type: 'init', scenarioJson, seed })
  }

  private _post(message: ToWorker): void {
    this._worker.postMessage(message)
  }

  /** 最後に受け取った view */
  get view(): View | null {
    return this._view
  }

  /** 操作を送る。受け付けられなければ、理由の文字列で reject する */
  send(command: Command): Promise<void> {
    const id = this._nextId++
    return new Promise((resolve, reject) => {
      this._pending.set(id, error => (error === undefined ? resolve() : reject(new Error(error))))
      this._post({ type: 'command', id, command })
    })
  }

  /** 0 で一時停止。1 が実時間 */
  setSpeed(speed: number): void {
    this._post({ type: 'speed', speed })
  }

  /** 刻み untilTick まで早送りする。着いた刻みで resolve する(速さの設定はそのまま戻る) */
  skipTo(untilTick: number): Promise<number> {
    const id = this._nextId++
    return new Promise(resolve => {
      this._skips.set(id, resolve)
      this._post({ type: 'skip', id, untilTick })
    })
  }

  /** 点検・採血・撮影の結果が出るまで早送りする。待っていなければ何もしない(null) */
  async fastForward(kind: WaitKind): Promise<number | null> {
    const until = this._view ? doneTickOf(this._view, kind) : null
    if (until === null) return null
    return this.skipTo(until)
  }

  /** 終わらせて、指標とリプレイを受け取る */
  finish(): Promise<FinishedMessage> {
    return new Promise(resolve => {
      this._finished = resolve
      this._post({ type: 'finish' })
    })
  }

  dispose(): void {
    this._worker.terminate()
    this._pending.clear()
    this._skips.clear()
  }
}
