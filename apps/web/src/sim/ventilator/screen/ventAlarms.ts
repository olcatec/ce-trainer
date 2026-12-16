/**
 * コアのアラーム(alarm_status)を、呼吸器の画面に出すものと生体情報モニタに出すものに分ける(純粋な関数)。
 * SpO2・EtCO2・HR・動脈圧は患者のモニタの項目なのでモニタに出し、呼吸器の画面には出さない。
 * 呼吸器のアラームの文は上の段に、優先度の高い順に並べる(複数社に共通の作法)
 */
import type { MessageKey } from '@/i18n'
import type { AlarmStatus, View } from '../types'
import { ALARM_LABEL } from './format'
import type { AlarmPriority } from './ventTheme'

/** モニタに出すアラームの種類(コアの AlarmKind) */
export const MONITOR_ALARM_KINDS: ReadonlySet<string> = new Set([
  'spo2_low',
  'etco2_high',
  'etco2_low',
  'hr_high',
  'hr_low',
  'abp_high',
  'abp_low'
])

const _RANK: Record<AlarmPriority, number> = { high: 3, medium: 2, low: 1 }

/** 呼吸器の画面のアラーム(優先度の高い順。同じ優先度はコアの並び) */
export function ventAlarmsOf(view: Pick<View, 'alarm_status'>): AlarmStatus[] {
  return view.alarm_status
    .filter(status => !MONITOR_ALARM_KINDS.has(status.alarm))
    .map((status, order) => ({ status, order }))
    .sort((a, b) => _RANK[b.status.priority] - _RANK[a.status.priority] || a.order - b.order)
    .map(item => item.status)
}

/** アラームの文のキー(無い種類は null。そのときは種類の名前を出す) */
export function alarmLabelKey(kind: string): MessageKey | null {
  return ALARM_LABEL[kind] ?? null
}

/** 優先度の文(色だけでなく文でも分ける) */
export const PRIORITY_LABEL: Record<AlarmPriority, MessageKey> = {
  high: '優先度 高',
  medium: '優先度 中',
  low: '優先度 低'
}
