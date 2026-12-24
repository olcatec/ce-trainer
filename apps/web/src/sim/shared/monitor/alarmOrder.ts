/** アラームの並べ方(純粋な関数) */
import { ALARM_RANK } from './theme'
import type { MonitorAlarm } from './types'

/** いちばん高い優先度のアラーム(同じ優先度なら先のもの)。無ければ null */
export function topAlarmOf(alarms: readonly MonitorAlarm[]): MonitorAlarm | null {
  let top: MonitorAlarm | null = null
  for (const alarm of alarms) {
    if (!top || ALARM_RANK[alarm.priority] > ALARM_RANK[top.priority]) top = alarm
  }
  return top
}
