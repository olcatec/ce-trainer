/**
 * モニタのアラーム(HR・ART・SpO2・EtCO2)の上下限は、呼吸器の操作パネルに出さず、生体情報モニタの数値の窓を押して開く窓で変える
 * (2026-12-15 オーナー指示: EtCO2・SpO2 はモニタの設定なので、呼吸器のエリアに出さない)。
 * コアの上下限(settings_spec().alarm_limits)を、呼吸器の項目とモニタの項目に分ける。モニタの項目は
 * MonitorAlarmModel(PanelModel と同じ 選ぶ → 調整 → 確定 の流れ。送るのは同じ set_alarm_limits)で扱う。
 * HR・動脈圧(収縮期)の上下限も 2026-12-15 にコアへ足し、同じ窓で変える
 */
import type { MonitorNumericKey } from '@/sim/shared/monitor'
import type { FieldSpec, SettingsSpec } from '../types'
import { PanelModel, type PanelItem, type PanelSection } from './panelModel'
import type { SendCommand } from './panelRunner'

/** モニタの数値の窓のうち、押すと上下限の窓を開くもの(コアのアラームの種類の名前と同じ) */
export const MONITOR_ALARM_KEYS = [
  'hr',
  'abp',
  'spo2',
  'etco2'
] as const satisfies readonly MonitorNumericKey[]
export type MonitorAlarmKey = (typeof MONITOR_ALARM_KEYS)[number]

export function isMonitorAlarmKey(key: string): key is MonitorAlarmKey {
  return (MONITOR_ALARM_KEYS as readonly string[]).includes(key)
}

/** 上下限の項目の種類(`spo2_low_permil` → `spo2`) */
export function alarmGroupOf(field: string): string {
  return /^(.+?)_(high|low)_/.exec(field)?.[1] ?? field
}

function _isMonitorField(spec: FieldSpec): boolean {
  return isMonitorAlarmKey(alarmGroupOf(spec.field))
}

/** コアの仕様を、呼吸器の操作パネルの分(モニタの項目を除く)とモニタの窓の分に分ける */
export function splitAlarmSpec(spec: SettingsSpec): {
  ventilator: SettingsSpec
  monitor: SettingsSpec
} {
  return {
    ventilator: { ...spec, alarm_limits: spec.alarm_limits.filter(s => !_isMonitorField(s)) },
    monitor: { ...spec, alarm_limits: spec.alarm_limits.filter(_isMonitorField) }
  }
}

/** モニタの上下限の窓の状態。開いている種類(group)の項目だけを出す。閉じると調整を捨てる */
export class MonitorAlarmModel extends PanelModel {
  /** 開いている種類(閉じていれば null) */
  group: MonitorAlarmKey | null = null

  constructor(spec: SettingsSpec, send: SendCommand) {
    super(splitAlarmSpec(spec).monitor, send)
    this.section = 'alarms'
  }

  override get open(): boolean {
    return this.group !== null
  }

  override items(section: PanelSection = this.section): PanelItem[] {
    const group = this.group
    if (section !== 'alarms' || group === null) return []
    return super.items('alarms').filter(item => alarmGroupOf(item.spec.field) === group)
  }

  /** 種類の窓を開く(ほかの種類を開いていれば、その調整を捨てて替える) */
  openGroup(key: MonitorAlarmKey): void {
    if (this.group === key) return
    this.cancel()
    this.group = key
    this._changed()
  }

  /** 窓を閉じる(調整は捨てる) */
  close(): void {
    if (this.group === null) return
    this.cancel()
    this.group = null
    this._changed()
  }

  /** 区画は「アラーム」から替えない */
  override setSection(): void {}
}
