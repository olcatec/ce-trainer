import type { MessageKey } from '@/i18n'
import type { Device } from '@/sim/cleaning/devices'

// GLB と図鑑の ID は共通。外装の生成時とプレイ時に同じ順で個体を区別する。
export const UNITS: Partial<Record<Device, readonly MessageKey[]>> = {
  thermometer: ['体温計（わき用）', '体温計（耳式）', '体温計（額用）'],
  'surgical-robot': [
    '手術支援ロボット（患者側カート）',
    '手術支援ロボット（術者コンソール）',
    '手術支援ロボット（ビジョンカート）'
  ],
  'nerve-monitor': ['術中神経モニタ（本体）', '術中神経モニタ（患者インターフェース）'],
  'continuous-eeg': ['持続脳波モニタ（本体）', '持続脳波モニタ（電極入力箱）'],
  'water-treatment': ['水処理装置（RO本体）', '水処理装置（前処理設備）']
}

export function modelKey(device: Device, unit = 0) {
  return unit ? device + ':' + unit : device
}
