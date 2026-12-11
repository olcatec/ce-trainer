/**
 * 結果のページの解説の図(2026-12-11 オーナー決定: 推移のグラフ・模式図・注釈つきの決め手の波形。自前の SVG)。
 * 症例ごとの指定はシナリオの debrief.figures。注釈つきの波形は、同じコアをこの症例で回して作る(Worker の record)
 */
import type { RecordingRequest } from './episodes'
import type { Chamber, Command, SimEvent } from './types'

/** 模式図の場所 */
export type SchematicSite =
  | 'sa_node'
  | 'av_node'
  | 'atria'
  | 'ventricles'
  | 'ra_tip'
  | 'rv_tip'
  | 'ra_lead'
  | 'rv_lead'
  | 'generator'

/** 模式図の印の種類(絵が変わる) */
export type SchematicKind =
  | 'block'
  | 'stop'
  | 'fibrillation'
  | 'no_capture'
  | 'fracture'
  | 'insulation'
  | 'undersense'
  | 'oversense'
  | 'battery'
  | 'retrograde'
  | 'info'

export interface SchematicMark {
  site: SchematicSite
  kind: SchematicKind
  text: string
}

/** 波形の注釈の当て先: 区間の中で条件に合う nth 番目の出来事(1 から)。無ければ at_s(区間の頭からの秒) */
export interface StripAnchor {
  type: 'pace' | 'sense' | 'beat'
  chamber?: Chamber
  outcome?: string
  refractory?: boolean
  origin?: string
  nth?: number
}

export interface StripNote {
  anchor?: StripAnchor
  at_s?: number
  text: string
}

export interface StripSpec {
  /** 回し始めてから区間の頭まで(秒)。それまでは早回し */
  start_s: number
  /** 区間の長さ(秒) */
  length_s: number
  /** 回すときの操作(at_s は回し始めからの秒) */
  commands?: { at_s: number; command: Command }[]
  notes: StripNote[]
}

export interface DebriefFigures {
  schematic?: { marks: SchematicMark[] }
  /** タイミングの図(二腔のモードだけ。設定から作る) */
  timing?: boolean
  strip?: StripSpec
}

/** 解説の波形を作る操作の並び。seed は症例ごとに決まった値(毎回同じ波形) */
export function stripRequest(spec: StripSpec, scenarioId: string): RecordingRequest {
  let hash = 17
  for (const char of scenarioId) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_003
  return {
    ticks: Math.round((spec.start_s + spec.length_s) * 1000),
    seed: String(hash),
    commands: (spec.commands ?? []).map(item => ({
      tick: Math.round(item.at_s * 1000),
      command: item.command
    }))
  }
}

const _matches = (event: SimEvent, anchor: StripAnchor): boolean => {
  if (event.type !== anchor.type) return false
  if (anchor.chamber && 'chamber' in event && event.chamber !== anchor.chamber) return false
  if (anchor.outcome && !(event.type === 'pace' && event.outcome === anchor.outcome)) return false
  if (
    anchor.refractory !== undefined &&
    !(event.type === 'sense' && event.refractory === anchor.refractory)
  )
    return false
  if (anchor.origin && !(event.type === 'beat' && event.origin === anchor.origin)) return false
  return true
}

/** 注釈の刻み(区間の中)。当て先が見つからなければ null(図には出さず、下の文だけ出す) */
export function noteTick(note: StripNote, events: SimEvent[], startTick: number, endTick: number) {
  if (note.anchor) {
    const found = events.filter(
      event => event.tick >= startTick && event.tick < endTick && _matches(event, note.anchor!)
    )[(note.anchor.nth ?? 1) - 1]
    return found ? found.tick : null
  }
  if (note.at_s === undefined) return null
  const tick = startTick + Math.round(note.at_s * 1000)
  return tick < endTick ? tick : null
}

/** 注釈の当て先の段(心房・心室の出来事はその段、ほかは体表心電図) */
export function noteLane(note: StripNote): 'ecg' | Chamber {
  return note.anchor?.chamber ?? 'ecg'
}
