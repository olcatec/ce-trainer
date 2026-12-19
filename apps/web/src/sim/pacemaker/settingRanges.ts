/**
 * 恒久の設定の値の範囲と刻み([最小, 最大, 刻み])。プログラマの設定の画面(screen/paramsFields.ts)と、
 * バーチャルペースメーカーの縦画面の「設定」(components/pacemaker/explore/DevicePanel.vue)が同じ表を使う
 */
import type { SettingsChange } from './types'

export type SettingRange = readonly [min: number, max: number, step: number]

export const SETTING_RANGES = {
  lower_rate_bpm: [30, 150, 5],
  upper_rate_bpm: [80, 180, 5],
  a_amplitude_cv: [25, 750, 25],
  a_pulse_width_us: [100, 1500, 100],
  a_sensitivity_uv: [100, 5000, 50],
  v_amplitude_cv: [25, 750, 25],
  v_pulse_width_us: [100, 1500, 100],
  v_sensitivity_uv: [250, 10_000, 250],
  av_delay_ms: [30, 350, 10],
  pv_delay_ms: [30, 350, 10],
  pvarp_ms: [150, 500, 10],
  pvab_ms: [10, 300, 10],
  vrp_ms: [150, 500, 10],
  arp_ms: [150, 500, 10],
  max_sensor_rate_bpm: [80, 180, 5],
  response_factor: [1, 16, 1],
  reaction_time_s: [10, 60, 5],
  recovery_time_min: [1, 16, 1],
  ams_detect_rate_bpm: [120, 250, 5],
  ams_base_rate_bpm: [30, 120, 5],
  av_search_extended_ms: [200, 450, 10],
  av_search_interval_beats: [8, 256, 8],
  ap_check_interval_s: [30, 600, 30]
} as const satisfies Partial<Record<keyof SettingsChange, SettingRange>>

export type RangedSetting = keyof typeof SETTING_RANGES
