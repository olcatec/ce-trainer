/**
 * 描画の試作の fps の計測。描かなかった時間(タブを離れた・画面を離れた)は測定から除く。
 * pauseMs より長い間隔は「止めていた」とみなし、コマの間隔にも fps にも数えない
 */

export interface RateSummary {
  frames: number
  /** 描いていた時間の合計(秒) */
  activeSeconds: number
  /** 描いていた時間の中の平均 fps */
  fps: number
  /** 10 秒ごとの fps のうち、いちばん低い値(10 秒たまっていなければ null) */
  minWindowFps: number | null
  /** 間隔が目標の 2 倍を超えたコマの数 */
  longFrames: number
  /** いちばん長い間隔(ms。止めていた間隔は除く) */
  worstMs: number
}

const _WINDOW_MS = 10_000
const _round = (value: number) => Math.round(value * 10) / 10

export class RateMeter {
  private _last = -1
  private _frames = 0
  private _activeMs = 0
  private _intervals = 0
  private _longFrames = 0
  private _worstMs = 0
  private _windowMs = 0
  private _windowFrames = 0
  private _minWindowFps = Infinity
  private _recent: number[] = []

  constructor(
    private readonly _targetMs: number,
    private readonly _pauseMs = 1000
  ) {}

  /** コマを描いたときに呼ぶ(now は performance.now() の ms) */
  add(now: number): void {
    this._frames++
    this._recent.push(now)
    this.current(now)
    if (this._last >= 0) {
      const interval = now - this._last
      if (interval <= this._pauseMs) {
        this._activeMs += interval
        this._intervals++
        this._windowMs += interval
        this._windowFrames++
        this._worstMs = Math.max(this._worstMs, interval)
        if (interval > this._targetMs * 2) this._longFrames++
        if (this._windowMs >= _WINDOW_MS) {
          this._minWindowFps = Math.min(
            this._minWindowFps,
            (this._windowFrames * 1000) / this._windowMs
          )
          this._windowMs = 0
          this._windowFrames = 0
        }
      }
    }
    this._last = now
  }

  /** いまの fps(直前の 1 秒に描いたコマの数) */
  current(now: number): number {
    while (this._recent.length > 0 && now - this._recent[0]! > 1000) this._recent.shift()
    return this._recent.length
  }

  summary(): RateSummary {
    return {
      frames: this._frames,
      activeSeconds: _round(this._activeMs / 1000),
      fps: this._activeMs > 0 ? _round((this._intervals * 1000) / this._activeMs) : 0,
      minWindowFps: Number.isFinite(this._minWindowFps) ? _round(this._minWindowFps) : null,
      longFrames: this._longFrames,
      worstMs: _round(this._worstMs)
    }
  }
}

export interface DurationSummary {
  /** 数えたコマの数 */
  frames: number
  /** 作ってから数えずに飛ばしたコマの数(初めの文字の描き出しなど) */
  skipped: number
  avgMs: number
  maxMs: number
}

const _round2 = (value: number) => Math.round(value * 100) / 100

/** 1 コマの処理にかかった時間(ms)の平均と最大。初めの skip コマは数えない */
export class DurationMeter {
  private _seen = 0
  private _frames = 0
  private _totalMs = 0
  private _maxMs = 0

  constructor(private readonly _skip = 0) {}

  add(ms: number): void {
    this._seen++
    if (this._seen <= this._skip) return
    this._frames++
    this._totalMs += ms
    this._maxMs = Math.max(this._maxMs, ms)
  }

  /** 数えた値だけを 0 に戻す(飛ばしたコマはもう飛ばさない) */
  clear(): void {
    this._frames = 0
    this._totalMs = 0
    this._maxMs = 0
  }

  summary(): DurationSummary {
    return {
      frames: this._frames,
      skipped: Math.min(this._seen, this._skip),
      avgMs: this._frames > 0 ? _round2(this._totalMs / this._frames) : 0,
      maxMs: _round2(this._maxMs)
    }
  }
}
