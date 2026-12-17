/**
 * ペースメーカークイック判定の「見どころ」の波形(2026-12-17 オーナー決定: 見どころを先に計算して流す)。
 * 解説の決め手の波形(debrief.figures.strip)と同じ区間・操作・種で、同じコアを早回しして録る(Worker の record)。
 * 画面ではその最後の CLIP_MAX_S 秒を、実時間の掃引で繰り返し流す。
 * 解説の操作のうち、答え(対処)をやって見せる操作は外す(026 の DDD への変更・028 のモードスイッチ・029 の心房の出力)
 */
import type { RecordingRequest } from '../episodes'
import { stripRequest } from '../figures'
import type { ScenarioDoc } from '../scenarioDoc'
import type { Command } from '../types'

/** 画面で繰り返し流す長さの上限(秒)。掃引の 2 周分 */
export const CLIP_MAX_S = 12
/** 区間の後ろに足す秒数(区間の終わりの拍まで見せる) */
const _TAIL_S = 1.5
/** 決め手の波形の無い症例で録る長さ(秒) */
const _DEFAULT_S = 12
/** 流す長さの下限(秒)。短いと 1 画面(6 秒)の中に同じ区間が 2 回出る */
const _MIN_S = 10

/** 症例ごとの直し。dropCommands: 解説の操作を使わない(答えになる操作)・length_s: 録る長さ */
export const CLIP_OVERRIDES: Readonly<
  Record<string, { dropCommands?: boolean; length_s?: number }>
> = {
  // DDD へ変えると休止が消える(対処の答え)。変える前の AAI の Wenckebach を見せる
  'pm-026': { dropCommands: true, length_s: 12 },
  // モードスイッチを入れると速い追従が止まる(対処の答え)
  'pm-028': { dropCommands: true, length_s: 12 },
  // 心房の出力を下げるとクロストークが消える(対処の答え)
  'pm-029': { dropCommands: true, length_s: 12 }
}

export interface QuickClip {
  request: RecordingRequest
  /** 画面に流し始める刻み(録った波形の中の位置) */
  fromTick: number
  /** 流す区間の患者の活動(0: 安静・1: 歩行・2: 速歩) */
  activity: number
}

/** 症例の見どころを録る指定。同じ症例なら毎回同じ(解説の波形と同じ種) */
export function quickClip(doc: ScenarioDoc, scenarioId: string): QuickClip {
  const strip = doc.debrief.figures?.strip
  const override = CLIP_OVERRIDES[scenarioId] ?? {}
  const base = strip
    ? stripRequest(
        {
          ...strip,
          commands: override.dropCommands ? [] : strip.commands,
          ...(override.length_s !== undefined
            ? { start_s: 0, length_s: override.length_s - _TAIL_S }
            : {})
        },
        scenarioId
      )
    : stripRequest({ start_s: 0, length_s: _DEFAULT_S - _TAIL_S, notes: [] }, scenarioId)
  const ticks = Math.max(base.ticks + Math.round(_TAIL_S * 1000), _MIN_S * 1000)
  const fromTick = Math.max(0, ticks - CLIP_MAX_S * 1000)
  return {
    request: { ...base, ticks },
    fromTick,
    activity: _activityAt(base.commands, fromTick)
  }
}

/** その刻みまでに設定された患者の活動 */
function _activityAt(commands: { tick: number; command: Command }[], tick: number): number {
  let level = 0
  for (const item of [...commands].sort((a, b) => a.tick - b.tick)) {
    if (item.tick <= tick && item.command.type === 'set_activity') level = item.command.level
  }
  return level
}
