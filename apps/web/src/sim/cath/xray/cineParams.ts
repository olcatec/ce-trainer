import { DEFAULT_PARAMS, type XrayParams } from '@/sim/shared/xray/params'

/** 心カテのシネ撮影用。骨とカテーテルの減弱は造影剤と別に調整する。 */
export const CINE_PARAMS: XrayParams = {
  ...DEFAULT_PARAMS,
  muIodine: 0.47,
  iodineCompression: 2.2,
  muBone: 0.024,
  boneSmoothing: 1,
  boneCompression: 1 / 18,
  muSoft: 0.017,
  muCatheter: 0.28,
  sharpen: 2.5,
  sharpenRadius: 2.05,
  sharpenCompression: 45,
  blurSigma: 1.05,
  lag: 0.11,
  rangeCompression: 0.81,
  windowContrast: 2.9,
  blackLevel: 0.12,
  displayNoise: 0.006,
  readNoise: 0.005,
  quantumNoise: 0.006
}
