/** 画面と Worker の間のメッセージ */
import type { ChestView } from './questionTypes'
import type { Command, Metrics, ReplayCore, SettingsSpec, SimEvent, View } from './types'

export type ToWorker =
  | { type: 'init'; scenarioJson: string; seed: string }
  | { type: 'command'; id: number; command: Command }
  /** 0 で一時停止。1 が実時間 */
  | { type: 'speed'; speed: number }
  /** 刻み untilTick まで、実時間に関係なくできるだけ速く進める(点検・採血・撮影の結果を待つ) */
  | { type: 'skip'; id: number; untilTick: number }
  | { type: 'finish' }

export interface FrameMessage {
  type: 'frame'
  tick: number
  events: SimEvent[]
  /** `sampleIntervalMs` ごとに 1 点、1 点につき `channels` 個の値 */
  samples: Float32Array
  view: View
}

export interface ReadyMessage {
  type: 'ready'
  view: View
  channels: number
  sampleIntervalMs: number
  spec: SettingsSpec
  engineVersion: string
}

export interface FinishedMessage {
  type: 'finished'
  metrics: Metrics
  replay: ReplayCore
  stateHash: string
  /** 終えた後の胸部の状態(結果の解説に使う。読めなければ null) */
  chestView: ChestView | null
  engineVersion: string
  wasmSha256: string
}

/** レントゲンの記録の中身(胸部の状態の写し)。記録が増えたときに、増えた分だけ送る(画面は記録ごとに 1 回だけ絵にする) */
export interface XraysMessage {
  type: 'xrays'
  records: { index: number; chest: ChestView }[]
}

export type FromWorker =
  | ReadyMessage
  | XraysMessage
  | FrameMessage
  | { type: 'command_result'; id: number; view: View; error?: string }
  /** 早送りが untilTick に着いた(か、終えた・止まった) */
  | { type: 'skipped'; id: number; tick: number }
  | FinishedMessage
  | { type: 'failed'; error: string }
