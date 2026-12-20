/**
 * バーチャルペースメーカーの機器の設定(2026-12-19 オーナー決定: 縦画面の「設定」はプログラマと同じ項目を全部、
 * 「プログラム」で送る)。プリセットを押すと、機器の設定はもと(BASE_DEVICE と PROGRAM_DEFAULTS)+ プリセットの値に
 * すべて戻す。そこから利用者が変えた項目(縦画面の「設定」・プログラマの「設定を変える」・緊急 VVI)を、URL の # に載せる
 */
import { MODES } from '../modes'
import { SETTING_RANGES, type RangedSetting } from '../settingRanges'
import type { Mode, SettingsChange, VpMin } from '../types'
import { BASE_DEVICE, PROGRAM_DEFAULTS } from './baseScenario'
import type { Preset } from './presets'

/** プリセットで戻す先の、機器の設定のすべて(ブランキングは送らないので除く) */
const _BASE = (() => {
  const device: Partial<Record<string, unknown>> = { ...BASE_DEVICE, ...PROGRAM_DEFAULTS }
  delete device.v_blank_ms
  return device as Omit<typeof BASE_DEVICE, 'v_blank_ms'> & typeof PROGRAM_DEFAULTS
})()

type _Base = typeof _BASE
/** 利用者が変えられて、URL に載せる項目(プログラマの「設定を変える」と同じ) */
export type DeviceKey = keyof _Base
export const DEVICE_KEYS = Object.keys(_BASE) as DeviceKey[]

export type DeviceValues = {
  -readonly [K in DeviceKey]: K extends 'mode'
    ? Mode
    : K extends 'vp_min'
      ? VpMin
      : _Base[K] extends boolean
        ? boolean
        : number
}
export type DeviceOverrides = Partial<DeviceValues>

const _VP_MIN: readonly VpMin[] = ['off', 'av_search', 'atrial_priority']
const _BOOLEAN_KEYS: readonly DeviceKey[] = [
  'mode_switch',
  'rate_response',
  'pvc_response',
  'pmt_intervention'
]
/** 選択肢で選ぶ数(1: 低い〜5: 高い) */
const _ACTIVITY_THRESHOLD: readonly [number, number, number] = [1, 5, 1]

/** プリセットを押した直後の機器の設定(もと + プリセット) */
export function presetDevice(preset: Preset | undefined): DeviceValues {
  return { ..._BASE, ...preset?.device } as DeviceValues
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
    const value = (change as Record<string, unknown>)[key]
    if (value === base[key]) delete next[key]
    else next[key] = value
  }
  return next
}

const _clampStep = (value: number, [min, max, step]: readonly [number, number, number]) =>
  Math.min(max, Math.max(min, min + Math.round((value - min) / step) * step))

/** URL から読んだ値を確かめる。読めない値・範囲の外は捨てるか範囲に収める */
export function parseDeviceValue(
  key: string,
  raw: string
): [DeviceKey, DeviceValues[DeviceKey]] | null {
  if (!Object.hasOwn(_BASE, key)) return null
  const deviceKey = key as DeviceKey
  if (deviceKey === 'mode')
    return (MODES as readonly string[]).includes(raw) ? [deviceKey, raw as Mode] : null
  if (deviceKey === 'vp_min')
    return (_VP_MIN as readonly string[]).includes(raw) ? [deviceKey, raw as VpMin] : null
  if (_BOOLEAN_KEYS.includes(deviceKey)) {
    if (raw === 'true' || raw === 'false') return [deviceKey, raw === 'true']
    return null
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) return null
  const range =
    deviceKey === 'activity_threshold'
      ? _ACTIVITY_THRESHOLD
      : SETTING_RANGES[deviceKey as RangedSetting]
  return [deviceKey, _clampStep(value, range)]
}

/** コアが断る組み合わせ(engine.rs の program): 上限 > 下限・最大センサー ≥ 下限・PVAB ≤ PVARP */
const _CONSTRAINTS: readonly [readonly DeviceKey[], (device: DeviceValues) => boolean][] = [
  [['upper_rate_bpm', 'lower_rate_bpm'], d => d.upper_rate_bpm > d.lower_rate_bpm],
  [['max_sensor_rate_bpm', 'lower_rate_bpm'], d => d.max_sensor_rate_bpm >= d.lower_rate_bpm],
  [['pvab_ms', 'pvarp_ms'], d => d.pvab_ms <= d.pvarp_ms]
]

/**
 * URL から読んだ変更のうち、プリセットの設定と重ねるとコアが断る組み合わせになる項目を捨てる
 * (1 つでも断られると、プリセットの設定ごと送れなくなるため)
 */
export function dropConflicting(
  preset: Preset | undefined,
  overrides: DeviceOverrides
): DeviceOverrides {
  const next: Record<string, unknown> = { ...overrides }
  for (const [keys, valid] of _CONSTRAINTS) {
    const merged = { ...presetDevice(preset), ...next }
    if (valid(merged)) continue
    for (const key of keys) delete next[key]
  }
  return next
}
