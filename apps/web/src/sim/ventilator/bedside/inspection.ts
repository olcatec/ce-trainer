/**
 * 点検と直すの流れ(場所を選ぶ → 点検する → 結果 → 異常なら直す → 結果)。状態はコアの view から決める
 * (`bedside` = 進んでいる操作・`bedside_results` = 出た結果)。画面が持つのは選んでいる場所だけ。
 * 異常かどうかは docs/models/ventilator.md「点検する箇所」の表のとおり画面が判断する:
 * カフ圧は 20 cmH2O 未満を異常、チューブの深さは症例の始めの値と違えば異常、ほかは「異常なし」以外を異常
 */
import type { Site, View } from '../types'

export type InspectStatus =
  | 'normal'
  | 'loose'
  | 'water'
  | 'water_full'
  | 'clogged'
  | 'hme_on_heated'
  | 'misconnected'
  | 'non_emergency_outlet'
  | 'open'
  | 'displaced'
  | 'value'

export interface InspectResult {
  type: 'inspect'
  tick: number
  site: Site
  status: InspectStatus
  /** カフ圧(0.01 cmH2O)・口角での深さ(mm) */
  value: number | null
  /** チューブの深さの症例の始めの値(mm) */
  reference: number | null
}

export interface FixResult {
  type: 'fix'
  tick: number
  site: Site
  changed: boolean
}

export type BedsideEntry = InspectResult | FixResult

/** その場所の流れの段 */
export type SiteStage =
  'unchecked' | 'inspecting' | 'normal' | 'abnormal' | 'fixing' | 'fixed' | 'unchanged'

/** カフ圧の下限(0.01 cmH2O)。これ未満を異常として出す */
export const LOW_CUFF_CCM = 2000

const _STATUSES: readonly InspectStatus[] = [
  'normal',
  'loose',
  'water',
  'water_full',
  'clogged',
  'hme_on_heated',
  'misconnected',
  'non_emergency_outlet',
  'open',
  'displaced',
  'value'
]

function _num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** `view.bedside_results` のうち、点検と直すの結果だけを形を確かめて読む(時刻の順のまま) */
export function bedsideEntries(view: View | null): BedsideEntry[] {
  const out: BedsideEntry[] = []
  for (const raw of view?.bedside_results ?? []) {
    const site = raw.site as Site
    const tick = _num(raw.tick) ?? 0
    if (raw.type === 'inspect' && _STATUSES.includes(raw.status as InspectStatus)) {
      out.push({
        type: 'inspect',
        tick,
        site,
        status: raw.status as InspectStatus,
        value: _num(raw.value),
        reference: _num(raw.reference)
      })
    } else if (raw.type === 'fix') {
      out.push({ type: 'fix', tick, site, changed: raw.changed === true })
    }
  }
  return out
}

/** 点検の結果が異常か(表の判断) */
export function isAbnormal(result: InspectResult): boolean {
  if (result.status !== 'value') return result.status !== 'normal'
  if (result.site === 'cuff_pilot') return result.value !== null && result.value < LOW_CUFF_CCM
  return result.value !== result.reference
}

/** 進んでいる点検・直すの操作(無ければ null) */
export function runningAction(view: View | null): { kind: 'inspect' | 'fix'; site: Site } | null {
  const action = view?.bedside?.action
  if (!action) return null
  const kind = action.type
  if ((kind !== 'inspect' && kind !== 'fix') || typeof action.site !== 'string') return null
  return { kind, site: action.site as Site }
}

/** 場所の流れの段(最後の点検と、その後の直すから) */
export function siteStage(view: View | null, site: Site): SiteStage {
  const running = runningAction(view)
  if (running?.site === site) return running.kind === 'inspect' ? 'inspecting' : 'fixing'
  const entries = bedsideEntries(view).filter(entry => entry.site === site)
  const lastInspect = entries.findLastIndex(entry => entry.type === 'inspect')
  const lastFix = entries.findLastIndex(entry => entry.type === 'fix')
  if (lastFix > lastInspect) return (entries[lastFix] as FixResult).changed ? 'fixed' : 'unchanged'
  if (lastInspect < 0) return 'unchecked'
  return isAbnormal(entries[lastInspect] as InspectResult) ? 'abnormal' : 'normal'
}

/** その場所でいま押せる操作(ほかの操作が進んでいる間は押せない) */
export function siteActions(view: View | null, site: Site): { inspect: boolean; fix: boolean } {
  if (!view || view.finished || view.bedside !== null) return { inspect: false, fix: false }
  if (!view.inspect_sites.includes(site)) return { inspect: false, fix: false }
  const stage = siteStage(view, site)
  return { inspect: true, fix: stage === 'abnormal' }
}
