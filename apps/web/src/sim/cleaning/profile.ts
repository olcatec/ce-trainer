import type { SimProfile } from '@/gamification/profileTypes'

/** Firestore の counters は100項目まで。機種別の値を1つのマップにまとめて保存する。 */
export function packCleaning(profile: SimProfile) {
  const devices: Record<string, number> = {}
  const common: Record<string, number> = {}
  for (const [key, value] of Object.entries(profile.counters)) {
    if (_deviceKey(key)) devices[key] = value
    else common[key] = value
  }
  return { ...profile, counters: { ...common, devices } }
}

function _deviceKey(key: string) {
  return /^(?:ms|rate|plays)_[a-z0-9-]+$/.test(key)
}
function _map(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** 旧形式もそのまま読めるようにする。数値の検証は共通の normalizeSim で行う。 */
export function unpackCleaning(data: unknown) {
  if (!_map(data) || !_map(data.counters) || !_map(data.counters.devices)) return data
  const { devices, ...common } = data.counters
  const items = Object.entries(devices).filter(([key]) => _deviceKey(key))
  return { ...data, counters: { ...common, ...Object.fromEntries(items) } }
}
