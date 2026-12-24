/** コマの間隔の統計(fps・95 パーセンタイル・遅れたコマの数) */
export interface StatsSummary {
  frames: number
  seconds: number
  fps: number
  /** コマの間隔の 95 パーセンタイル(ms) */
  p95Ms: number
  /** いちばん長い間隔(ms) */
  worstMs: number
  /** 間隔が limitMs を超えたコマの数 */
  late: number
  /** 描くのにかかった時間の平均(ms。CPU の側だけ) */
  renderMs: number
  /** 10 秒ごとの fps のうち、いちばん低い値 */
  minWindowFps: number
}

export class FrameStats {
  private _intervals: number[] = []
  private _render = 0
  private _last = -1
  private _start = -1
  private _late = 0
  private _frames = 0
  private _windowStart = -1
  private _windowFrames = 0
  private _minWindowFps = Infinity
  private _skipped = 0
  private _end = -1

  constructor(private readonly _limitMs: number) {}

  /** コマを描き終えたときに呼ぶ(now は描き始めの時刻・renderMs は描くのにかかった時間) */
  add(now: number, renderMs: number): void {
    if (this._start < 0) {
      this._start = now
      this._windowStart = now
    }
    if (this._last >= 0) {
      const interval = now - this._last
      this._intervals.push(interval)
      if (interval > this._limitMs) this._late++
    }
    this._last = now
    this._end = now
    this._render += renderMs
    this._windowFrames++
    this._frames++
    if (now - this._windowStart >= 10_000) {
      this._minWindowFps = Math.min(
        this._minWindowFps,
        (this._windowFrames * 1000) / (now - this._windowStart)
      )
      this._windowStart = now
      this._windowFrames = 0
    }
  }

  /** 画面を離れていた時間(ms)を、測定から除く。次のコマの間隔も数えない */
  skip(ms: number): void {
    this._last = -1
    if (this._start >= 0) {
      this._start += ms
      this._windowStart += ms
    }
    this._skipped += ms
  }

  summary(): StatsSummary {
    const sorted = [...this._intervals].sort((a, b) => a - b)
    const frames = this._frames
    const seconds = this._end >= 0 ? (this._end - this._start) / 1000 : 0
    const round = (value: number) => Math.round(value * 10) / 10
    return {
      frames,
      seconds: round(seconds),
      fps: seconds > 0 ? round((frames - 1) / seconds) : 0,
      p95Ms: round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
      worstMs: round(sorted[sorted.length - 1] ?? 0),
      late: this._late,
      renderMs: frames > 0 ? round(this._render / frames) : 0,
      minWindowFps: Number.isFinite(this._minWindowFps) ? round(this._minWindowFps) : 0
    }
  }
}
