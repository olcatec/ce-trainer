/** テクスチャのAだけを更新する。作業時間・残り層数には影響しない。 */
export class Trail {
  private readonly _starts: Float64Array
  private readonly _pending: number[] = []
  private readonly _bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this._bytes = bytes
    this._starts = new Float64Array(bytes.length / 4)
  }
  get active() {
    return this._pending.length > 0
  }
  add(offset: number, now: number) {
    if (!this._bytes[offset]) this._pending.push(offset)
    this._bytes[offset] = 255
    this._starts[offset >> 2] = now
  }
  step(now: number) {
    let count = 0
    for (const offset of this._pending) {
      const elapsed = now - this._starts[offset >> 2]!
      const value = Math.max(0, 255 - Math.floor((elapsed * 255) / 240))
      this._bytes[offset] = value
      if (value) this._pending[count++] = offset
    }
    this._pending.length = count
  }
  reset() {
    this._pending.length = 0
  }
}
