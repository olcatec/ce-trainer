/**
 * Worker が準備(wasm の読み込み・エンジンの作成)を終えるまでに届いたメッセージをためておき、
 * 準備ができたら届いた順に流す(準備の間の操作・速さ・早送り・終えるを捨てない。捨てると画面の Promise が解決しない)
 */
export class ReadyQueue<T> {
  private _handler: ((message: T) => void) | null = null
  private readonly _waiting: T[] = []

  /** 準備ができていればすぐ渡し、まだなら ためる */
  push(message: T): void {
    if (this._handler) this._handler(message)
    else this._waiting.push(message)
  }

  /** 準備ができた。ためたメッセージを順に渡し、以後はすぐ渡す */
  open(handler: (message: T) => void): void {
    this._handler = handler
    for (const message of this._waiting.splice(0)) handler(message)
  }

  /** ためているメッセージの数 */
  get size(): number {
    return this._waiting.length
  }
}
