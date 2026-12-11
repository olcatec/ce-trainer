/** 画面と Worker の間のメッセージ */
import type { Command, Metrics, ReplayCore, SimEvent, View } from './types'

export type ToWorker =
  | { type: 'init'; scenarioJson: string; seed: string }
  | { type: 'command'; id: number; command: Command }
  /** 0 で一時停止。1 が実時間 */
  | { type: 'speed'; speed: number }
  | { type: 'finish' }
  /** エピソードの保存波形を作る(いまの練習とは別にコアを早回しする) */
  | {
      type: 'record'
      id: number
      scenarioJson: string
      seed: string
      ticks: number
      commands: { tick: number; command: Command }[]
    }

export interface FrameMessage {
  type: 'frame'
  tick: number
  events: SimEvent[]
  /** 1 刻みにつき `channels` 個の値 */
  samples: Float32Array
  view: View
}

export interface FinishedMessage {
  type: 'finished'
  metrics: Metrics
  replay: ReplayCore
  stateHash: string
  engineVersion: string
  wasmSha256: string
}

export type FromWorker =
  | { type: 'ready'; view: View; channels: number; engineVersion: string }
  | FrameMessage
  | { type: 'command_result'; id: number; view: View; error?: string }
  | FinishedMessage
  | { type: 'failed'; error: string }
  | { type: 'recording'; id: number; samples: Float32Array; events: SimEvent[]; channels: number }
  | { type: 'recording_failed'; id: number; error: string }
