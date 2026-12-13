/**
 * アラームの音(Web Audio)。優先度ごとに音の高さ・数・繰り返しの間隔を変える。初めは切ってある。
 * 鳴らし方は独自に決めた簡易のもの(緊急は高い音を 3+2 回・警戒は 3 回・注意は低い音を 2 回)で、
 * 規格や特定の製品の音を写したものではない。AudioContext と時計は差し替えられる(テスト用)。
 */
import type { MonitorAlarmPriority } from './types'

export interface ToneStep {
  /** 鳴らし始め(繰り返しの始まりからの ms) */
  atMs: number
  durationMs: number
  freqHz: number
}

export interface AlarmTonePattern {
  steps: ToneStep[]
  /** 繰り返しの間隔(ms) */
  repeatMs: number
}

function _pulses(times: number[], durationMs: number, freqHz: number): ToneStep[] {
  return times.map(atMs => ({ atMs, durationMs, freqHz }))
}

/** 優先度ごとの鳴らし方(純粋な関数) */
export function alarmTonePattern(priority: MonitorAlarmPriority): AlarmTonePattern {
  switch (priority) {
    case 'crisis':
      return { steps: _pulses([0, 200, 400, 1000, 1200], 150, 960), repeatMs: 5000 }
    case 'warning':
      return { steps: _pulses([0, 250, 500], 200, 780), repeatMs: 8000 }
    case 'advisory':
      return { steps: _pulses([0, 320], 250, 600), repeatMs: 20000 }
  }
}

interface ParamLike {
  setValueAtTime(value: number, time: number): unknown
  linearRampToValueAtTime(value: number, time: number): unknown
}

export interface AudioContextLike {
  readonly currentTime: number
  readonly destination: unknown
  createOscillator(): {
    type: OscillatorType
    frequency: ParamLike
    connect(node: unknown): unknown
    start(when: number): void
    stop(when: number): void
  }
  createGain(): { gain: ParamLike; connect(node: unknown): unknown }
  resume?(): Promise<void>
  close?(): Promise<void>
}

export interface TimerLike {
  set(callback: () => void, ms: number): number
  clear(id: number): void
}

export interface AlarmSoundOptions {
  createContext?: () => AudioContextLike
  timer?: TimerLike
  /** 音の大きさ(0〜1。既定 0.15) */
  volume?: number
}

const _browserTimer: TimerLike = {
  set: (callback, ms) => window.setTimeout(callback, ms),
  clear: id => window.clearTimeout(id)
}

export class MonitorAlarmSound {
  private readonly _createContext: () => AudioContextLike
  private readonly _timer: TimerLike
  private readonly _volume: number
  private _context: AudioContextLike | null = null
  private _enabled = false
  private _priority: MonitorAlarmPriority | null = null
  private _timerId: number | null = null

  constructor(options: AlarmSoundOptions = {}) {
    this._createContext = options.createContext ?? (() => new AudioContext())
    this._timer = options.timer ?? _browserTimer
    this._volume = options.volume ?? 0.15
  }

  get enabled(): boolean {
    return this._enabled
  }

  /** 鳴らしているアラームの優先度(切っていれば null) */
  get sounding(): MonitorAlarmPriority | null {
    return this._enabled ? this._priority : null
  }

  /** 音を入れる・切る。入れるのは利用者の操作の中で(ブラウザの自動再生の決まり) */
  setEnabled(enabled: boolean): void {
    if (enabled === this._enabled) return
    this._enabled = enabled
    if (enabled) {
      this._context ??= this._createContext()
      void this._context.resume?.()
    }
    this._restart()
  }

  /** 鳴らすアラームの優先度を決める(null で止める)。同じなら鳴らし直さない */
  play(priority: MonitorAlarmPriority | null): void {
    if (priority === this._priority) return
    this._priority = priority
    this._restart()
  }

  stop(): void {
    this.play(null)
  }

  dispose(): void {
    this.stop()
    void this._context?.close?.()
    this._context = null
  }

  private _restart(): void {
    if (this._timerId !== null) this._timer.clear(this._timerId)
    this._timerId = null
    if (this._enabled && this._priority) this._loop(this._priority)
  }

  private _loop(priority: MonitorAlarmPriority): void {
    const pattern = alarmTonePattern(priority)
    this._schedule(pattern.steps)
    this._timerId = this._timer.set(() => this._loop(priority), pattern.repeatMs)
  }

  private _schedule(steps: ToneStep[]): void {
    const context = this._context
    if (!context) return
    const now = context.currentTime
    for (const step of steps) {
      const start = now + step.atMs / 1000
      const end = start + step.durationMs / 1000
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'square'
      oscillator.frequency.setValueAtTime(step.freqHz, start)
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(this._volume, start + 0.01)
      gain.gain.setValueAtTime(this._volume, end - 0.02)
      gain.gain.linearRampToValueAtTime(0, end)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start)
      oscillator.stop(end)
    }
  }
}
