/**
 * バーチャルペースメーカーの機器の設定(2026-12-19 オーナー決定: 縦画面の「設定」でその場で変える)。
 * プリセットを押すと、機器の設定はもと(BASE_DEVICE)+ プリセットの値にすべて戻す。
 * そこから利用者が変えた項目(縦画面の「設定」・プログラマの「設定を変える」・緊急 VVI)を、URL の # に載せる
 */
import { MODES } from '../modes'
import { SETTING_RANGES, type RangedSetting } from '../settingRanges'
import type { Mode, SettingsChange } from '../types'
import { BASE_DEVICE } from './baseScenario'
import type { Preset } from './presets'

/** 利用者が変えられて、URL に載せる項目(ブランキングなど、ここに無い項目は変えても載せない) */
export const DEVICE_KEYS = [
  'mode',
  'lower_rate_bpm',
  'upper_rate_bpm',
  'av_delay_ms',
  'pv_delay_ms',
  'pvarp_ms',
  'vrp_ms',
  'a_amplitude_cv',
  'a_pulse_width_us',
  'a_sensitivity_uv',
  'v_amplitude_cv',
  'v_pulse_width_us',
  'v_sensitivity_uv',
  'mode_switch',
  'rate_response'
] as const satisfies readonly (keyof typeof BASE_DEVICE)[]

export type DeviceKey = (typeof DEVICE_KEYS)[number]
export type DeviceValues = {
  -readonly [K in DeviceKey]: (typeof BASE_DEVICE)[K] extends string
    ? Mode
    : (typeof BASE_DEVICE)[K] extends boolean
      ? boolean
      : number
}
export type DeviceOverrides = Partial<DeviceValues>

/** プリセットを押した直後の機器の設定(もと + プリセット) */
export function presetDevice(preset: Preset | undefined): DeviceValues {
  const values = {} as Record<DeviceKey, unknown>
  for (const key of DEVICE_KEYS) values[key] = preset?.device?.[key] ?? BASE_DEVICE[key]
  return values as DeviceValues
}

/** 変更を、プリセットからの差分に重ねる(プリセットと同じ値になった項目は消す) */
export function mergeOverrides(
  preset: Preset | undefined,
  overrides: DeviceOverrides,
  change: SettingsChange
): DeviceOverrides {
  const base = presetDevice(preset)
  const next: Record<string, unknown> = { ...overrides }
  for (const key of DEVICE_KEYS) {
    if (!(key in change)) continue
    const value = change[key]
    if (value === base[key]) delete next[key]
    else next[key] = value
  }
  return next
}

/** URL から読んだ値を確かめる。読めない値・範囲の外は捨てるか範囲に収める */
export function parseDeviceValue(
  key: string,
  raw: string
): [DeviceKey, DeviceValues[DeviceKey]] | null {
  if (!(DEVICE_KEYS as readonly string[]).includes(key)) return null
  const deviceKey = key as DeviceKey
  if (deviceKey === 'mode')
    return (MODES as readonly string[]).includes(raw) ? [deviceKey, raw as Mode] : null
  if (deviceKey === 'mode_switch' || deviceKey === 'rate_response') {
    if (raw === 'true' || raw === 'false') return [deviceKey, raw === 'true']
    return null
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) return null
  const [min, max, step] = SETTING_RANGES[deviceKey as RangedSetting]
  const stepped = min + Math.round((value - min) / step) * step
  return [deviceKey, Math.min(max, Math.max(min, stepped))]
}
