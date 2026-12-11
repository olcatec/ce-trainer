/** 画面の側から Worker を使うための口 */
import type { RecordingRequest } from './episodes'
import type { FinishedMessage, FrameMessage, FromWorker, ToWorker } from './protocol'
import type { Command, View } from './types'

export type Recording = Extract<FromWorker, { type: 'recording' }>

export interface SessionHandlers {
  onReady(view: View, channels: number): void
  onFrame(frame: FrameMessage): void
  /** 操作の後など、フレームとは別に状態が変わったとき */
  onView(view: View): void
  onError(message: string): void
}

export class PacemakerSession {
  private readonly _worker: Worker
  private readonly _pending = new Map<number, (error?: string) => void>()
  private _nextId = 1
  private _finished: ((result: FinishedMessage) => void) | null = null
  private readonly _recordings = new Map<number, (result: Recording | Error) => void>()

  constructor(scenarioJson: string, seed: string, handlers: SessionHandlers) {
    this._worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    this._worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const message = event.data
      switch (message.type) {
        case 'ready':
          handlers.onReady(message.view, message.channels)
          break
        case 'frame':
          handlers.onFrame(message)
          break
        case 'command_result':
          handlers.onView(message.view)
          this._pending.get(message.id)?.(message.error)
          this._pending.delete(message.id)
          break
        case 'finished':
          this._finished?.(message)
          break
        case 'failed':
          handlers.onError(message.error)
          break
        case 'recording':
          this._recordings.get(message.id)?.(message)
          this._recordings.delete(message.id)
          break
        case 'recording_failed':
          this._recordings.get(message.id)?.(new Error(message.error))
          this._recordings.delete(message.id)
          break
      }
    }
    this._worker.onerror = event => handlers.onError(event.message)
    this._post({ type: 'init', scenarioJson, seed })
  }

  private _post(message: ToWorker): void {
    this._worker.postMessage(message)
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

  /** 終わらせて、指標とリプレイを受け取る */
  finish(): Promise<FinishedMessage> {
    return new Promise(resolve => {
      this._finished = resolve
      this._post({ type: 'finish' })
    })
  }

  /** エピソードの保存波形を作る(いまの練習は止めない) */
  record(scenarioJson: string, request: RecordingRequest): Promise<Recording> {
    const id = this._nextId++
    return new Promise((resolve, reject) => {
      this._recordings.set(id, result =>
        result instanceof Error ? reject(result) : resolve(result)
      )
      this._post({ type: 'record', id, scenarioJson, ...request })
    })
  }

  dispose(): void {
    this._worker.terminate()
    this._pending.clear()
  }
}
