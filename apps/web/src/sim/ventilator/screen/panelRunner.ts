/**
 * 操作パネルからコアに操作を送る土台(PixiJS に依らない)。受け付けられなかった理由を残し、変わるたびに知らせる。
 * ホールド(押している間だけ)・P0.1・消音・酸素 100 % もここから送る
 */
import type { Command } from '../types'

export type SendCommand = (command: Command) => Promise<void>
export type HoldKind = 'insp_hold' | 'exp_hold'

/** コアのエラーの文から理由だけを取り出す(「操作: 」の前置きを外す) */
export function reasonOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^操作:\s*/, '')
}

export class CommandRunner {
  /** 最後の操作をコアが受け付けなかった理由 */
  error: string | null = null
  /** 変わるたびに 1 つ増える(描き直しの合図) */
  version = 0
  private _holding: HoldKind | null = null
  private readonly _listeners = new Set<() => void>()

  constructor(private readonly _send: SendCommand) {}

  onChange(listener: () => void): () => void {
    this._listeners.add(listener)
    return () => this._listeners.delete(listener)
  }

  protected _changed(): void {
    this.version++
    for (const listener of this._listeners) listener()
  }

  /** 押しているホールド */
  get holding(): HoldKind | null {
    return this._holding
  }

  /** ホールド(押している間だけ)。押したのが受け付けられなかったら、離しても送らない */
  async hold(kind: HoldKind, pressed: boolean): Promise<void> {
    if (pressed) {
      if (this._holding) return
      this._holding = kind
      this._changed()
      if (!(await this._run({ type: kind, pressed: true }))) {
        this._holding = null
        this._changed()
      }
    } else if (this._holding === kind) {
      this._holding = null
      this._changed()
      await this._run({ type: kind, pressed: false })
    }
  }

  measureP01(): Promise<boolean> {
    return this._run({ type: 'measure_p01' })
  }

  silence(): Promise<boolean> {
    return this._run({ type: 'silence_alarm' })
  }

  o2Boost(on: boolean): Promise<boolean> {
    return this._run({ type: 'o2_boost', on })
  }

  protected async _run(command: Command): Promise<boolean> {
    try {
      await this._send(command)
      if (this.error !== null) {
        this.error = null
        this._changed()
      }
      return true
    } catch (error) {
      this.error = reasonOf(error)
      this._changed()
      return false
    }
  }
}
