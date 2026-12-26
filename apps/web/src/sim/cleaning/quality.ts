/** 連続描画している区間だけを測る。入力待ち、画面非表示、モデル読込の時間は含めない。 */
export class PixelBudget {
  private _scale = 1
  private _slow = 0
  private _fast = 0
  private _last = 0
  ratio(width: number, height: number, dpr: number) {
    const base = Math.min(dpr, 2, Math.sqrt(1800000 / Math.max(1, width * height)))
    return Math.max(Math.min(base, 0.75), base * this._scale)
  }
  sample(now: number) {
    const delta = now - this._last
    const valid = this._last > 0 && delta > 0 && delta < 500
    this._last = now
    if (!valid) return false
    this._slow = delta > 32 ? this._slow + 1 : Math.max(0, this._slow - 1)
    this._fast = delta < 21 ? this._fast + 1 : 0
    const next =
      this._slow >= 8
        ? Math.max(0.5, this._scale - 0.25)
        : this._fast >= 100
          ? Math.min(1, this._scale + 0.25)
          : this._scale
    if (next === this._scale) return false
    this._scale = next
    this._slow = this._fast = 0
    return true
  }
  pause() {
    this._last = 0
  }
}
