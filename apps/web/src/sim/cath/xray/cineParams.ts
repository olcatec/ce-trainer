import { DEFAULT_PARAMS, type XrayParams } from '@/sim/shared/xray/params'

/** 心カテのシネ撮影用。骨とカテーテルの減弱は造影剤と別に調整する。 */
export const CINE_PARAMS: XrayParams = {
  ...DEFAULT_PARAMS,
  muIodine: 0.31,
  muBone: 0.021,
  muCatheter: 0.31,
  lag: 0.11,
  rangeCompression: 0.72,
  windowContrast: 2.35,
  blackLevel: 0.12,
  displayNoise: 0.014,
  quantumNoise: 0.021
}
