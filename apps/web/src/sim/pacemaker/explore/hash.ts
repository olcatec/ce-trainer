/**
 * バーチャルペースメーカプログラマの状態を URL の # に載せる(リンクで共有する。バーチャル冠動脈と同じ考え方)。
 * プリセットの id と、プリセットから変えた値だけを書く。例: #preset=cavb&heart.sinusRate=40&v.waveUv=1500
 * 機器の設定は、プリセットから変えた項目だけを device.〜 で載せる(device.ts)
 */
import {
  snap,
  HEART_RANGES,
  LEAD_RANGES,
  type AvBlockType,
  type HeartState,
  type PvcMode,
  type LeadState,
  type VirtualState
} from './heartState'
import { dropConflicting, parseDeviceValue, type DeviceOverrides } from './device'
import { presetById, presetState, type Preset } from './presets'

const _AV_BLOCKS: readonly AvBlockType[] = ['none', 'wenckebach', 'mobitz2', 'complete']
const _PVC_MODES: readonly PvcMode[] = ['none', 'every', 'random']

export function encodeHash(
  preset: Preset | undefined,
  state: VirtualState,
  device: DeviceOverrides = {}
): string {
  const params = new URLSearchParams()
  if (preset) params.set('preset', preset.id)
  const base = presetState(preset)
  for (const key of Object.keys(state.heart) as (keyof HeartState)[])
    if (state.heart[key] !== base.heart[key]) params.set(`heart.${key}`, String(state.heart[key]))
  for (const chamber of ['a', 'v'] as const)
    for (const key of Object.keys(state.leads[chamber]) as (keyof LeadState)[])
      if (state.leads[chamber][key] !== base.leads[chamber][key])
        params.set(`${chamber}.${key}`, String(state.leads[chamber][key]))
  for (const [key, value] of Object.entries(device)) params.set(`device.${key}`, String(value))
  return params.toString()
}

/** # から戻す。読めない値・範囲の外の値は、範囲に収めるか捨てる */
export function decodeHash(hash: string): {
  preset: Preset | undefined
  state: VirtualState
  device: DeviceOverrides
} {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const preset = presetById(params.get('preset') ?? '') ?? presetById('normal')
  const state = presetState(preset)
  const device: Record<string, unknown> = {}
  for (const [name, raw] of params) {
    const [scope, key] = name.split('.') as [string, string | undefined]
    if (!key) continue
    if (scope === 'heart') {
      if (key === 'rhythm') {
        if (raw === 'sinus' || raw === 'af' || raw === 'arrest') state.heart.rhythm = raw
      } else if (key === 'avBlock') {
        if ((_AV_BLOCKS as readonly string[]).includes(raw))
          state.heart.avBlock = raw as AvBlockType
      } else if (key === 'pvcMode') {
        if ((_PVC_MODES as readonly string[]).includes(raw)) state.heart.pvcMode = raw as PvcMode
      } else if (Object.hasOwn(HEART_RANGES, key)) {
        const range = HEART_RANGES[key as keyof typeof HEART_RANGES]
        const value = Number(raw)
        if (Number.isFinite(value))
          state.heart[key as keyof typeof HEART_RANGES] = snap(value, range)
      }
    } else if (scope === 'device') {
      const parsed = parseDeviceValue(key, raw)
      if (parsed) device[parsed[0]] = parsed[1]
    } else if ((scope === 'a' || scope === 'v') && Object.hasOwn(LEAD_RANGES, key)) {
      const value = Number(raw)
      if (Number.isFinite(value))
        state.leads[scope][key as keyof LeadState] = snap(
          value,
          LEAD_RANGES[key as keyof LeadState]
        )
    }
  }
  return { preset, state, device: dropConflicting(preset, device) }
}
